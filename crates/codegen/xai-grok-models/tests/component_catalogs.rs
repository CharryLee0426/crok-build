//! Component tests for the provider model catalogs through their public API: hand-written
//! cache files on disk, and `refresh_models` with a client whose every request goes to a
//! local proxy that refuses it, so no test can reach the real providers.

use std::path::Path;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use serde_json::{Value, json};
use xai_grok_models::pricing::{CallTokens, openrouter_price};
use xai_grok_models::{anthropic, deepseek, meta, openrouter};

/// A proxy on 127.0.0.1 that accepts each connection and closes it at once, counting them.
struct RefusingProxy {
    client: reqwest::Client,
    attempts: Arc<AtomicUsize>,
    task: tokio::task::JoinHandle<()>,
}

impl RefusingProxy {
    async fn start() -> Self {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let address = listener.local_addr().unwrap();
        let attempts = Arc::new(AtomicUsize::new(0));
        let counter = attempts.clone();
        let task = tokio::spawn(async move {
            while let Ok((socket, _)) = listener.accept().await {
                counter.fetch_add(1, Ordering::SeqCst);
                drop(socket);
            }
        });
        // Setting a proxy also turns off the system proxy settings.
        #[allow(
            clippy::disallowed_methods,
            reason = "the client only reaches the local refusing proxy"
        )]
        let client = reqwest::Client::builder()
            .proxy(reqwest::Proxy::all(format!("http://{address}")).unwrap())
            .build()
            .unwrap();
        Self {
            client,
            attempts,
            task,
        }
    }

    fn attempts(&self) -> usize {
        self.attempts.load(Ordering::SeqCst)
    }
}

impl Drop for RefusingProxy {
    fn drop(&mut self) {
        self.task.abort();
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_secs()
}

fn write_cache(path: &Path, fetched_at: u64, models: Value) {
    let body = json!({"version": 1, "fetched_at": fetched_at, "models": models});
    std::fs::write(path, body.to_string()).unwrap();
}

/// The four catalogs, driven the same way: refresh with or without force, and read back.
#[derive(Clone, Copy, Debug)]
enum Provider {
    Anthropic,
    DeepSeek,
    Meta,
    OpenRouter,
}

const PROVIDERS: [Provider; 4] = [
    Provider::Anthropic,
    Provider::DeepSeek,
    Provider::Meta,
    Provider::OpenRouter,
];

impl Provider {
    /// Two entries, written in reverse id order, plus one no catalog keeps.
    fn cache_models(self) -> Value {
        match self {
            Provider::Anthropic => json!([
                {"id": "claude-b", "name": "B"},
                {"id": "claude-a", "name": ""},
                {"id": "bad id", "name": "dropped"}
            ]),
            Provider::DeepSeek => json!([
                {"id": "deepseek-b", "name": "B", "input_modalities": null, "effort": null},
                {"id": "deepseek-a", "name": ""},
                {"id": "", "name": "dropped"}
            ]),
            Provider::Meta => json!([
                {"id": "muse-b", "name": "B"},
                {"id": "muse-a", "name": ""},
                {"id": "bad id", "name": "dropped"}
            ]),
            Provider::OpenRouter => json!([
                {"id": "p/b", "name": "B"},
                {"id": "p/a", "name": ""},
                {"id": "p/image-only", "architecture": {"output_modalities": ["image"]}}
            ]),
        }
    }

    /// What the catalog makes of `cache_models`: ids and names in the order it keeps them.
    /// Anthropic and Meta keep the provider's order; DeepSeek and OpenRouter sort by id.
    fn expected(self) -> Vec<(&'static str, &'static str)> {
        match self {
            Provider::Anthropic => vec![("claude-b", "B"), ("claude-a", "claude-a")],
            Provider::DeepSeek => vec![("deepseek-a", "deepseek-a"), ("deepseek-b", "B")],
            Provider::Meta => vec![("muse-b", "B"), ("muse-a", "muse-a")],
            Provider::OpenRouter => vec![("p/a", "p/a"), ("p/b", "B")],
        }
    }

