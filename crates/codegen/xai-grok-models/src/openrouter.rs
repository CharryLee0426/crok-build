//! Live OpenRouter model discovery. Cache metadata, never credentials.
//!
//! The public catalog returns every model when pagination/filter parameters are
//! omitted. Keep models without tool support: they can still serve normal chat.
//! See https://openrouter.ai/docs/api/api-reference/models/list-all-models-and-their-properties.

use std::collections::{BTreeMap, HashMap};
use std::io::{BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};

pub const OPENROUTER_BASE_URL: &str = "https://openrouter.ai/api/v1";
pub const OPENROUTER_MODELS_URL: &str = "https://openrouter.ai/api/v1/models";
pub const CACHE_TTL: Duration = Duration::from_secs(60 * 60);
/// The most output a request asks an OpenRouter model for unless the user's configuration says
/// otherwise, whatever the catalog lists.
///
/// The catalog's ceilings are not all real. A third of them are the context window less a tenth,
/// and MiniMax M4 was listed at 524,288 tokens while MiniMax refused any request asking for more
/// than 262,144. No reply needs more than this, and the ceilings the major providers enforce
/// themselves (128,000 to 131,072) all fit under it.
pub const DEFAULT_OUTPUT_CEILING: u64 = 131_072;
const FETCH_TIMEOUT: Duration = Duration::from_secs(10);
const MAX_CATALOG_BYTES: usize = 16 * 1024 * 1024;
const CACHE_VERSION: u32 = 1;

// Model resolution is synchronous and frequent. Retain parsed snapshots so it
// neither rereads hundreds of catalog entries nor loses successful live fetches
// when the home directory is read-only. Periodic refresh checks disk again so
// updates made by another process are eventually observed.
static MEMORY_CACHE: LazyLock<Mutex<HashMap<PathBuf, CachedCatalog>>> =
    LazyLock::new(|| Mutex::new(HashMap::new()));

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct OpenRouterArchitecture {
    #[serde(default, deserialize_with = "metadata")]
    pub input_modalities: Vec<String>,
    #[serde(default, deserialize_with = "metadata")]
    pub output_modalities: Vec<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct OpenRouterTopProvider {
    #[serde(default, deserialize_with = "token_count")]
    pub context_length: Option<u64>,
    #[serde(default, deserialize_with = "token_count")]
    pub max_completion_tokens: Option<u64>,
}

/// Prices are decimal USD per token, as returned by OpenRouter.
#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct OpenRouterPricing {
    #[serde(default, deserialize_with = "metadata")]
    pub prompt: Option<String>,
    #[serde(default, deserialize_with = "metadata")]
    pub completion: Option<String>,
    #[serde(default, deserialize_with = "metadata")]
    pub input_cache_read: Option<String>,
    #[serde(default, deserialize_with = "metadata")]
    pub input_cache_write: Option<String>,
}

#[derive(Clone, Debug, Default, Deserialize, Serialize, PartialEq)]
pub struct OpenRouterReasoning {
    #[serde(default, deserialize_with = "metadata")]
    pub supported_efforts: Vec<String>,
    #[serde(default, deserialize_with = "metadata")]
    pub default_effort: Option<String>,
}

#[derive(Clone, Debug, Deserialize, Serialize, PartialEq)]
pub struct OpenRouterModel {
    /// API routing slug, e.g. `anthropic/claude-sonnet-4`.
    pub id: String,
    #[serde(default, deserialize_with = "metadata")]
    pub name: String,
    #[serde(default, deserialize_with = "metadata")]
    pub description: Option<String>,
    #[serde(default, deserialize_with = "token_count")]
    pub context_length: Option<u64>,
    #[serde(default, deserialize_with = "metadata")]
    pub supported_parameters: Option<Vec<String>>,
    #[serde(default, deserialize_with = "metadata")]
    pub architecture: OpenRouterArchitecture,
    #[serde(default, deserialize_with = "metadata")]
    pub top_provider: OpenRouterTopProvider,
    #[serde(default, deserialize_with = "metadata")]
    pub pricing: OpenRouterPricing,
    #[serde(default, deserialize_with = "metadata")]
    pub reasoning: OpenRouterReasoning,
}

// Optional metadata is not a contract. A changed field must not invalidate
// the model's slug, its other capabilities or the rest of the catalog.
fn metadata<'de, D, T>(deserializer: D) -> std::result::Result<T, D::Error>
where
    D: serde::Deserializer<'de>,
    T: serde::de::DeserializeOwned + Default,
{
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(serde_json::from_value(value).unwrap_or_default())
}

fn token_count<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Option<u64>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_u64().or_else(|| value.as_str()?.parse().ok()))
}

impl OpenRouterModel {
    /// Namespaced local picker ID; send `id`, not this value, to OpenRouter.
    pub fn catalog_id(&self) -> String {
        format!("openrouter/{}", self.id)
    }

    pub fn supports_tools(&self) -> bool {
        self.supports_parameter("tools")
    }

    pub fn supports_images(&self) -> bool {
        self.architecture
            .input_modalities
            .iter()
            .any(|modality| modality == "image")
    }

    pub fn supports_reasoning(&self) -> bool {
        !self.reasoning.supported_efforts.is_empty()
            || self.supports_parameter("reasoning")
            || self.supports_parameter("reasoning_effort")
    }

    /// The output limit a request to this model asks for by default: the catalog's ceiling, held
    /// to [`DEFAULT_OUTPUT_CEILING`]. `None` when the catalog lists none, which leaves the limit
    /// to the provider.
    pub fn default_output_limit(&self) -> Option<u64> {
        self.top_provider
            .max_completion_tokens
            .filter(|limit| *limit > 0)
            .map(|limit| limit.min(DEFAULT_OUTPUT_CEILING))
    }

    pub fn supports_parameter(&self, parameter: &str) -> bool {
        self.supported_parameters
            .iter()
            .flatten()
            .any(|p| p == parameter)
    }

    fn supports_text_output(&self) -> bool {
        // Older API responses omit modality metadata. Do not discard those.
        self.architecture.output_modalities.is_empty()
            || self
                .architecture
                .output_modalities
                .iter()
                .any(|m| m == "text")
    }
}

#[derive(Deserialize)]
struct ModelsResponse {
    #[serde(deserialize_with = "model_rows")]
    data: Vec<OpenRouterModel>,
}

// Keep the envelope strict. Skip non-objects and rows without a string ID.
// normalize_models rejects the entire snapshot if no chat model survived.
fn model_rows<'de, D: serde::Deserializer<'de>>(
    deserializer: D,
) -> std::result::Result<Vec<OpenRouterModel>, D::Error> {
    let rows = Vec::<serde_json::Value>::deserialize(deserializer)?;
    Ok(rows
        .into_iter()
        .filter_map(|row| serde_json::from_value(row).ok())
        .collect())
}

#[derive(Clone, Deserialize, Serialize)]
struct CachedCatalog {
    version: u32,
    fetched_at: u64,
    #[serde(deserialize_with = "model_rows")]
    models: Vec<OpenRouterModel>,
}

impl CachedCatalog {
    fn due_in(&self, now: u64) -> Duration {
        now.checked_sub(self.fetched_at)
            .map(|age| CACHE_TTL.saturating_sub(Duration::from_secs(age)))
            .unwrap_or_default()
    }

    fn fresh_at(&self, now: u64) -> bool {
        !self.due_in(now).is_zero()
    }
}

/// Read the last valid catalog without making network requests. Its age does not
/// affect usability, so offline startup can still populate the model picker.
pub fn read_cached_models(cache_path: &Path) -> Result<Vec<OpenRouterModel>> {
    if let Some(cache) = memory_cache(cache_path) {
        return Ok(cache.models);
    }
    let cache = read_cache(cache_path)?;
    remember_cache(cache_path, &cache);
    Ok(cache.models)
}

/// Read a single routing slug without copying the whole snapshot on every turn.
pub fn cached_model(cache_path: &Path, id: &str) -> Option<OpenRouterModel> {
    with_cache(cache_path, |cache| {
        cache.models.iter().find(|model| model.id == id).cloned()
    })?
}

pub fn cached_pricing(cache_path: &Path, id: &str) -> Option<OpenRouterPricing> {
    with_cache(cache_path, |cache| {
        cache
            .models
            .iter()
            .find(|model| model.id == id)
            .map(|model| model.pricing.clone())
    })?
}