    async fn refresh(
        self,
        client: &reqwest::Client,
        path: &Path,
        force: bool,
    ) -> anyhow::Result<Vec<(String, String)>> {
        let key = "sk-component-secret";
        Ok(match self {
            Provider::Anthropic => anthropic::refresh_models(client, path, key, force)
                .await?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::DeepSeek => deepseek::refresh_models(client, path, key, force)
                .await?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::Meta => meta::refresh_models(client, path, key, force)
                .await?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::OpenRouter => openrouter::refresh_models(client, path, force)
                .await?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
        })
    }

    fn read(self, path: &Path) -> anyhow::Result<Vec<(String, String)>> {
        Ok(match self {
            Provider::Anthropic => anthropic::read_cached_models(path)?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::DeepSeek => deepseek::read_cached_models(path)?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::Meta => meta::read_cached_models(path)?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
            Provider::OpenRouter => openrouter::read_cached_models(path)?
                .into_iter()
                .map(|m| (m.id, m.name))
                .collect(),
        })
    }

    /// Whether `error` is the catalog's "the key was refused" error.
    fn is_key_rejected(self, error: &anyhow::Error) -> bool {
        match self {
            Provider::Anthropic => error.downcast_ref::<anthropic::KeyRejected>().is_some(),
            Provider::DeepSeek => error.downcast_ref::<deepseek::KeyRejected>().is_some(),
            Provider::Meta => error.downcast_ref::<meta::KeyRejected>().is_some(),
            Provider::OpenRouter => false,
        }
    }
}

fn owned(pairs: Vec<(&str, &str)>) -> Vec<(String, String)> {
    pairs
        .into_iter()
        .map(|(a, b)| (a.to_owned(), b.to_owned()))
        .collect()
}

/// A hand-written cache is cleaned when read: unusable entries dropped, names filled in,
/// each catalog's order applied.
#[test]
fn hand_written_caches_are_read_and_cleaned() {
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let path = dir.path().join(format!("{provider:?}.json"));
        write_cache(&path, 1, provider.cache_models());
        assert_eq!(
            provider.read(&path).unwrap(),
            owned(provider.expected()),
            "{provider:?}"
        );
    }
}

/// A cache from another version, a corrupt one, one with no usable model and a missing one
/// are errors, not empty lists.
#[test]
fn unusable_caches_are_errors() {
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let other_version = dir.path().join(format!("{provider:?}-v2.json"));
        std::fs::write(
            &other_version,
            json!({"version": 2, "fetched_at": 1, "models": provider.cache_models()}).to_string(),
        )
        .unwrap();
        let corrupt = dir.path().join(format!("{provider:?}-corrupt.json"));
        std::fs::write(&corrupt, "{\"version\": 1").unwrap();
        let empty = dir.path().join(format!("{provider:?}-empty.json"));
        write_cache(&empty, 1, json!([{"id": ""}]));
        let missing = dir.path().join(format!("{provider:?}-missing.json"));
        for path in [other_version, corrupt, empty, missing] {
            assert!(
                provider.read(&path).is_err(),
                "{provider:?} {}",
                path.display()
            );
        }
    }
}

/// A fresh cache answers an automatic refresh without any request.
#[tokio::test]
async fn a_fresh_cache_makes_no_request() {
    let proxy = RefusingProxy::start().await;
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let path = dir.path().join(format!("{provider:?}.json"));
        write_cache(&path, now(), provider.cache_models());
        let models = provider.refresh(&proxy.client, &path, false).await.unwrap();
        assert_eq!(models, owned(provider.expected()), "{provider:?}");
    }
    assert_eq!(proxy.attempts(), 0);
}

/// A stale cache is refreshed, and when the provider cannot be reached the stale list is
/// used and the file is left as it was.
#[tokio::test]
async fn a_stale_cache_outlives_a_failed_refresh() {
    let proxy = RefusingProxy::start().await;
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let path = dir.path().join(format!("{provider:?}.json"));
        write_cache(&path, 1, provider.cache_models());
        let before = std::fs::read(&path).unwrap();
        let tried = proxy.attempts();
        let models = provider.refresh(&proxy.client, &path, false).await.unwrap();
        assert_eq!(models, owned(provider.expected()), "{provider:?}");
        assert!(proxy.attempts() > tried, "{provider:?} made no request");
        assert_eq!(std::fs::read(&path).unwrap(), before, "{provider:?}");
    }
}