/// Time until the OpenRouter catalog expires. A missing or future-dated
/// snapshot is due now. Use the recorded fetch time even if the file was copied.
pub fn refresh_due_in(cache_path: &Path) -> Duration {
    with_cache(cache_path, |cache| cache.due_in(unix_now())).unwrap_or_default()
}

fn with_cache<T>(cache_path: &Path, read: impl FnOnce(&CachedCatalog) -> T) -> Option<T> {
    {
        let memory = MEMORY_CACHE
            .lock()
            .unwrap_or_else(std::sync::PoisonError::into_inner);
        if let Some(cache) = memory.get(cache_path) {
            return Some(read(cache));
        }
    }
    let cache = read_cache(cache_path).ok()?;
    remember_cache(cache_path, &cache);
    Some(read(&cache))
}

/// Adopt a valid snapshot written by another process, without making an HTTP
/// request. A local fetch updates memory before writing to disk, so its own
/// file notification is normally a no-op. Report only picker content changes.
pub fn reload_cached_models(cache_path: &Path) -> Result<bool> {
    let disk = read_cache(cache_path)?;
    let now = unix_now();
    let mut memory = MEMORY_CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner);
    let changed = if let Some(current) = memory.get(cache_path) {
        // Two processes can refresh in the same second. Prefer the atomic
        // disk replacement on a tie, but never regress to an older snapshot.
        if disk.fetched_at > now
            || (current.fetched_at <= now && disk.fetched_at < current.fetched_at)
        {
            return Ok(false);
        }
        current.models != disk.models
    } else {
        true
    };
    memory.insert(cache_path.to_owned(), disk);
    Ok(changed)
}

/// Refresh an absent/stale catalog, or force a refresh regardless of age.
///
/// Call at startup and periodically (e.g. every [`CACHE_TTL`]) so newly published
/// models appear without changing the binary or editing configuration. A valid
/// cached catalog is returned on automatic refresh failures. A forced refresh
/// propagates HTTP or malformed-response failures so an explicit CLI refresh
/// cannot report success using old data. A failed refresh never advances the cache
/// timestamp, so later calls retry. Successful responses replace the snapshot,
/// adding new models and dropping models removed by OpenRouter.
///
/// The catalog is public: deliberately send no authentication or user data.
pub async fn refresh_models(
    client: &reqwest::Client,
    cache_path: &Path,
    force: bool,
) -> Result<Vec<OpenRouterModel>> {
    refresh_models_from(client, cache_path, force, OPENROUTER_MODELS_URL).await
}

async fn refresh_models_from(
    client: &reqwest::Client,
    cache_path: &Path,
    force: bool,
    models_url: &str,
) -> Result<Vec<OpenRouterModel>> {
    // An absent or unreadable disk cache must leave a live snapshot intact.
    let _ = reload_cached_models(cache_path);
    let cached = memory_cache(cache_path);
    if !force
        && let Some(cache) = &cached
        && cache.fresh_at(unix_now())
    {
        return Ok(cache.models.clone());
    }

    match fetch_models(client, models_url).await {
        Ok(models) => {
            let cache = CachedCatalog {
                version: CACHE_VERSION,
                fetched_at: unix_now(),
                models,
            };
            remember_cache(cache_path, &cache);
            // A read-only home must not prevent use of the live catalog.
            if let Err(error) = write_cache(cache_path, &cache) {
                tracing::warn!(%error, "could not persist OpenRouter model catalog");
            }
            Ok(cache.models)
        }
        Err(error) if force => Err(error),
        Err(error) => match cached {
            Some(cache) => {
                tracing::warn!(%error, "OpenRouter catalog refresh failed; using cached models");
                Ok(cache.models)
            }
            None => Err(error),
        },
    }
}

fn memory_cache(cache_path: &Path) -> Option<CachedCatalog> {
    MEMORY_CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .get(cache_path)
        .cloned()
}

fn remember_cache(cache_path: &Path, cache: &CachedCatalog) {
    MEMORY_CACHE
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
        .insert(cache_path.to_path_buf(), cache.clone());
}

async fn fetch_models(client: &reqwest::Client, models_url: &str) -> Result<Vec<OpenRouterModel>> {
    let mut response = client
        .get(models_url)
        .timeout(FETCH_TIMEOUT)
        .send()
        .await
        .context("fetch OpenRouter model catalog")?
        .error_for_status()
        .context("OpenRouter model catalog request failed")?;
    if response
        .content_length()
        .is_some_and(|len| len > MAX_CATALOG_BYTES as u64)
    {
        bail!("OpenRouter model catalog exceeds size limit");
    }
    let mut bytes = Vec::new();
    while let Some(chunk) = response
        .chunk()
        .await
        .context("read OpenRouter model catalog")?
    {
        ensure!(
            bytes.len().saturating_add(chunk.len()) <= MAX_CATALOG_BYTES,
            "OpenRouter model catalog exceeds size limit"
        );
        bytes.extend_from_slice(&chunk);
    }
    let response: ModelsResponse =
        serde_json::from_slice(&bytes).context("invalid OpenRouter model catalog")?;
    normalize_models(response.data)
}

fn normalize_models(models: Vec<OpenRouterModel>) -> Result<Vec<OpenRouterModel>> {
    let mut unique = BTreeMap::new();
    for mut model in models {
        // Reject invalid routing slugs and non-chat models, but never filter by
        // tool support, provider, pricing or an allowlist of known model names.
        if model.id.is_empty()
            || model
                .id
                .chars()
                .any(|c| c.is_whitespace() || c.is_control())
            || !model.supports_text_output()
        {
            continue;
        }
        if model.name.is_empty() {
            model.name = model.id.clone();
        }
        unique.insert(model.id.clone(), model);
    }
    ensure!(
        !unique.is_empty(),
        "OpenRouter returned no valid chat models"
    );
    Ok(unique.into_values().collect())
}

fn read_cache(cache_path: &Path) -> Result<CachedCatalog> {
    let file = std::fs::File::open(cache_path).context("open OpenRouter model cache")?;
    ensure!(
        file.metadata()?.len() <= MAX_CATALOG_BYTES as u64,
        "OpenRouter model cache exceeds size limit"
    );
    let mut cache: CachedCatalog =
        serde_json::from_reader(BufReader::new(file)).context("invalid OpenRouter model cache")?;
    ensure!(
        cache.version == CACHE_VERSION,
        "unsupported OpenRouter model cache version"
    );
    cache.models = normalize_models(cache.models)?;
    Ok(cache)
}