/// A forced refresh reports the failure, which is not mistaken for a refused key and does
/// not carry the key; the cached list stays readable.
#[tokio::test]
async fn a_forced_refresh_reports_the_failure() {
    let proxy = RefusingProxy::start().await;
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let path = dir.path().join(format!("{provider:?}.json"));
        write_cache(&path, now(), provider.cache_models());
        let error = provider
            .refresh(&proxy.client, &path, true)
            .await
            .unwrap_err();
        assert!(!provider.is_key_rejected(&error), "{provider:?}");
        assert!(
            !format!("{error:#}").contains("sk-component-secret"),
            "{provider:?}: {error:#}"
        );
        assert_eq!(
            provider.read(&path).unwrap(),
            owned(provider.expected()),
            "{provider:?}"
        );
    }
}

/// With no cache and no provider there is no list: an error, and no file is created.
#[tokio::test]
async fn no_cache_and_no_provider_is_an_error() {
    let proxy = RefusingProxy::start().await;
    let dir = tempfile::tempdir().unwrap();
    for provider in PROVIDERS {
        let path = dir
            .path()
            .join(format!("{provider:?}").to_lowercase())
            .join("models.json");
        assert!(
            provider.refresh(&proxy.client, &path, false).await.is_err(),
            "{provider:?}"
        );
        assert!(!path.exists(), "{provider:?}");
    }
}

/// The OpenRouter catalog's cached prices price a call: decimal USD per token become USD per
/// million, a missing cache price is the input price, and an unpriced model has no price.
#[test]
fn openrouter_cached_prices_cost_a_call() {
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("openrouter.json");
    write_cache(
        &path,
        1,
        json!([
            {"id": "vendor/model", "pricing": {"prompt": "0.000003", "completion": "0.000015",
                                               "input_cache_read": "0.0000003"}},
            {"id": "vendor/free", "pricing": {"prompt": "0", "completion": "0"}},
            {"id": "vendor/router", "pricing": {"prompt": "-1", "completion": "-1"}},
            {"id": "vendor/unpriced"}
        ]),
    );
    let call = CallTokens {
        input: 1_000_000,
        cache_read: 1_000_000,
        cache_write: 1_000_000,
        output: 1_000_000,
    };
    let price =
        openrouter_price(&openrouter::cached_pricing(&path, "vendor/model").unwrap()).unwrap();
    // $3 in, $0.30 read, $3 written (the input price), $15 out.
    assert!((price.cost_usd(&call, false) - 21.3).abs() < 1e-9);
    assert_eq!(price.cost_usd_ticks(&call, true), 213_000_000_000);
    let free =
        openrouter_price(&openrouter::cached_pricing(&path, "vendor/free").unwrap()).unwrap();
    assert_eq!(free.cost_usd_ticks(&call, false), 0);
    for id in ["vendor/router", "vendor/unpriced"] {
        let pricing = openrouter::cached_pricing(&path, id).unwrap();
        assert!(openrouter_price(&pricing).is_none(), "{id}");
    }
    assert!(openrouter::cached_pricing(&path, "vendor/absent").is_none());
}

/// The built-in lists stand in before any fetch: each model is usable as listed, with an id
/// that names it on the wire and a picker id in the provider's namespace.
#[test]
fn builtin_lists_are_usable_as_listed() {
    for model in anthropic::builtin_models() {
        assert_eq!(model.catalog_id(), format!("anthropic/{}", model.id));
        assert!(model.max_output_tokens.unwrap() <= model.context_window());
        assert!(!model.efforts.is_empty() && model.adaptive_thinking);
    }
    for model in deepseek::builtin_models() {
        assert_eq!(model.catalog_id(), format!("deepseek/{}", model.id));
        assert!(model.max_output_tokens.unwrap() <= model.context_window());
        let default = model.effort.default_level.clone().unwrap();
        assert!(model.effort.supported_levels.contains(&default));
    }
    for model in meta::builtin_models() {
        assert_eq!(model.catalog_id(), format!("meta/{}", model.id));
        assert!(model.max_output_tokens.unwrap() <= model.context_window());
        let default = model.effort.default_level.clone().unwrap();
        assert!(
            model.effort.supported_levels.contains(&default),
            "{}",
            model.id
        );
    }
}