fn write_cache(cache_path: &Path, cache: &CachedCatalog) -> Result<()> {
    let parent = cache_path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or(Path::new("."));
    std::fs::create_dir_all(parent).context("create OpenRouter model cache directory")?;
    let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
    serde_json::to_writer(temporary.as_file_mut(), cache)?;
    temporary.as_file_mut().flush()?;
    temporary.as_file().sync_all()?;
    temporary
        .persist(cache_path)
        .context("replace OpenRouter model cache")?;
    Ok(())
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

#[cfg(test)]
#[allow(
    clippy::disallowed_methods,
    reason = "clients only connect to the local test server"
)]
mod tests {
    use super::*;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};

    fn model(id: &str) -> OpenRouterModel {
        serde_json::from_value(serde_json::json!({"id": id})).unwrap()
    }

    fn cache(path: &Path, ids: &[&str], fetched_at: u64) {
        write_cache(
            path,
            &CachedCatalog {
                version: CACHE_VERSION,
                fetched_at,
                models: ids.iter().map(|id| model(id)).collect(),
            },
        )
        .unwrap();
    }

    async fn serve_once(status: u16, body: String) -> (String, tokio::task::JoinHandle<()>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let url = format!("http://{}/models", listener.local_addr().unwrap());
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut request = [0; 4096];
            let count = socket.read(&mut request).await.unwrap();
            let request = String::from_utf8_lossy(request.get(..count).unwrap());
            assert!(!request.to_lowercase().contains("authorization:"));
            let response = format!(
                "HTTP/1.1 {status} Response\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            );
            socket.write_all(response.as_bytes()).await.unwrap();
        });
        (url, server)
    }

    #[test]
    fn retains_models_without_tools_and_discovers_metadata() {
        let raw = serde_json::json!({"data": [
            {"id": "new-provider/new-model", "context_length": 123456,
             "supported_parameters": ["tools", "reasoning"],
             "architecture": {"input_modalities": ["text", "image"], "output_modalities": ["text"]},
             "top_provider": {"max_completion_tokens": 8192},
             "pricing": {"prompt": "0.000001", "completion": "0.000002"}},
            {"id": "provider/plain-chat", "supported_parameters": []},
            {"id": "provider/image", "architecture": {"output_modalities": ["image"]}},
            {"id": ""}, {"id": "provider/plain-chat"}
        ]});
        let response: ModelsResponse = serde_json::from_value(raw).unwrap();
        let models = normalize_models(response.data).unwrap();
        assert_eq!(models.len(), 2);
        let new_model = models
            .iter()
            .find(|m| m.id == "new-provider/new-model")
            .unwrap();
        assert_eq!(new_model.catalog_id(), "openrouter/new-provider/new-model");
        assert!(new_model.supports_tools());
        assert!(new_model.supports_images());
        assert!(new_model.supports_reasoning());
        assert_eq!(new_model.top_provider.max_completion_tokens, Some(8192));
        assert_eq!(new_model.pricing.prompt.as_deref(), Some("0.000001"));
        assert!(
            models
                .iter()
                .any(|m| m.id == "provider/plain-chat" && !m.supports_tools())
        );
    }

    #[tokio::test]
    async fn mixed_catalog_keeps_new_chat_models_and_independent_capabilities() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.json");
        cache(&path, &["old/retired"], 1);
        let response = serde_json::json!({"data":[
            null, 23, {}, {"id": false}, {"id":"invalid slug"},
            {"id":"moonshotai/kimi-k3.2-flash", "name":null, "description":{"localized":"Kimi"},
             "context_length":"262144", "pricing":{"prompt":"0.001", "completion":{}},
             "top_provider":{"max_completion_tokens":"32768", "context_length":0},
             "supported_parameters":["tools","reasoning","future_flag"],
             "reasoning":{"supported_efforts":["high","future"], "default_effort":{}},
             "architecture":{"input_modalities":null, "output_modalities":["text"]}},
            {"id":"~future/flash-latest:free","supported_parameters":null,"reasoning":"new format"},
            {"id":"vendor/text","supported_parameters":[],"context_length":-1},
            {"id":"vendor/audio","architecture":{"input_modalities":null,"output_modalities":["audio"]}}
        ]});
        let (url, server) = serve_once(200, response.to_string()).await;
        let models = refresh_models_from(&reqwest::Client::new(), &path, false, &url)
            .await
            .unwrap();
        server.await.unwrap();
        assert_eq!(models.len(), 3);
        assert_eq!(read_cache(&path).unwrap().models, models);
        let kimi = cached_model(&path, "moonshotai/kimi-k3.2-flash").unwrap();
        assert_eq!(kimi.name, kimi.id);
        assert_eq!(kimi.context_length, Some(262144));
        assert_eq!(kimi.default_output_limit(), Some(32768));
        assert!(kimi.supports_tools() && kimi.supports_reasoning());
        assert_eq!(kimi.reasoning.supported_efforts, ["high", "future"]);
        assert_eq!(kimi.pricing.prompt.as_deref(), Some("0.001"));
        assert!(kimi.pricing.completion.is_none());
        assert_eq!(
            cached_model(&path, "~future/flash-latest:free")
                .unwrap()
                .supported_parameters,
            None
        );
        assert_eq!(
            cached_model(&path, "vendor/text")
                .unwrap()
                .supported_parameters,
            Some(vec![])
        );
        assert!(cached_model(&path, "old/retired").is_none());
    }

    #[tokio::test]
    async fn all_bad_rows_do_not_replace_a_good_snapshot_even_on_force() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.json");
        cache(&path, &["vendor/offline"], 1);
        let before = std::fs::read(&path).unwrap();
        let (url, server) = serve_once(
            200,
            r#"{"data":[null,{},{"id":3},{"id":"bad slug"}]}"#.into(),
        )
        .await;
        assert!(
            refresh_models_from(&reqwest::Client::new(), &path, true, &url)
                .await
                .is_err()
        );
        server.await.unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert!(refresh_due_in(&path).is_zero());
        assert!(cached_model(&path, "vendor/offline").is_some());
    }

    #[test]
    fn disk_notifications_deduplicate_own_writes_and_reject_stale_or_broken_files() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("catalog.json");
        let now = unix_now();
        cache(&path, &["vendor/a"], now - 10);
        assert!(reload_cached_models(&path).unwrap());
        assert!(!reload_cached_models(&path).unwrap());
        cache(&path, &["vendor/a"], now);
        assert!(!reload_cached_models(&path).unwrap());
        cache(&path, &["vendor/b"], now);
        assert!(reload_cached_models(&path).unwrap());
        assert!(cached_model(&path, "vendor/b").is_some());
        for stamp in [now - 5, now + 3600] {
            cache(&path, &["vendor/rejected"], stamp);
            assert!(!reload_cached_models(&path).unwrap());
        }
        std::fs::write(&path, b"{").unwrap();
        assert!(reload_cached_models(&path).is_err());
        assert!(cached_model(&path, "vendor/b").is_some());
    }

    #[tokio::test]
    async fn a_same_second_replacement_or_a_future_clock_cannot_hide_new_models() {
        for offset in [0, 86400] {
            let dir = tempfile::tempdir().unwrap();
            let path = dir.path().join("catalog.json");
            let now = unix_now();
            cache(&path, &["vendor/old"], now + offset);
            assert!(cached_model(&path, "vendor/old").is_some());
            assert_eq!(refresh_due_in(&path).is_zero(), offset != 0);
            cache(&path, &["vendor/new"], now);
            let result =
                refresh_models_from(&reqwest::Client::new(), &path, false, "invalid://unused")
                    .await
                    .unwrap();
            assert_eq!(result.first().unwrap().id, "vendor/new");
            assert!(cached_model(&path, "vendor/new").is_some());
            assert!(refresh_due_in(&path) > Duration::from_secs(3500));
        }
    }

    #[test]
    fn the_default_output_limit_is_the_listed_one_up_to_the_ceiling() {
        let listed = |limit: serde_json::Value| -> Option<u64> {
            let model: OpenRouterModel = serde_json::from_value(serde_json::json!({
                "id": "provider/model",
                "top_provider": {"max_completion_tokens": limit},
            }))
            .unwrap();
            model.default_output_limit()
        };
        assert_eq!(listed(8_192.into()), Some(8_192));
        assert_eq!(listed(131_072.into()), Some(131_072));
        // MiniMax M4 as listed; MiniMax itself refused anything over 262,144.
        assert_eq!(listed(524_288.into()), Some(DEFAULT_OUTPUT_CEILING));
        assert_eq!(listed(0.into()), None);
        assert_eq!(listed(serde_json::Value::Null), None);
    }

    #[test]
    fn cache_expiry_and_future_timestamps() {
        let cache = CachedCatalog {
            version: CACHE_VERSION,
            fetched_at: 100,
            models: vec![model("a/b")],
        };
        assert_eq!(cache.due_in(100), CACHE_TTL);
        assert_eq!(
            cache.due_in(100 + CACHE_TTL.as_secs() - 17),
            Duration::from_secs(17)
        );
        assert!(cache.fresh_at(100));
        assert!(cache.fresh_at(100 + CACHE_TTL.as_secs() - 1));
        assert!(!cache.fresh_at(100 + CACHE_TTL.as_secs()));
        assert!(!cache.fresh_at(99));
    }

    #[tokio::test]
    async fn fresh_cache_avoids_network_and_force_adds_new_models() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        cache(&path, &["provider/old"], unix_now());
        let client = reqwest::Client::new();
        let old = refresh_models_from(&client, &path, false, "invalid://not-used")
            .await
            .unwrap();
        assert_eq!(old.first().unwrap().id, "provider/old");

        let (url, server) = serve_once(
            200,
            r#"{"data":[{"id":"provider/old"},{"id":"new/new-chat"}]}"#.into(),
        )
        .await;
        let new = refresh_models_from(&client, &path, true, &url)
            .await
            .unwrap();
        server.await.unwrap();
        assert_eq!(new.len(), 2);
        assert!(new.iter().any(|m| m.id == "new/new-chat"));
        assert_eq!(read_cached_models(&path).unwrap(), new);
    }

    #[tokio::test]
    async fn expired_cache_refresh_replaces_removed_models() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested/models.json");
        cache(&path, &["provider/retired"], 1);
        let (url, server) = serve_once(200, r#"{"data":[{"id":"provider/new"}]}"#.into()).await;
        let models = refresh_models_from(&reqwest::Client::new(), &path, false, &url)
            .await
            .unwrap();
        server.await.unwrap();
        assert_eq!(models.len(), 1);
        assert_eq!(models.first().unwrap().id, "provider/new");
        assert!(read_cache(&path).unwrap().fetched_at > 1);
    }

    #[tokio::test]
    async fn failed_or_invalid_refresh_preserves_stale_cache_and_timestamp() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        cache(&path, &["provider/available-offline"], 1);
        let before = std::fs::read(&path).unwrap();
        for (status, body) in [
            (503, "unavailable"),
            (200, "not-json"),
            (200, r#"{"data":[]}"#),
            (200, r#"{"error":{"message":"bad response"}}"#),
        ] {
            let (url, server) = serve_once(status, body.into()).await;
            let models = refresh_models_from(&reqwest::Client::new(), &path, false, &url)
                .await
                .unwrap();
            server.await.unwrap();
            assert_eq!(models.first().unwrap().id, "provider/available-offline");
            assert_eq!(std::fs::read(&path).unwrap(), before);
        }
    }

    #[tokio::test]
    async fn corrupt_cache_recovers_and_empty_first_fetch_errors() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        std::fs::write(&path, "corrupt").unwrap();
        let (url, server) = serve_once(200, r#"{"data":[]}"#.into()).await;
        assert!(
            refresh_models_from(&reqwest::Client::new(), &path, false, &url)
                .await
                .is_err()
        );
        server.await.unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "corrupt");

        let (url, server) =
            serve_once(200, r#"{"data":[{"id":"provider/recovered"}]}"#.into()).await;
        refresh_models_from(&reqwest::Client::new(), &path, false, &url)
            .await
            .unwrap();
        server.await.unwrap();
        assert_eq!(
            read_cached_models(&path).unwrap().first().unwrap().id,
            "provider/recovered"
        );
    }

    #[tokio::test]
    async fn successful_fetch_survives_cache_write_failure_in_memory() {
        let dir = tempfile::tempdir().unwrap();
        // A regular file cannot be the parent directory of the cache, reliably
        // simulating a write failure even when tests run with elevated access.
        let parent = dir.path().join("not-a-directory");
        std::fs::write(&parent, "file").unwrap();
        let path = parent.join("models.json");
        let (url, server) =
            serve_once(200, r#"{"data":[{"id":"provider/live-only"}]}"#.into()).await;
        let models = refresh_models_from(&reqwest::Client::new(), &path, false, &url)
            .await
            .unwrap();
        server.await.unwrap();
        assert!(!path.exists());
        assert_eq!(read_cached_models(&path).unwrap(), models);
        let cached =
            refresh_models_from(&reqwest::Client::new(), &path, false, "invalid://not-used")
                .await
                .unwrap();
        assert_eq!(cached, models);
    }

    #[tokio::test]
    async fn periodic_refresh_observes_a_newer_snapshot_from_another_process() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        cache(&path, &["provider/old"], 1);
        assert_eq!(
            read_cached_models(&path).unwrap().first().unwrap().id,
            "provider/old"
        );

        // Simulate an atomic update by another running CLI process. Normal reads
        // stay in memory until periodic refresh picks up the newer disk snapshot.
        cache(&path, &["provider/added-elsewhere"], unix_now());
        let models =
            refresh_models_from(&reqwest::Client::new(), &path, false, "invalid://not-used")
                .await
                .unwrap();
        assert_eq!(models.first().unwrap().id, "provider/added-elsewhere");
        assert_eq!(read_cached_models(&path).unwrap(), models);
    }

    #[tokio::test]
    async fn explicit_refresh_reports_failure_without_losing_cached_models() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        cache(&path, &["provider/available-offline"], 1);
        let before = std::fs::read(&path).unwrap();
        let (url, server) = serve_once(503, "unavailable".into()).await;
        assert!(
            refresh_models_from(&reqwest::Client::new(), &path, true, &url)
                .await
                .is_err()
        );
        server.await.unwrap();
        assert_eq!(std::fs::read(&path).unwrap(), before);
        assert_eq!(
            read_cached_models(&path).unwrap().first().unwrap().id,
            "provider/available-offline"
        );
    }

    /// One model's prices come from the cache on disk, then from memory, without a copy of
    /// the catalog; an unknown id or an unreadable cache has none.
    #[test]
    fn cached_pricing_reads_one_model() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("models.json");
        let priced: OpenRouterModel = serde_json::from_value(serde_json::json!({
            "id": "provider/priced",
            "pricing": {"prompt": "0.000001", "completion": "0.000002", "input_cache_read": "0"}
        }))
        .unwrap();
        write_cache(
            &path,
            &CachedCatalog {
                version: CACHE_VERSION,
                fetched_at: 1,
                models: vec![priced.clone(), model("provider/unpriced")],
            },
        )
        .unwrap();
        assert_eq!(
            cached_pricing(&path, "provider/priced"),
            Some(priced.pricing.clone())
        );
        // Now in memory: still found after the file is gone.
        std::fs::remove_file(&path).unwrap();
        assert_eq!(
            cached_pricing(&path, "provider/priced"),
            Some(priced.pricing)
        );
        assert_eq!(
            cached_pricing(&path, "provider/unpriced"),
            Some(OpenRouterPricing::default())
        );
        assert_eq!(cached_pricing(&path, "openrouter/provider/priced"), None);
        assert_eq!(cached_pricing(&path, "provider/absent"), None);
        assert_eq!(
            cached_pricing(&dir.path().join("missing.json"), "provider/priced"),
            None
        );
    }

    /// Nulls where objects or lists are expected read as empty, and reasoning support is
    /// either parameter name.
    #[test]
    fn nulls_and_parameters() {
        let sparse: OpenRouterModel = serde_json::from_value(serde_json::json!({
            "id": "p/m", "supported_parameters": null, "architecture": null,
            "top_provider": null, "pricing": null, "reasoning": null, "description": null
        }))
        .unwrap();
        assert!(
            !sparse.supports_tools() && !sparse.supports_images() && !sparse.supports_reasoning()
        );
        assert_eq!(sparse.default_output_limit(), None);
        assert_eq!(sparse.pricing, OpenRouterPricing::default());
        let effort: OpenRouterModel = serde_json::from_value(serde_json::json!({
            "id": "p/r", "supported_parameters": ["reasoning_effort", "temperature"],
            "reasoning": {"supported_efforts": ["low", "high"], "default_effort": "high"}
        }))
        .unwrap();
        assert!(effort.supports_reasoning());
        assert!(effort.supports_parameter("temperature"));
        assert!(!effort.supports_parameter("tools"));
        assert_eq!(effort.reasoning.supported_efforts, ["low", "high"]);
    }

    /// The catalog is kept sorted by id; a repeated id keeps its last entry; a model whose
    /// outputs include text is a chat model even when it also makes images.
    #[test]
    fn normalized_catalogs_are_sorted_chat_models() {
        let entry = |value: serde_json::Value| -> OpenRouterModel {
            serde_json::from_value(value).unwrap()
        };
        let models = normalize_models(vec![
            entry(serde_json::json!({"id": "z/model", "name": "Z"})),
            entry(serde_json::json!({"id": "a/model", "name": "Old"})),
            entry(serde_json::json!({"id": "a/model", "name": "New"})),
            entry(serde_json::json!({"id": "m/both", "architecture": {"output_modalities": ["image", "text"]}})),
            entry(serde_json::json!({"id": "m/audio", "architecture": {"output_modalities": ["audio"]}})),
        ])
        .unwrap();
        let summary: Vec<_> = models
            .iter()
            .map(|m| (m.id.as_str(), m.name.as_str()))
            .collect();
        assert_eq!(
            summary,
            [("a/model", "New"), ("m/both", "m/both"), ("z/model", "Z")]
        );
    }
}
