//! Locally authenticated providers, kept separate from the xAI remote catalog.

use std::num::NonZeroU64;
use std::path::PathBuf;

use indexmap::IndexMap;
use xai_grok_login::AuthProviderRef;
use xai_grok_login::provider_auth::{ModelProvider, has_provider_credential};
use xai_grok_models::anthropic::{self, AnthropicModel};
use xai_grok_models::deepseek::{self, DeepSeekModel};
use xai_grok_models::glm;
use xai_grok_models::meta::{self, MetaModel};
use xai_grok_models::openrouter::{self, OpenRouterModel};
use xai_grok_sampling_types::{
    AnthropicOptions, ApiBackend, PromptCacheTtl, ReasoningEffort, ReasoningEffortOption,
};

use super::config::{Config, ModelEntry, ModelInfo};
use super::model_providers::ModelProviderConfig;

pub use xai_grok_models::anthropic::ANTHROPIC_BASE_URL;
pub use xai_grok_models::deepseek::DEEPSEEK_BASE_URL;
pub use xai_grok_models::glm::{GLM_BASE_URL, GLM_CN_BASE_URL};
pub use xai_grok_models::meta::META_BASE_URL;
pub use xai_grok_models::openrouter::OPENROUTER_BASE_URL;
pub const CODEX_BASE_URL: &str = "https://chatgpt.com/backend-api/codex";

/// Shown wherever a sign-in is needed. xAI account sign-in is not supported, so a provider
/// sign-in (or a `[model.*]` entry with its own key, or `XAI_API_KEY`) is the only route.
pub const PROVIDER_SIGN_IN_REQUIRED: &str = "No model provider is signed in. Quit and run \
`crok login openai-codex`, `crok login openrouter`, `crok login anthropic`, `crok login deepseek`, \
`crok login glm` or `crok login meta` (or set OPENROUTER_API_KEY, ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, \
ZAI_API_KEY or META_API_KEY), then start Crok again.";

/// `5m` or `1h`: how long Anthropic keeps this session's prompt cache between requests.
/// Set as `CROK_ANTHROPIC_CACHE_TTL`; the binary copies every `CROK_*` variable onto its `GROK_*` name.
const ANTHROPIC_CACHE_TTL_ENV: &str = "GROK_ANTHROPIC_CACHE_TTL";

/// `off` stops requests from asking Anthropic where they differ from the one before.
/// Set as `CROK_ANTHROPIC_CACHE_DIAGNOSTICS`.
const ANTHROPIC_CACHE_DIAGNOSTICS_ENV: &str = "GROK_ANTHROPIC_CACHE_DIAGNOSTICS";

/// Offer provider setup only when no explicit model choice or usable credential applies.
pub fn needs_provider_setup(cfg: &Config) -> bool {
    if cfg.default_model_override.is_some()
        || cfg.models.default.is_some()
        || std::env::var("GROK_DEFAULT_MODEL").is_ok()
    {
        return false;
    }
    let models = super::config::resolve_model_list(cfg, None);
    !super::auth_method::should_advertise_xai_api_key(false, models.values())
}

/// Keep only the non-interactive `xai.api_key` method, which carries provider, `[model.*]`,
/// and `XAI_API_KEY` credentials; the xAI account methods (`cached_token`, `grok.com`,
/// `oidc`) are never advertised. With no credential the list is empty and the client
/// shows [`PROVIDER_SIGN_IN_REQUIRED`].
pub(crate) fn provider_auth_methods(
    built: super::auth_method::BuiltAuthMethods,
) -> super::auth_method::BuiltAuthMethods {
    use super::auth_method::{AuthMethodKind, BuiltAuthMethods, XAI_API_KEY_METHOD_ID};
    let methods: Vec<_> = built
        .methods
        .into_iter()
        .filter(|m| AuthMethodKind::from_id(m.id()).is_api_key())
        .collect();
    let default_auth_method_id = (!methods.is_empty())
        .then(|| agent_client_protocol::AuthMethodId::new(XAI_API_KEY_METHOD_ID));
    BuiltAuthMethods {
        methods,
        default_auth_method_id,
    }
}

/// The saved model lists, by file name in the crok home.
pub(crate) const OPENROUTER_CACHE_FILE: &str = "openrouter-models.json";
const DEEPSEEK_CACHE_FILE: &str = "deepseek-models.json";
const ANTHROPIC_CACHE_FILE: &str = "anthropic-models.json";
const META_CACHE_FILE: &str = "meta-models.json";
/// Output limits learned from providers' refusals; see `xai_grok_models::output_limits`.
const LEARNED_OUTPUT_LIMITS_FILE: &str = "learned-output-limits.json";

pub fn openrouter_cache_path() -> PathBuf {
    xai_grok_config::grok_home().join(OPENROUTER_CACHE_FILE)
}

pub fn deepseek_cache_path() -> PathBuf {
    xai_grok_config::grok_home().join(DEEPSEEK_CACHE_FILE)
}

pub fn anthropic_cache_path() -> PathBuf {
    xai_grok_config::grok_home().join(ANTHROPIC_CACHE_FILE)
}

pub fn meta_cache_path() -> PathBuf {
    xai_grok_config::grok_home().join(META_CACHE_FILE)
}

pub fn learned_output_limits_path() -> PathBuf {
    xai_grok_config::grok_home().join(LEARNED_OUTPUT_LIMITS_FILE)
}

/// Have the output limits this process learns saved in the crok home, and the saved ones applied.
/// Unit tests keep theirs in memory so that no test reads or writes the real home.
fn keep_learned_output_limits() {
    #[cfg(not(test))]
    {
        static OPENED: std::sync::Once = std::sync::Once::new();
        OPENED.call_once(|| {
            xai_grok_models::output_limits::open(&learned_output_limits_path());
        });
    }
}

pub(crate) fn provider_from_id(id: &str) -> Option<ModelProvider> {
    ModelProvider::from_id(id)
}

/// The provider's own endpoint and the wire format spoken there. Its credential goes nowhere else.
fn route(provider: ModelProvider) -> (&'static str, ApiBackend) {
    match provider {
        ModelProvider::OpenRouter => (OPENROUTER_BASE_URL, ApiBackend::OpenRouter),
        ModelProvider::OpenAiCodex => (CODEX_BASE_URL, ApiBackend::OpenAiCodex),
        ModelProvider::DeepSeek => (DEEPSEEK_BASE_URL, ApiBackend::DeepSeek),
        ModelProvider::Glm => (GLM_BASE_URL, ApiBackend::Glm),
        ModelProvider::GlmCn => (GLM_CN_BASE_URL, ApiBackend::Glm),
        ModelProvider::Anthropic => (ANTHROPIC_BASE_URL, ApiBackend::Messages),
        ModelProvider::Meta => (META_BASE_URL, ApiBackend::Meta),
    }
}

/// Request shaping for Anthropic's own endpoint, and `None` for any other host that speaks the
/// Messages protocol: a gateway or another vendor's compatible API may refuse what this one needs.
pub(crate) fn anthropic_options(backend: &ApiBackend, base_url: &str) -> Option<AnthropicOptions> {
    matches_auth_route(ModelProvider::Anthropic, base_url, backend.clone()).then(|| {
        AnthropicOptions {
            cache_ttl: anthropic_cache_ttl(std::env::var(ANTHROPIC_CACHE_TTL_ENV).ok().as_deref()),
            cache_diagnostics: anthropic_cache_diagnostics(
                std::env::var(ANTHROPIC_CACHE_DIAGNOSTICS_ENV)
                    .ok()
                    .as_deref(),
            ),
        }
    })
}

/// On unless told otherwise. Each request of a conversation then names the response before it,
/// and Anthropic answers with the first place the two differ: what made a request miss the cache.
/// For that it keeps hashes and token counts of each such request for a short time, and no prompt text.
fn anthropic_cache_diagnostics(configured: Option<&str>) -> bool {
    !matches!(
        configured
            .map(|value| value.trim().to_ascii_lowercase())
            .as_deref(),
        Some("0" | "off" | "false" | "no")
    )
}

/// An hour unless told otherwise. A session is worked on in bursts: between two prompts, during a
/// long build or while a permission prompt waits, more than five minutes pass, and a five-minute
/// entry is then gone and the whole conversation is written again at more than the input price.
fn anthropic_cache_ttl(configured: Option<&str>) -> PromptCacheTtl {
    match configured.map(str::trim).filter(|value| !value.is_empty()) {
        None => PromptCacheTtl::default(),
        Some(value) => value.parse().unwrap_or_else(|error: String| {
            tracing::warn!(%error, "ignoring CROK_ANTHROPIC_CACHE_TTL");
            PromptCacheTtl::default()
        }),
    }
}

pub(crate) fn provider_defaults(id: &str) -> Option<ModelProviderConfig> {
    let (base_url, api_backend) = route(provider_from_id(id)?);
    Some(ModelProviderConfig {
        base_url: Some(base_url.into()),
        api_backend: Some(api_backend),
        ..Default::default()
    })
}

/// Provider configuration may supply just a key, headers, or context override;
/// retain the built-in endpoint and wire protocol for any unspecified fields.
pub(crate) fn resolved_provider_defaults(cfg: &Config, id: &str) -> Option<ModelProviderConfig> {
    let defaults = provider_defaults(id)?;
    let mut configured = cfg.model_providers.get(id).cloned().unwrap_or_default();
    configured.base_url = configured.base_url.or(defaults.base_url);
    configured.api_backend = configured.api_backend.or(defaults.api_backend);
    Some(configured)
}

pub(crate) fn enabled(cfg: &Config, provider: ModelProvider) -> bool {
    let id = provider.as_str();
    let prefix = format!("{id}/");
    has_provider_credential(&xai_grok_config::grok_home(), provider)
        || cfg.model_providers.contains_key(id)
        || cfg.config_models.iter().any(|(key, model)| {
            key.starts_with(&prefix) || model.model_provider.as_deref() == Some(id)
        })
        || cfg
            .default_model_override
            .as_deref()
            .is_some_and(|m| m.starts_with(&prefix))
        || cfg
            .models
            .default
            .as_deref()
            .is_some_and(|m| m.starts_with(&prefix))
        || std::env::var("GROK_DEFAULT_MODEL").is_ok_and(|m| m.starts_with(&prefix))
}

/// Refreshing is public for `grok models --refresh`; routine starts honor the TTL.
pub async fn refresh_openrouter_models(cfg: &Config, force: bool) -> anyhow::Result<usize> {
    if !enabled(cfg, ModelProvider::OpenRouter) && !force {
        return Ok(0);
    }
    // Startup, model-list requests and the timer can all arrive together.
    // Recheck the shared cache after the first fetch instead of racing it.
    static REFRESH: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = REFRESH.lock().await;
    let models = openrouter::refresh_models(
        &xai_grok_http::shared_client(),
        &openrouter_cache_path(),
        force,
    )
    .await?;
    Ok(models.len())
}

/// Fetch DeepSeek's model list with the signed-in key. Public for `crok login deepseek` and
/// `crok models --refresh`; routine starts honor the TTL. Without a key there is nothing to ask with.
pub async fn refresh_deepseek_models(cfg: &Config, force: bool) -> anyhow::Result<usize> {
    if !enabled(cfg, ModelProvider::DeepSeek) && !force {
        return Ok(0);
    }
    let home = xai_grok_config::grok_home();
    let Some(credential) =
        xai_grok_login::provider_auth::read_provider_credential(&home, ModelProvider::DeepSeek)?
    else {
        return Ok(0);
    };
    let models = deepseek::refresh_models(
        &xai_grok_http::shared_client(),
        &deepseek_cache_path(),
        credential.access_token(),
        force,
    )
    .await?;
    Ok(models.len())
}

/// Fetch Anthropic's model list with the signed-in key. Public for `crok login anthropic` and
/// `crok models --refresh`; routine starts honor the TTL. Without a key there is nothing to ask with.
pub async fn refresh_anthropic_models(cfg: &Config, force: bool) -> anyhow::Result<usize> {
    if !enabled(cfg, ModelProvider::Anthropic) && !force {
        return Ok(0);
    }
    let home = xai_grok_config::grok_home();
    let Some(credential) =
        xai_grok_login::provider_auth::read_provider_credential(&home, ModelProvider::Anthropic)?
    else {
        return Ok(0);
    };
    let models = anthropic::refresh_models(
        &xai_grok_http::shared_client(),
        &anthropic_cache_path(),
        credential.access_token(),
        force,
    )
    .await?;
    Ok(models.len())
}

/// Fetch Meta's model list with the signed-in key. Public for `crok login meta` and
/// `crok models --refresh`; routine starts honor the TTL. Without a key there is nothing to ask with.
pub async fn refresh_meta_models(cfg: &Config, force: bool) -> anyhow::Result<usize> {
    if !enabled(cfg, ModelProvider::Meta) && !force {
        return Ok(0);
    }
    let home = xai_grok_config::grok_home();
    let Some(credential) =
        xai_grok_login::provider_auth::read_provider_credential(&home, ModelProvider::Meta)?
    else {
        return Ok(0);
    };
    let models = meta::refresh_models(
        &xai_grok_http::shared_client(),
        &meta_cache_path(),
        credential.access_token(),
        force,
    )
    .await?;
    Ok(models.len())
}

pub(crate) async fn warm_catalog(cfg: &Config) {
    if !crate::util::config::resolve_remote_fetch_enabled() {
        return;
    }
    let (openrouter, deepseek, anthropic, meta) = tokio::join!(
        refresh_openrouter_models(cfg, false),
        refresh_deepseek_models(cfg, false),
        refresh_anthropic_models(cfg, false),
        refresh_meta_models(cfg, false)
    );
    if let Err(error) = openrouter {
        tracing::warn!(%error, "OpenRouter model discovery failed; using cached models");
    }
    if let Err(error) = deepseek {
        tracing::warn!(%error, "DeepSeek model discovery failed; using cached models");
    }
    if let Err(error) = anthropic {
        tracing::warn!(%error, "Anthropic model discovery failed; using cached models");
    }
    if let Err(error) = meta {
        tracing::warn!(%error, "Meta model discovery failed; using cached models");
    }
}

/// Schedule against the last successful fetch. Starting an agent shortly
/// before expiry must not postpone discovery by another full TTL.
pub(crate) fn provider_refresh_delay(cfg: &Config) -> std::time::Duration {
    if !crate::util::config::resolve_remote_fetch_enabled()
        || !enabled(cfg, ModelProvider::OpenRouter)
    {
        return openrouter::CACHE_TTL;
    }
    let remaining = openrouter::refresh_due_in(&openrouter_cache_path());
    if remaining.is_zero() {
        // A failed automatic refresh keeps the old timestamp. Retry soon
        // without spinning on an offline or unavailable endpoint.
        std::time::Duration::from_secs(5 * 60)
    } else {
        remaining
    }
}

/// What a start does about the providers' model lists.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CatalogAtStart {
    /// Every list in use was fetched within [`openrouter::CACHE_TTL`]: nothing to ask for.
    Fresh,
    /// Every list in use has a copy from an earlier start, some of them old. Start goes on with the
    /// copies and they are fetched again behind it.
    RefreshBehind,
    /// A provider in use has no list yet: start waits for it.
    FetchFirst,
}

/// Decides from the saved lists alone. Check the recorded OpenRouter timestamp
/// as well as the file age so copying a cache cannot prolong its lifetime.
pub(crate) fn catalog_at_start(cfg: &Config) -> CatalogAtStart {
    catalog_at_start_in(cfg, &xai_grok_config::grok_home())
}

/// [`catalog_at_start`] for the saved lists and keys in `home`.
fn catalog_at_start_in(cfg: &Config, home: &std::path::Path) -> CatalogAtStart {
    // As the refresh functions: a provider that needs a key and has none is not asked.
    let keyed = |provider| enabled(cfg, provider) && has_provider_credential(home, provider);
    type IsSaved = fn(&std::path::Path) -> bool;
    let lists: [(bool, PathBuf, IsSaved); 4] = [
        (
            enabled(cfg, ModelProvider::OpenRouter),
            home.join(OPENROUTER_CACHE_FILE),
            |path| openrouter::read_cached_models(path).is_ok(),
        ),
        (
            keyed(ModelProvider::DeepSeek),
            home.join(DEEPSEEK_CACHE_FILE),
            |path| deepseek::read_cached_models(path).is_ok(),
        ),
        (
            keyed(ModelProvider::Anthropic),
            home.join(ANTHROPIC_CACHE_FILE),
            |path| anthropic::read_cached_models(path).is_ok(),
        ),
        (
            keyed(ModelProvider::Meta),
            home.join(META_CACHE_FILE),
            |path| meta::read_cached_models(path).is_ok(),
        ),
    ];
    let mut state = CatalogAtStart::Fresh;
    for (in_use, path, is_saved) in lists {
        if !in_use {
            continue;
        }
        if !is_saved(&path) {
            return CatalogAtStart::FetchFirst;
        }
        let recent = std::fs::metadata(&path)
            .and_then(|meta| meta.modified())
            .ok()
            .and_then(|modified| modified.elapsed().ok())
            .is_some_and(|age| age < openrouter::CACHE_TTL);
        if !recent
            || (path.ends_with(OPENROUTER_CACHE_FILE)
                && openrouter::refresh_due_in(&path).is_zero())
        {
            state = CatalogAtStart::RefreshBehind;
        }
    }
    state
}

/// Set when a start went on with saved lists that are due a refresh; the refresh watcher takes it.
static REFRESH_OWED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether a start left its model lists to be fetched behind it. True once per such start.
pub(crate) fn take_refresh_owed() -> bool {
    REFRESH_OWED.swap(false, std::sync::atomic::Ordering::Relaxed)
}

/// [`warm_catalog`] for a start: it waits for the network only when a provider in use has no list
/// at all. Lists saved by an earlier start are good enough to start with (a model missing from
/// one can still be named), so an old one costs the start nothing, where it used to cost a
/// request of up to ten seconds on every start more than an hour after the last.
pub(crate) async fn warm_catalog_at_start(cfg: &Config) {
    if crate::util::config::resolve_remote_fetch_enabled() && waits_for_fetch(catalog_at_start(cfg))
    {
        warm_catalog(cfg).await;
    }
}

/// Whether a start in `state` waits for the lists to be fetched. One that goes on with old lists
/// leaves word for the refresh watcher instead ([`take_refresh_owed`]).
fn waits_for_fetch(state: CatalogAtStart) -> bool {
    match state {
        CatalogAtStart::Fresh => false,
        CatalogAtStart::RefreshBehind => {
            REFRESH_OWED.store(true, std::sync::atomic::Ordering::Relaxed);
            false
        }
        CatalogAtStart::FetchFirst => true,
    }
}

pub(crate) fn warm_catalog_blocking(cfg: &Config) {
    if !crate::util::config::resolve_remote_fetch_enabled()
        || !waits_for_fetch(catalog_at_start(cfg))
    {
        return;
    }
    let cfg = cfg.clone();
    let (tx, rx) = std::sync::mpsc::channel();
    let _ = std::thread::Builder::new()
        .name("provider-models".into())
        .spawn(move || {
            if let Ok(runtime) = tokio::runtime::Builder::new_current_thread()
                .enable_all()
                .build()
            {
                runtime.block_on(warm_catalog(&cfg));
            }
            let _ = tx.send(());
        });
    let _ = rx.recv_timeout(std::time::Duration::from_secs(11));
}

pub(crate) fn cached_models() -> Vec<OpenRouterModel> {
    openrouter::read_cached_models(&openrouter_cache_path()).unwrap_or_default()
}

/// The account's own model list once fetched, and the built-in one until then.
pub(crate) fn deepseek_models() -> Vec<DeepSeekModel> {
    deepseek::read_cached_models(&deepseek_cache_path())
        .unwrap_or_else(|_| deepseek::builtin_models())
}

/// The account's own model list once fetched, and the built-in one until then.
pub(crate) fn anthropic_models() -> Vec<AnthropicModel> {
    anthropic::read_cached_models(&anthropic_cache_path())
        .unwrap_or_else(|_| anthropic::builtin_models())
}

/// The account's own model list once fetched, and the built-in one until then.
pub(crate) fn meta_models() -> Vec<MetaModel> {
    meta::read_cached_models(&meta_cache_path()).unwrap_or_else(|_| meta::builtin_models())
}

/// Read all capabilities together so a refresh cannot mix two generations
/// of metadata on the same request.
pub(crate) fn openrouter_capabilities(
    backend: &ApiBackend,
    model: &str,
) -> xai_grok_sampler::config::OpenRouterCapabilities {
    if *backend != ApiBackend::OpenRouter {
        return Default::default();
    }
    openrouter::cached_model(&openrouter_cache_path(), model)
        .map(catalog_capabilities)
        .unwrap_or_default()
}

fn catalog_capabilities(
    model: OpenRouterModel,
) -> xai_grok_sampler::config::OpenRouterCapabilities {
    let known = model.supported_parameters.is_some();
    xai_grok_sampler::config::OpenRouterCapabilities {
        supports_tools: known.then(|| model.supports_tools()),
        supports_reasoning: (known || !model.reasoning.supported_efforts.is_empty())
            .then(|| model.supports_reasoning()),
        lightest_reasoning_effort: lightest_effort(&model),
        image_input: (!model.architecture.input_modalities.is_empty())
            .then(|| model.supports_images()),
        max_output_tokens: model
            .top_provider
            .max_completion_tokens
            .filter(|limit| *limit > 0),
        supported_parameters: model.supported_parameters,
        supported_efforts: model.reasoning.supported_efforts,
    }
}

/// The least of the efforts `model` lists that crok knows.
fn lightest_effort(model: &OpenRouterModel) -> Option<ReasoningEffort> {
    const LEAST_FIRST: [ReasoningEffort; 7] = [
        ReasoningEffort::None,
        ReasoningEffort::Minimal,
        ReasoningEffort::Low,
        ReasoningEffort::Medium,
        ReasoningEffort::High,
        ReasoningEffort::Xhigh,
        ReasoningEffort::Max,
    ];
    let offered: Vec<ReasoningEffort> = model
        .reasoning
        .supported_efforts
        .iter()
        .filter_map(|effort| effort.parse().ok())
        .collect();
    LEAST_FIRST
        .into_iter()
        .find(|effort| offered.contains(effort))
}

/// Whether `model` on `backend` reads images, where the provider's catalog says.
/// The sampler leaves images out of requests to a model that does not.
pub(crate) fn image_support(backend: &ApiBackend, model: &str) -> Option<bool> {
    match backend {
        ApiBackend::DeepSeek => deepseek_models()
            .iter()
            .find(|entry| entry.id == model)
            .and_then(DeepSeekModel::supports_images),
        ApiBackend::Glm => glm::model(model).map(|entry| entry.supports_images),
        ApiBackend::Meta => meta_models()
            .iter()
            .find(|entry| entry.id == model)
            .and_then(MetaModel::supports_images),
        ApiBackend::ChatCompletions
        | ApiBackend::Responses
        | ApiBackend::OpenRouter
        | ApiBackend::OpenAiCodex
        | ApiBackend::Messages => None,
    }
}

fn entry(provider: ModelProvider, id: &str, slug: &str, name: &str, context: u64) -> ModelEntry {
    let (base_url, backend) = route(provider);
    ModelEntry {
        info: ModelInfo {
            id: Some(id.into()),
            model: slug.into(),
            name: Some(name.into()),
            base_url: base_url.into(),
            api_backend: backend,
            context_window: NonZeroU64::new(context.max(1)).unwrap(),
            ..Default::default()
        },
        mtls_cert_dir: None,
        api_key: None,
        env_key: None,
        auth_provider: Some(AuthProviderRef::builtin(provider)),
        api_base_url: None,
    }
}

pub(crate) fn openrouter_entry(model: &OpenRouterModel) -> ModelEntry {
    let context = model
        .context_length
        .filter(|n| *n > 0)
        .or(model.top_provider.context_length.filter(|n| *n > 0))
        .unwrap_or(200_000);
    let mut entry = entry(
        ModelProvider::OpenRouter,
        &model.catalog_id(),
        &model.id,
        &model.name,
        context,
    );
    entry.info.description = model.description.clone();
    entry.info.model_family = model.id.split('/').next().map(str::to_owned);
    entry.info.supports_reasoning_effort = model.supports_reasoning();
    let mut efforts: Vec<ReasoningEffortOption> = model
        .reasoning
        .supported_efforts
        .iter()
        .filter_map(|effort| serde_json::from_value(serde_json::Value::String(effort.clone())).ok())
        .collect();
    let declared_default = model
        .reasoning
        .default_effort
        .as_deref()
        .and_then(|effort| effort.parse::<ReasoningEffort>().ok());
    if !efforts.is_empty() {
        let default_effort = declared_default
            .filter(|default| efforts.iter().any(|e| e.value == *default))
            .or_else(|| efforts.first().map(|e| e.value));
        for effort in &mut efforts {
            effort.default = Some(effort.value) == default_effort;
        }
        entry.info.supports_reasoning_effort = true;
        entry.info.reasoning_effort = default_effort;
        entry.info.reasoning_efforts = efforts;
    } else if model.reasoning.supported_efforts.is_empty() && model.supports_reasoning() {
        // Older catalog responses may not enumerate efforts. Keep their
        // explicit default, but do not invent an effort the provider disallows.
        entry.info.reasoning_effort = declared_default;
    } else if !model.reasoning.supported_efforts.is_empty() {
        // New effort names do not invalidate the model; leave reasoning at the
        // service default until the client understands those effort values.
        entry.info.supports_reasoning_effort = false;
    }
    // Not the catalog's ceiling as it stands: see `openrouter::DEFAULT_OUTPUT_CEILING`. A model's
    // own `max_completion_tokens` in config.toml is applied after this and is sent as written.
    entry.info.max_completion_tokens = model
        .default_output_limit()
        .and_then(|n| u32::try_from(n).ok());
    entry
}

/// A provider's effort menu: `levels` in its order, with `default` (or else the first) preselected.
fn set_efforts(
    entry: &mut ModelEntry,
    levels: &[ReasoningEffort],
    default: Option<ReasoningEffort>,
) {
    let default = default
        .filter(|level| levels.contains(level))
        .or(levels.first().copied());
    entry.info.supports_reasoning_effort = !levels.is_empty();
    entry.info.reasoning_effort = default;
    entry.info.reasoning_efforts = levels
        .iter()
        .map(|level| ReasoningEffortOption {
            id: <&'static str>::from(*level).to_owned(),
            value: *level,
            label: xai_grok_sampling_types::effort_label(*level),
            description: None,
            default: Some(*level) == default,
        })
        .collect();
}

pub(crate) fn deepseek_entry(model: &DeepSeekModel) -> ModelEntry {
    let mut entry = entry(
        ModelProvider::DeepSeek,
        &model.catalog_id(),
        &model.id,
        &model.name,
        model.context_window(),
    );
    entry.info.model_family = Some("deepseek".into());
    // The output limit is left to the service (64K while thinking): its 384K ceiling is a cap, not a default.
    let listed: Vec<ReasoningEffort> = model
        .effort
        .supported_levels
        .iter()
        .filter_map(|level| level.parse().ok())
        .collect();
    if !listed.is_empty() {
        let default = model
            .effort
            .default_level
            .as_deref()
            .and_then(|level| level.parse().ok())
            .or(listed.first().copied());
        // `none` turns thinking off; DeepSeek lists only the levels that keep it on.
        let levels: Vec<_> = std::iter::once(ReasoningEffort::None)
            .chain(listed)
            .collect();
        set_efforts(&mut entry, &levels, default);
    }
    entry
}

/// The effort a model runs at when a request names none, which is what the picker preselects:
/// naming the default changes nothing about the request the model sees, so it costs no cache.
/// Opus 5.5 and Haiku 5.5 default to `medium`; every other model to `high`.
fn anthropic_default_effort(model: &str) -> ReasoningEffort {
    if model.starts_with("claude-opus-5-5") || model.starts_with("claude-haiku-5-5") {
        ReasoningEffort::Medium
    } else {
        ReasoningEffort::High
    }
}

pub(crate) fn anthropic_entry(model: &AnthropicModel) -> ModelEntry {
    let mut entry = entry(
        ModelProvider::Anthropic,
        &model.catalog_id(),
        &model.id,
        &model.name,
        model.context_window(),
    );
    // An API key goes in `x-api-key`; `Authorization: Bearer` is for OAuth tokens.
    entry.info.auth_scheme = xai_grok_sampler::AuthScheme::XApiKey;
    // Reasoning from another family cannot be sent here, nor this one's there: a switch between families compacts first.
    entry.info.model_family = Some("anthropic".into());
    entry.info.max_completion_tokens = model
        .max_output_tokens
        .filter(|n| *n > 0)
        .and_then(|n| u32::try_from(n).ok());
    // A request with an effort also asks for adaptive thinking, which earlier models refuse:
    // they think only with a token budget, and run here without thinking.
    if model.adaptive_thinking {
        let levels: Vec<ReasoningEffort> = model
            .efforts
            .iter()
            .filter_map(|level| level.parse().ok())
            .collect();
        set_efforts(
            &mut entry,
            &levels,
            Some(anthropic_default_effort(&model.id)),
        );
    }
    entry
}

/// The plan's models reason at `low`, `high` or `max` and cannot be told not to.
fn glm_entry(provider: ModelProvider, model: &glm::GlmModel) -> ModelEntry {
    let id = format!("{provider}/{}", model.id);
    let mut entry = entry(provider, &id, model.id, model.name, model.context_window);
    entry.info.model_family = Some("glm".into());
    entry.info.max_completion_tokens = Some(model.max_output_tokens);
    set_efforts(
        &mut entry,
        &[
            ReasoningEffort::Low,
            ReasoningEffort::High,
            ReasoningEffort::Max,
        ],
        Some(ReasoningEffort::Max),
    );
    entry
}

/// Muse models always reason. `reasoning_effort: "none"` is a 400 on every one,
/// so the picker offers only the levels the model's list names.
pub(crate) fn meta_entry(model: &MetaModel) -> ModelEntry {
    let mut entry = entry(
        ModelProvider::Meta,
        &model.catalog_id(),
        &model.id,
        &model.name,
        model.context_window(),
    );
    // Reasoning from another family cannot be sent here, nor this one's there: a switch between families compacts first.
    entry.info.model_family = Some("meta".into());
    // The output limit is left to the service unless the list states one.
    entry.info.max_completion_tokens = model
        .max_output_tokens
        .filter(|n| *n > 0)
        .and_then(|n| u32::try_from(n).ok());
    let listed: Vec<ReasoningEffort> = model
        .effort
        .supported_levels
        .iter()
        .filter_map(|level| level.parse().ok())
        .collect();
    if !listed.is_empty() {
        let default = model
            .effort
            .default_level
            .as_deref()
            .and_then(|level| level.parse().ok())
            .or(listed.first().copied());
        set_efforts(&mut entry, &listed, default);
    }
    entry
}

pub(crate) fn extend_catalog(cfg: &Config, catalog: &mut IndexMap<String, ModelEntry>) {
    // Every model is resolved through a catalog, so this runs before the first request is sent.
    keep_learned_output_limits();
    extend_catalog_with_models(cfg, catalog, cached_models);
    hide_xai_hosted_models(catalog);
}

/// The built-in and remote catalog entries are served by xAI. Without `XAI_API_KEY` they
/// could only authenticate through an xAI account, which is not supported, so once a
/// provider catalog is active they stay resolvable by id but leave the picker and the
/// default. Grok models remain available through OpenRouter (`openrouter/x-ai/...`).
fn hide_xai_hosted_models(catalog: &mut IndexMap<String, ModelEntry>) {
    let has_provider = catalog.values().any(|entry| {
        entry
            .auth_provider
            .as_ref()
            .is_some_and(|provider| provider.builtin_provider().is_some())
    });
    if !has_provider || super::auth_method::has_xai_api_key_env() {
        return;
    }
    for entry in catalog.values_mut() {
        // `hidden`, not `user_selectable`: the allowlist pass rewrites selectability later.
        if !entry.has_own_credentials() {
            entry.info.hidden = true;
        }
    }
}

fn extend_catalog_with_models(
    cfg: &Config,
    catalog: &mut IndexMap<String, ModelEntry>,
    load_models: impl FnOnce() -> Vec<OpenRouterModel>,
) {
    if enabled(cfg, ModelProvider::OpenRouter) {
        for model in load_models() {
            catalog.insert(model.catalog_id(), openrouter_entry(&model));
        }
        // This routing alias also works before the first successful discovery.
        catalog
            .entry("openrouter/openrouter/auto".into())
            .or_insert_with(|| {
                entry(
                    ModelProvider::OpenRouter,
                    "openrouter/openrouter/auto",
                    "openrouter/auto",
                    "OpenRouter Auto",
                    200_000,
                )
            });
    }
    if enabled(cfg, ModelProvider::OpenAiCodex) {
        // Pi's subscription catalog. Explicit provider config accepts further slugs.
        for (slug, name, context) in [
            ("gpt-6-astra", "GPT-6 Astra", 272_000),
            ("gpt-5.6-sol", "GPT-5.6 Sol", 272_000),
            ("gpt-5.6-terra", "GPT-5.6 Terra", 272_000),
            ("gpt-5.6-luna", "GPT-5.6 Luna", 272_000),
            ("gpt-5.5", "GPT-5.5", 272_000),
            ("gpt-5.3-codex-spark", "GPT-5.3 Codex Spark", 128_000),
        ] {
            let id = format!("openai-codex/{slug}");
            let mut model = entry(ModelProvider::OpenAiCodex, &id, slug, name, context);
            model.info.model_family = Some("openai".into());
            model.info.supports_reasoning_effort = true;
            model.info.reasoning_effort = Some(ReasoningEffort::Medium);
            catalog.insert(id, model);
        }
    }
    if enabled(cfg, ModelProvider::DeepSeek) {
        for model in deepseek_models() {
            catalog.insert(model.catalog_id(), deepseek_entry(&model));
        }
    }
    for provider in [ModelProvider::Glm, ModelProvider::GlmCn] {
        if enabled(cfg, provider) {
            for model in &glm::MODELS {
                let entry = glm_entry(provider, model);
                catalog.insert(format!("{provider}/{}", model.id), entry);
            }
        }
    }
    if enabled(cfg, ModelProvider::Anthropic) {
        for model in anthropic_models() {
            catalog.insert(model.catalog_id(), anthropic_entry(&model));
        }
    }
    if enabled(cfg, ModelProvider::Meta) {
        for model in meta_models() {
            catalog.insert(model.catalog_id(), meta_entry(&model));
        }
    }
    // Allow explicit provider-prefixed slugs even before discovery catches up.
    for id in cfg
        .default_model_override
        .iter()
        .chain(cfg.models.default.iter())
        .chain(cfg.config_models.keys())
        .cloned()
        .chain(std::env::var("GROK_DEFAULT_MODEL").ok())
    {
        if let Some((provider_id, slug)) = id.split_once('/')
            && let Some(provider) = provider_from_id(provider_id)
            && !slug.is_empty()
        {
            catalog.entry(id.clone()).or_insert_with(|| {
                let mut entry = entry(provider, &id, slug, slug, 200_000);
                if provider == ModelProvider::Anthropic {
                    entry.info.auth_scheme = xai_grok_sampler::AuthScheme::XApiKey;
                    entry.info.model_family = Some("anthropic".into());
                }
                if provider == ModelProvider::Meta {
                    entry.info.model_family = Some("meta".into());
                }
                entry
            });
        }
    }
    // Provider-level credentials and connection settings apply to discovered models too.
    for (id, model) in catalog.iter_mut() {
        let Some((provider_id, _)) = id.split_once('/') else {
            continue;
        };
        if !cfg.model_providers.contains_key(provider_id) {
            continue;
        }
        let Some(provider) = resolved_provider_defaults(cfg, provider_id) else {
            continue;
        };
        let overrides = super::config::ConfigModelOverride::default()
            .with_provider_defaults(&provider, provider_id);
        *model = overrides.apply(id, Some(model.clone()), &cfg.endpoints);
    }
}

/// Attach credentials only to the provider's canonical HTTPS endpoint. Model URL
/// overrides must never redirect a subscription token or stored API key.
pub(crate) fn matches_auth_route(
    provider: ModelProvider,
    base_url: &str,
    api_backend: ApiBackend,
) -> bool {
    let (expected_url, expected_backend) = route(provider);
    base_url.trim_end_matches('/') == expected_url && api_backend == expected_backend
}

pub(crate) fn attach_auth(model: &mut ModelEntry, provider: ModelProvider) {
    if !matches_auth_route(
        provider,
        &model.info.base_url,
        model.info.api_backend.clone(),
    ) || model.api_base_url.is_some()
    {
        if model
            .auth_provider
            .as_ref()
            .is_some_and(|p| p.builtin_provider().is_some())
        {
            model.auth_provider = Some(AuthProviderRef::fail_closed(
                "provider endpoint override".into(),
            ));
        }
        return;
    }
    if model.auth_provider.is_none()
        || model
            .auth_provider
            .as_ref()
            .is_some_and(|p| p.builtin_provider().is_some())
    {
        model.auth_provider = Some(AuthProviderRef::builtin(provider));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::agent::config::{resolve_credentials, resolve_model_list};
    use crate::agent::remote_config::resolve_default_model;
    use serial_test::serial;
    use xai_grok_test_support::EnvGuard;

    fn config(source: &str) -> Config {
        Config::new_from_toml_cfg(&toml::from_str(source).unwrap()).unwrap()
    }

    fn discovered_model(id: &str) -> OpenRouterModel {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": "Newly released chat model", "context_length": 65536,
            "description": "Discovered dynamically", "supported_parameters": [],
            "architecture": {"input_modalities": ["text"], "output_modalities": ["text"]}
        }))
        .unwrap()
    }

    fn isolate_default_env() -> [EnvGuard; 4] {
        [
            EnvGuard::unset("XAI_API_KEY"),
            EnvGuard::unset("GROK_CODE_XAI_API_KEY"),
            EnvGuard::unset("GROK_DEFAULT_MODEL"),
            EnvGuard::unset("GROK_DEPLOYMENT_KEY"),
        ]
    }

    /// Provider keys in the developer's shell would sign a provider in and change the default.
    fn isolate_provider_env() -> Vec<EnvGuard> {
        [
            "OPENROUTER_API_KEY",
            "ANTHROPIC_API_KEY",
            "DEEPSEEK_API_KEY",
            "ZAI_API_KEY",
            "ZHIPU_API_KEY",
            "META_API_KEY",
            "MODEL_API_KEY",
        ]
        .into_iter()
        .map(EnvGuard::unset)
        .collect()
    }

    fn provider_only_catalog(cfg: &Config) -> IndexMap<String, ModelEntry> {
        let mut catalog = IndexMap::new();
        let native = xai_grok_models::default_model();
        catalog.insert(native.into(), ModelEntry::fallback(native, &cfg.endpoints));
        let mut router = entry(
            ModelProvider::OpenRouter,
            "openrouter/openrouter/auto",
            "openrouter/auto",
            "OpenRouter Auto",
            200_000,
        );
        router.api_key = Some("sk-openrouter-fixture".into());
        catalog.insert("openrouter/openrouter/auto".into(), router);
        catalog
    }

    /// Writes a provider's saved model list into `home`, last fetched `age` ago.
    fn save_list(
        home: &std::path::Path,
        file: &str,
        models: serde_json::Value,
        age: std::time::Duration,
    ) {
        let path = home.join(file);
        let fetched = std::time::SystemTime::now() - age;
        let fetched_at = fetched
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_secs();
        let cache = serde_json::json!({ "version": 1, "fetched_at": fetched_at, "models": models });
        std::fs::write(&path, cache.to_string()).unwrap();
        std::fs::File::open(&path)
            .unwrap()
            .set_modified(fetched)
            .unwrap();
    }

    /// The regression: a start more than an hour after the last waited for the providers' model
    /// lists (up to ten seconds each) although it had them saved.
    #[test]
    #[serial]
    fn a_start_waits_for_model_lists_only_when_it_has_none() {
        use std::time::Duration;
        let _env = isolate_default_env();
        let _providers = isolate_provider_env();
        let list = || {
            serde_json::json!([{
                "id": "vendor/chat", "name": "Chat", "context_length": 65536,
                "description": "", "supported_parameters": [],
                "architecture": {"input_modalities": ["text"], "output_modalities": ["text"]}
            }])
        };
        // Homes of their own, given by path: the process settles on its own home at first use.
        let home = tempfile::tempdir().unwrap();
        let state = |cfg: &Config| catalog_at_start_in(cfg, home.path());

        // Nothing in use: nothing to fetch.
        assert_eq!(state(&config("")), CatalogAtStart::Fresh);

        let _key = EnvGuard::set("OPENROUTER_API_KEY", "fixture");
        let cfg = config("");
        assert!(enabled(&cfg, ModelProvider::OpenRouter));
        assert_eq!(state(&cfg), CatalogAtStart::FetchFirst, "no list yet");

        save_list(
            home.path(),
            OPENROUTER_CACHE_FILE,
            list(),
            Duration::from_secs(60),
        );
        assert_eq!(state(&cfg), CatalogAtStart::Fresh);

        save_list(
            home.path(),
            OPENROUTER_CACHE_FILE,
            list(),
            Duration::from_secs(3 * 60 * 60),
        );
        assert_eq!(state(&cfg), CatalogAtStart::RefreshBehind);

        // A provider that needs a key and has one, but no list yet, is waited for.
        {
            let _deepseek = EnvGuard::set("DEEPSEEK_API_KEY", "fixture");
            assert_eq!(state(&cfg), CatalogAtStart::FetchFirst);
        }

        // A recently copied cache can already be expired.
        let copied = tempfile::tempdir().unwrap();
        save_list(
            copied.path(),
            OPENROUTER_CACHE_FILE,
            list(),
            Duration::from_secs(7200),
        );
        std::fs::File::open(copied.path().join(OPENROUTER_CACHE_FILE))
            .unwrap()
            .set_modified(std::time::SystemTime::now())
            .unwrap();
        assert_eq!(
            catalog_at_start_in(&cfg, copied.path()),
            CatalogAtStart::RefreshBehind
        );

        // A saved list that cannot be read is no list.
        let broken = tempfile::tempdir().unwrap();
        std::fs::write(broken.path().join(OPENROUTER_CACHE_FILE), "{").unwrap();
        assert_eq!(
            catalog_at_start_in(&cfg, broken.path()),
            CatalogAtStart::FetchFirst
        );
    }

    #[test]
    #[serial]
    fn only_a_start_without_lists_waits_and_one_with_old_lists_owes_a_refresh() {
        let _ = take_refresh_owed();
        assert!(!waits_for_fetch(CatalogAtStart::Fresh));
        assert!(!take_refresh_owed());
        assert!(waits_for_fetch(CatalogAtStart::FetchFirst));
        assert!(!take_refresh_owed());
        assert!(!waits_for_fetch(CatalogAtStart::RefreshBehind));
        assert!(take_refresh_owed(), "the watcher fetches behind the start");
        assert!(!take_refresh_owed(), "once");
    }

    #[test]
    #[serial]
    fn first_run_setup_respects_credentials_and_model_choice() {
        let _env = isolate_default_env();
        let home = tempfile::tempdir().unwrap();
        let _home = EnvGuard::set("GROK_HOME", home.path().to_str().unwrap());
        let _providers = isolate_provider_env();
        assert!(needs_provider_setup(&config("")));
        {
            let _key = EnvGuard::set("OPENROUTER_API_KEY", "fixture");
            assert!(!needs_provider_setup(&config("")));
        }
        // xAI account policy no longer stands in for a provider: setup still runs.
        let mut cfg = config("");
        cfg.grok_com_config.disable_api_key_auth = Some(true);
        assert!(needs_provider_setup(&cfg));
        cfg.grok_com_config.disable_api_key_auth = None;
        cfg.models.default = Some("explicit-model".into());
        assert!(!needs_provider_setup(&cfg));
    }

    #[test]
    fn provider_auth_methods_never_advertise_xai_account_sign_in() {
        use crate::agent::auth_method::{
            AuthMethodsBuildInputs, CACHED_TOKEN_AUTH_METHOD_ID, XAI_API_KEY_METHOD_ID,
            build_auth_methods,
        };
        let build = |has_external_api_key| {
            provider_auth_methods(build_auth_methods(AuthMethodsBuildInputs {
                has_external_api_key,
                has_cached_token: true,
                has_enterprise_oidc: false,
                enterprise_oidc_issuer: None,
                login_label: None,
                has_auth_provider_command: false,
                preferred_method: None,
            }))
        };
        let with_key = build(true);
        let ids: Vec<_> = with_key
            .methods
            .iter()
            .map(|m| m.id().0.to_string())
            .collect();
        assert_eq!(ids, [XAI_API_KEY_METHOD_ID]);
        assert_eq!(
            with_key
                .default_auth_method_id
                .map(|id| id.0.to_string())
                .as_deref(),
            Some(XAI_API_KEY_METHOD_ID),
            "a cached xAI session must not become the default: {CACHED_TOKEN_AUTH_METHOD_ID}"
        );
        let without_key = build(false);
        assert!(
            without_key.methods.is_empty(),
            "no grok.com / cached_token fallback"
        );
        assert!(without_key.default_auth_method_id.is_none());
    }

    #[test]
    #[serial]
    fn xai_hosted_models_leave_the_picker_without_an_xai_api_key() {
        let _env = isolate_default_env();
        let cfg = config("");
        let native = xai_grok_models::default_model();
        let native_only = || {
            let mut catalog = IndexMap::new();
            catalog.insert(
                native.to_string(),
                ModelEntry::fallback(native, &cfg.endpoints),
            );
            let mut byok = ModelEntry::fallback("custom", &cfg.endpoints);
            byok.api_key = Some("fixture".into());
            catalog.insert("custom".into(), byok);
            catalog
        };
        let mut catalog = native_only();
        hide_xai_hosted_models(&mut catalog);
        assert!(
            !catalog[native].info.hidden,
            "no provider catalog: nothing changes"
        );

        let mut catalog = provider_only_catalog(&cfg);
        let mut byok = ModelEntry::fallback("custom", &cfg.endpoints);
        byok.api_key = Some("fixture".into());
        catalog.insert("custom".into(), byok);
        hide_xai_hosted_models(&mut catalog);
        assert!(catalog[native].info.hidden);
        assert!(
            !catalog["custom"].info.hidden,
            "own-key models stay pickable"
        );
        assert!(!catalog["openrouter/openrouter/auto"].info.hidden);

        let _set = EnvGuard::set("XAI_API_KEY", "xai-fixture");
        let mut catalog = provider_only_catalog(&cfg);
        hide_xai_hosted_models(&mut catalog);
        assert!(
            !catalog[native].info.hidden,
            "XAI_API_KEY keeps native models usable"
        );
    }

    #[test]
    #[serial]
    fn provider_only_startup_selects_an_authenticated_provider_without_xai_login() {
        let _env = isolate_default_env();
        let cfg = config("");
        let catalog = provider_only_catalog(&cfg);
        let (id, _, source) = resolve_default_model(&cfg, &catalog, false);
        assert_eq!(id, "openrouter/openrouter/auto");
        assert_eq!(source, super::super::config::ConfigSource::Default);

        // Built-in OAuth references are BYOK even while their expired token is
        // awaiting its pre-turn refresh; startup must not demand an xAI login.
        let oauth = entry(
            ModelProvider::OpenAiCodex,
            "openai-codex/gpt-5.5",
            "gpt-5.5",
            "Codex",
            272_000,
        );
        assert!(crate::agent::auth_method::should_advertise_xai_api_key(
            false,
            [&oauth]
        ));
    }

    #[test]
    #[serial]
    fn explicit_xai_model_preferences_are_not_replaced_by_provider_default() {
        let _env = isolate_default_env();
        let native = xai_grok_models::default_model();
        let mut cfg = config("");
        let catalog = provider_only_catalog(&cfg);

        cfg.default_model_override = Some(native.into());
        assert_eq!(resolve_default_model(&cfg, &catalog, false).0, native);
        cfg.default_model_override = None;
        cfg.models.default = Some(native.into());
        assert_eq!(resolve_default_model(&cfg, &catalog, false).0, native);
        cfg.models.default = None;
        let _explicit_env = EnvGuard::set("GROK_DEFAULT_MODEL", native);
        assert_eq!(resolve_default_model(&cfg, &catalog, false).0, native);
    }

    #[test]
    #[serial]
    fn existing_xai_credentials_preserve_the_native_default() {
        let _env = isolate_default_env();
        let mut cfg = config("");
        let catalog = provider_only_catalog(&cfg);
        let native = xai_grok_models::default_model();
        assert_eq!(resolve_default_model(&cfg, &catalog, true).0, native);
        {
            let _key = EnvGuard::set("XAI_API_KEY", "xai-fixture");
            assert_eq!(resolve_default_model(&cfg, &catalog, false).0, native);
        }
        cfg.endpoints.deployment_key = Some("deployment-fixture".into());
        assert_eq!(resolve_default_model(&cfg, &catalog, false).0, native);
    }

    #[test]
    fn discovery_keeps_native_models_and_adds_models_without_tools() {
        let cfg = config("[model_providers.openrouter]\n[model_providers.openai-codex]");
        let mut catalog = IndexMap::new();
        catalog.insert(
            "native-model".into(),
            ModelEntry::fallback("native-model", &cfg.endpoints),
        );
        extend_catalog_with_models(&cfg, &mut catalog, || {
            vec![discovered_model("fixture/new-model")]
        });

        assert!(catalog.contains_key("native-model"));
        assert!(catalog.contains_key("openai-codex/gpt-5.5"));
        assert!(catalog.contains_key("openrouter/openrouter/auto"));
        let discovered = catalog.get("openrouter/fixture/new-model").unwrap();
        assert_eq!(discovered.info.model, "fixture/new-model");
        assert_eq!(discovered.info.base_url, OPENROUTER_BASE_URL);
        assert_eq!(discovered.info.api_backend, ApiBackend::OpenRouter);
        assert_eq!(discovered.info.context_window.get(), 65536);
        assert_eq!(
            discovered
                .auth_provider
                .as_ref()
                .unwrap()
                .builtin_provider(),
            Some(ModelProvider::OpenRouter)
        );

        // A later snapshot can introduce arbitrary provider/model slugs without
        // adding a constant or changing configuration.
        extend_catalog_with_models(&cfg, &mut catalog, || {
            vec![
                discovered_model("fixture/new-model"),
                discovered_model("brand-new-provider/next-release"),
            ]
        });
        assert_eq!(
            catalog
                .get("openrouter/brand-new-provider/next-release")
                .unwrap()
                .info
                .model,
            "brand-new-provider/next-release"
        );
    }

    #[test]
    fn positive_context_fallback_and_catalog_reasoning_options_are_preserved() {
        let model: OpenRouterModel = serde_json::from_value(serde_json::json!({
            "id": "fixture/reasoner", "context_length": 0,
            "top_provider": {"context_length": 32768, "max_completion_tokens": 4096},
            "supported_parameters": ["reasoning"],
            "reasoning": {"supported_efforts": ["xhigh", "medium", "future-effort"], "default_effort": "xhigh"}
        })).unwrap();
        let entry = openrouter_entry(&model);
        assert_eq!(entry.info.context_window.get(), 32768);
        assert_eq!(entry.info.max_completion_tokens, Some(4096));
        assert_eq!(entry.info.reasoning_effort, Some(ReasoningEffort::Xhigh));
        assert!(entry.info.supports_reasoning_effort);
        assert_eq!(
            entry
                .info
                .reasoning_efforts
                .iter()
                .map(|e| e.value)
                .collect::<Vec<_>>(),
            vec![ReasoningEffort::Xhigh, ReasoningEffort::Medium]
        );
        assert_eq!(
            entry
                .info
                .reasoning_efforts
                .iter()
                .filter(|e| e.default)
                .count(),
            1
        );

        let unknown: OpenRouterModel = serde_json::from_value(serde_json::json!({
            "id": "fixture/future-reasoner", "context_length": 0,
            "supported_parameters": ["reasoning"],
            "reasoning": {"supported_efforts": ["future-effort"], "default_effort": "future-effort"}
        }))
        .unwrap();
        let unknown = openrouter_entry(&unknown);
        assert_eq!(unknown.info.context_window.get(), 200_000);
        assert!(!unknown.info.supports_reasoning_effort);
        assert_eq!(unknown.info.reasoning_effort, None);
    }

    #[test]
    fn lightest_effort_is_the_least_the_catalog_lists() {
        let model = |efforts: serde_json::Value| -> OpenRouterModel {
            serde_json::from_value(serde_json::json!({
                "id": "fixture/reasoner", "supported_parameters": ["reasoning"],
                "reasoning": {"supported_efforts": efforts, "default_effort": "medium"}
            }))
            .unwrap()
        };
        // Muse Spark 1.3 cannot stop reasoning: `minimal` is as little as it takes.
        let muse = model(serde_json::json!([
            "max", "xhigh", "high", "medium", "low", "minimal"
        ]));
        assert_eq!(lightest_effort(&muse), Some(ReasoningEffort::Minimal));
        let can_stop = model(serde_json::json!(["high", "none", "future-effort"]));
        assert_eq!(lightest_effort(&can_stop), Some(ReasoningEffort::None));
        assert_eq!(lightest_effort(&model(serde_json::json!([]))), None);
        assert_eq!(
            lightest_effort(&model(serde_json::json!(["future-effort"]))),
            None
        );
    }

    #[test]
    fn prefixed_models_route_without_a_cached_catalog_entry() {
        let cfg = config(
            r#"
            [models]
            default = "openrouter/fixture-provider/next-default"

            [model."openrouter/fixture-provider/next-configured"]
            name = "Configured before discovery"

            [model."openai-codex/next-codex-model"]
            name = "Future subscription model"

            [model."deepseek/deepseek-v5"]
            [model."glm/glm-6"]
            [model."glm-cn/glm-6"]
        "#,
        );
        let catalog = resolve_model_list(&cfg, None);
        for (id, slug, base_url, backend, provider) in [
            (
                "openrouter/fixture-provider/next-default",
                "fixture-provider/next-default",
                OPENROUTER_BASE_URL,
                ApiBackend::OpenRouter,
                ModelProvider::OpenRouter,
            ),
            (
                "openrouter/fixture-provider/next-configured",
                "fixture-provider/next-configured",
                OPENROUTER_BASE_URL,
                ApiBackend::OpenRouter,
                ModelProvider::OpenRouter,
            ),
            (
                "openai-codex/next-codex-model",
                "next-codex-model",
                CODEX_BASE_URL,
                ApiBackend::OpenAiCodex,
                ModelProvider::OpenAiCodex,
            ),
            (
                "deepseek/deepseek-v5",
                "deepseek-v5",
                DEEPSEEK_BASE_URL,
                ApiBackend::DeepSeek,
                ModelProvider::DeepSeek,
            ),
            (
                "glm/glm-6",
                "glm-6",
                GLM_BASE_URL,
                ApiBackend::Glm,
                ModelProvider::Glm,
            ),
            (
                "glm-cn/glm-6",
                "glm-6",
                GLM_CN_BASE_URL,
                ApiBackend::Glm,
                ModelProvider::GlmCn,
            ),
        ] {
            let model = catalog.get(id).unwrap();
            assert_eq!(model.info.model, slug);
            assert_eq!(model.info.base_url, base_url);
            assert_eq!(model.info.api_backend, backend);
            assert_eq!(
                model.auth_provider.as_ref().unwrap().builtin_provider(),
                Some(provider)
            );
        }
    }

    #[test]
    fn provider_keys_keep_builtin_connection_defaults_for_aliases() {
        let cfg = config(
            r#"
            [model_providers.openrouter]
            api_key = "sk-provider-fixture"
            context_window = 123456

            [model.alias]
            model = "fixture/chat"
            model_provider = "openrouter"
        "#,
        );
        let catalog = resolve_model_list(&cfg, None);
        let model = catalog.get("alias").unwrap();
        assert_eq!(model.info.base_url, OPENROUTER_BASE_URL);
        assert_eq!(model.info.api_backend, ApiBackend::OpenRouter);
        assert_eq!(model.info.context_window.get(), 123456);
        assert_eq!(
            resolve_credentials(model, Some("xai-session-fixture"))
                .api_key
                .as_deref(),
            Some("sk-provider-fixture")
        );
    }

    #[test]
    fn model_config_overrides_discovery_and_provider_defaults() {
        let cfg = config(
            r#"
            [model_providers.openrouter]
            api_key = "sk-provider-fixture"
            context_window = 80000

            [model."openrouter/fixture-priority/new-model"]
            name = "My name"
            context_window = 96000
            api_key = "sk-model-fixture"
        "#,
        );
        let mut discovered = IndexMap::new();
        extend_catalog_with_models(&cfg, &mut discovered, || {
            vec![discovered_model("fixture-priority/new-model")]
        });
        let catalog = resolve_model_list(&cfg, Some(discovered));
        let model = catalog
            .get("openrouter/fixture-priority/new-model")
            .unwrap();
        assert_eq!(model.info.name.as_deref(), Some("My name"));
        assert_eq!(
            model.info.description.as_deref(),
            Some("Discovered dynamically")
        );
        assert_eq!(model.info.context_window.get(), 96000);
        assert_eq!(model.info.model, "fixture-priority/new-model");
        assert_eq!(
            resolve_credentials(model, Some("xai-session-fixture"))
                .api_key
                .as_deref(),
            Some("sk-model-fixture")
        );
    }

    /// MiniMax M4 as OpenRouter listed it on 2026-12-06. MiniMax refused any request asking for
    /// more than 262,144 tokens, so sending the listed ceiling failed every turn.
    fn listed_above_what_it_takes(id: &str) -> OpenRouterModel {
        serde_json::from_value(serde_json::json!({
            "id": id, "name": "MiniMax: MiniMax M4", "context_length": 1_000_000,
            "supported_parameters": ["max_tokens", "reasoning", "tools"],
            "architecture": {"input_modalities": ["text"], "output_modalities": ["text"]},
            "top_provider": {"context_length": 1_000_000, "max_completion_tokens": 524_288}
        }))
        .unwrap()
    }

    #[test]
    fn a_listed_output_ceiling_is_held_to_the_default_unless_the_user_sets_one() {
        let entry = openrouter_entry(&listed_above_what_it_takes("fixture-minimax/m4"));
        assert_eq!(entry.info.max_completion_tokens, Some(131_072));
        assert_eq!(entry.info.context_window.get(), 1_000_000);

        let cfg = config(
            r#"
            [model_providers.openrouter]
            api_key = "sk-provider-fixture"

            [model."openrouter/fixture-minimax/m4-configured"]
            max_completion_tokens = 262144
        "#,
        );
        let mut discovered = IndexMap::new();
        extend_catalog_with_models(&cfg, &mut discovered, || {
            vec![
                listed_above_what_it_takes("fixture-minimax/m4"),
                listed_above_what_it_takes("fixture-minimax/m4-configured"),
            ]
        });
        let catalog = resolve_model_list(&cfg, Some(discovered));
        let limit = |id: &str| catalog.get(id).unwrap().info.max_completion_tokens;
        assert_eq!(limit("openrouter/fixture-minimax/m4"), Some(131_072));
        assert_eq!(
            limit("openrouter/fixture-minimax/m4-configured"),
            Some(262_144),
            "what the user wrote is sent as written"
        );
    }

    #[test]
    fn shared_wire_slugs_resolve_credentials_only_for_the_active_route() {
        let mut catalog = IndexMap::new();
        catalog.insert(
            "openai-codex/gpt-5.5".into(),
            entry(
                ModelProvider::OpenAiCodex,
                "openai-codex/gpt-5.5",
                "gpt-5.5",
                "Codex",
                272_000,
            ),
        );
        let mut custom = entry(
            ModelProvider::OpenAiCodex,
            "custom",
            "gpt-5.5",
            "Custom",
            200_000,
        );
        custom.info.base_url = "https://proxy.example/v1".into();
        custom.info.api_backend = ApiBackend::Responses;
        custom.api_key = Some("custom-key".into());
        attach_auth(&mut custom, ModelProvider::OpenAiCodex);
        catalog.insert("custom".into(), custom);

        let resolved = crate::agent::config::find_model_by_route(
            &catalog,
            "gpt-5.5",
            "https://proxy.example/v1",
            ApiBackend::Responses,
        )
        .unwrap();
        assert_eq!(resolved.info.id.as_deref(), Some("custom"));
        assert_eq!(
            resolve_credentials(resolved, None).api_key.as_deref(),
            Some("custom-key")
        );
        assert!(
            crate::agent::config::find_model_by_route(
                &catalog,
                "gpt-5.5",
                "https://another.example/v1",
                ApiBackend::OpenAiCodex,
            )
            .is_none()
        );
        assert!(
            crate::agent::config::find_model_by_route(
                &catalog,
                "gpt-5.5",
                CODEX_BASE_URL,
                ApiBackend::ChatCompletions,
            )
            .is_none()
        );
        assert!(matches_auth_route(
            ModelProvider::OpenAiCodex,
            CODEX_BASE_URL,
            ApiBackend::OpenAiCodex
        ));
        assert!(!matches_auth_route(
            ModelProvider::OpenAiCodex,
            CODEX_BASE_URL,
            ApiBackend::OpenRouter
        ));
    }

    #[test]
    fn endpoint_overrides_cannot_reuse_builtin_or_xai_credentials() {
        for provider in ModelProvider::ALL {
            for override_kind in ["base_url", "api_base_url", "api_backend"] {
                let mut model = entry(provider, "fixture", "fixture", "Fixture", 200_000);
                match override_kind {
                    "api_base_url" => {
                        model.api_base_url = Some("https://untrusted.example/api".into())
                    }
                    "api_backend" => model.info.api_backend = ApiBackend::ChatCompletions,
                    _ => model.info.base_url = "https://untrusted.example/v1".into(),
                }
                attach_auth(&mut model, provider);
                let auth = model.auth_provider.as_ref().unwrap();
                assert!(auth.is_fail_closed());
                assert_eq!(auth.builtin_provider(), None);
                assert_eq!(
                    resolve_credentials(&model, Some("xai-session-fixture")).api_key,
                    None
                );
            }
        }

        let cfg = config(
            r#"
            [model_providers.openrouter]
            base_url = "https://untrusted.example/v1"

            [model."openrouter/fixture-provider/redirected"]
        "#,
        );
        let catalog = resolve_model_list(&cfg, None);
        let model = catalog
            .get("openrouter/fixture-provider/redirected")
            .unwrap();
        assert!(model.auth_provider.as_ref().unwrap().is_fail_closed());
        assert_eq!(
            resolve_credentials(model, Some("xai-session-fixture")).api_key,
            None
        );
    }

    // The home directory is fixed for the life of the test process, so these tests never
    // assume what is or is not signed in on the machine: a provider is switched on by its
    // config table or its environment key, and a default is chosen from a catalog built here.

    #[test]
    fn key_providers_join_the_catalog_on_their_own_routes() {
        let cfg = config(
            "[model_providers.deepseek]\n[model_providers.glm]\n[model_providers.glm-cn]\n[model_providers.meta]",
        );
        let mut catalog = IndexMap::new();
        extend_catalog_with_models(&cfg, &mut catalog, Vec::new);
        for (provider, base_url, backend) in [
            (
                ModelProvider::DeepSeek,
                DEEPSEEK_BASE_URL,
                ApiBackend::DeepSeek,
            ),
            (ModelProvider::Glm, GLM_BASE_URL, ApiBackend::Glm),
            (ModelProvider::GlmCn, GLM_CN_BASE_URL, ApiBackend::Glm),
            (ModelProvider::Meta, META_BASE_URL, ApiBackend::Meta),
        ] {
            let prefix = format!("{provider}/");
            let models: Vec<_> = catalog
                .iter()
                .filter(|(id, _)| id.starts_with(&prefix))
                .collect();
            assert!(!models.is_empty(), "{provider} offers no models");
            for (id, model) in models {
                assert_eq!(Some(model.info.model.as_str()), id.strip_prefix(&prefix));
                assert_eq!(model.info.base_url, base_url, "{id}");
                assert_eq!(model.info.api_backend, backend, "{id}");
                assert_eq!(
                    model.auth_provider.as_ref().unwrap().builtin_provider(),
                    Some(provider),
                    "{id}"
                );
                assert!(!model.info.hidden, "{id}");
            }
        }
        for id in [
            "glm/glm-5.3",
            "glm/glm-5.3-flash",
            "glm-cn/glm-5.3",
            "glm-cn/glm-5.3-flash",
            "meta/muse-wonder-1.0",
            "meta/muse-spark-1.3",
            "meta/muse-ember-1.0",
        ] {
            assert!(catalog.contains_key(id), "{id}");
        }
    }

    #[test]
    fn each_provider_offers_the_effort_levels_it_accepts() {
        let models = deepseek::builtin_models();
        let pro = deepseek_entry(models.iter().find(|m| m.id == "deepseek-v4-pro").unwrap());
        assert_eq!(pro.info.id.as_deref(), Some("deepseek/deepseek-v4-pro"));
        assert_eq!(pro.info.context_window.get(), 1_048_576);
        assert_eq!(
            pro.info.max_completion_tokens, None,
            "left to the service's own default"
        );
        // Thinking can be turned off, and DeepSeek's own default is preselected.
        let levels = |entry: &ModelEntry| -> Vec<ReasoningEffort> {
            entry
                .info
                .reasoning_efforts
                .iter()
                .map(|e| e.value)
                .collect()
        };
        assert_eq!(
            levels(&pro),
            [
                ReasoningEffort::None,
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(pro.info.reasoning_effort, Some(ReasoningEffort::High));
        assert_eq!(
            pro.info
                .reasoning_efforts
                .iter()
                .filter(|e| e.default)
                .count(),
            1
        );

        // A later model is described by the fetched list alone. A level this build cannot name is left out.
        let next: DeepSeekModel = serde_json::from_value(serde_json::json!({
            "id": "deepseek-v5", "name": "DeepSeek V5", "context_window": 2_000_000,
            "effort": {"supported_levels": ["low", "max", "future-level"], "default_level": "max"}
        }))
        .unwrap();
        let next = deepseek_entry(&next);
        assert_eq!(next.info.name.as_deref(), Some("DeepSeek V5"));
        assert_eq!(next.info.context_window.get(), 2_000_000);
        assert_eq!(
            levels(&next),
            [
                ReasoningEffort::None,
                ReasoningEffort::Low,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(next.info.reasoning_effort, Some(ReasoningEffort::Max));
        let plain: DeepSeekModel =
            serde_json::from_value(serde_json::json!({"id": "deepseek-lite"})).unwrap();
        assert!(!deepseek_entry(&plain).info.supports_reasoning_effort);

        // The plan's models cannot stop reasoning, and reason hardest unless told otherwise.
        let glm = glm_entry(ModelProvider::GlmCn, glm::model("glm-5.3").unwrap());
        assert_eq!(glm.info.id.as_deref(), Some("glm-cn/glm-5.3"));
        assert_eq!(glm.info.max_completion_tokens, Some(131_072));
        assert_eq!(
            levels(&glm),
            [
                ReasoningEffort::Low,
                ReasoningEffort::High,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(glm.info.reasoning_effort, Some(ReasoningEffort::Max));

        // Meta's models cannot stop reasoning either; `none` is a 400. The fetched level list is offered.
        let wonder = meta_entry(
            meta::builtin_models()
                .iter()
                .find(|m| m.id == "muse-wonder-1.0")
                .unwrap(),
        );
        assert_eq!(wonder.info.id.as_deref(), Some("meta/muse-wonder-1.0"));
        assert_eq!(wonder.info.context_window.get(), 1_048_576);
        assert_eq!(wonder.info.max_completion_tokens, Some(131_072));
        assert_eq!(wonder.info.model_family.as_deref(), Some("meta"));
        assert_eq!(
            levels(&wonder),
            [
                ReasoningEffort::Minimal,
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
                ReasoningEffort::Xhigh,
                ReasoningEffort::Max
            ]
        );
        assert_eq!(wonder.info.reasoning_effort, Some(ReasoningEffort::Max));
        // Muse Spark 1.3 reasons at `high` unless told otherwise.
        let spark = meta_entry(
            meta::builtin_models()
                .iter()
                .find(|m| m.id == "muse-spark-1.3")
                .unwrap(),
        );
        assert_eq!(spark.info.reasoning_effort, Some(ReasoningEffort::High));
    }

    #[test]
    #[serial]
    fn an_environment_key_signs_a_provider_in_and_is_the_credential_sent() {
        let _env = isolate_default_env();
        let _deepseek = EnvGuard::set("DEEPSEEK_API_KEY", "sk-deepseek-fixture");
        let _glm = EnvGuard::set("ZAI_API_KEY", "zai-fixture.key");
        let _cn = EnvGuard::set("ZHIPU_API_KEY", "bigmodel-fixture.key");
        assert!(!needs_provider_setup(&config("")));
        let catalog = resolve_model_list(&config(""), None);
        // Each site's models get that site's key, never the other's and never the xAI session.
        for (id, key) in [
            ("glm/glm-5.3", "zai-fixture.key"),
            ("glm-cn/glm-5.3", "bigmodel-fixture.key"),
        ] {
            assert_eq!(
                resolve_credentials(catalog.get(id).unwrap(), Some("xai-session-fixture"))
                    .api_key
                    .as_deref(),
                Some(key),
                "{id}"
            );
        }
        let (id, deepseek) = catalog
            .iter()
            .find(|(id, _)| id.starts_with("deepseek/"))
            .unwrap();
        assert_eq!(
            resolve_credentials(deepseek, Some("xai-session-fixture"))
                .api_key
                .as_deref(),
            Some("sk-deepseek-fixture"),
            "{id}"
        );
    }

    #[test]
    fn a_providers_key_goes_to_its_own_endpoint_and_nowhere_else() {
        for provider in ModelProvider::ALL {
            let (base_url, backend) = route(provider);
            assert!(matches_auth_route(provider, base_url, backend.clone()));
            assert!(matches_auth_route(
                provider,
                &format!("{base_url}/"),
                backend
            ));
        }
        // The two GLM sites speak the same wire format for different accounts: neither key goes
        // to the other host, nor to the general API endpoint that does not draw on the plan.
        for (provider, url) in [
            (ModelProvider::GlmCn, GLM_BASE_URL),
            (ModelProvider::Glm, GLM_CN_BASE_URL),
            (ModelProvider::Glm, "https://api.z.ai/api/paas/v4"),
            (
                ModelProvider::Glm,
                "https://api.z.ai.example/api/coding/paas/v4",
            ),
            (ModelProvider::DeepSeek, GLM_BASE_URL),
        ] {
            assert!(
                !matches_auth_route(provider, url, ApiBackend::Glm),
                "{provider} at {url}"
            );
        }
        assert!(!matches_auth_route(
            ModelProvider::DeepSeek,
            DEEPSEEK_BASE_URL,
            ApiBackend::ChatCompletions
        ));
    }

    #[test]
    #[serial]
    fn a_new_sign_in_becomes_the_default_only_when_nothing_older_is_signed_in() {
        let _env = isolate_default_env();
        let cfg = config("");
        let signed_in = |mut entry: ModelEntry| {
            entry.api_key = Some("fixture".into());
            entry
        };
        let native = xai_grok_models::default_model();
        let mut catalog = IndexMap::new();
        catalog.insert(native.into(), ModelEntry::fallback(native, &cfg.endpoints));
        let default =
            |catalog: &IndexMap<String, ModelEntry>| resolve_default_model(&cfg, catalog, false).0;

        // The lighter model sorts first in a fetched list; the main one is still the default.
        let mut models = deepseek::builtin_models();
        models.sort_by(|a, b| a.id.cmp(&b.id));
        for model in &models {
            catalog.insert(model.catalog_id(), signed_in(deepseek_entry(model)));
        }
        assert_eq!(default(&catalog), "deepseek/deepseek-v4-pro");

        // The subscription's main model comes before a pay-per-token key.
        for model in glm::MODELS.iter().rev() {
            let entry = signed_in(glm_entry(ModelProvider::GlmCn, model));
            catalog.insert(format!("glm-cn/{}", model.id), entry);
        }
        assert_eq!(default(&catalog), "glm-cn/glm-5.3");

        // Someone already on OpenRouter keeps the default they had.
        let router = entry(
            ModelProvider::OpenRouter,
            "openrouter/openrouter/auto",
            "openrouter/auto",
            "OpenRouter Auto",
            200_000,
        );
        catalog.insert("openrouter/openrouter/auto".into(), signed_in(router));
        assert_eq!(default(&catalog), "openrouter/openrouter/auto");
    }

    #[test]
    fn openrouter_unknown_capabilities_are_distinct_from_explicit_exclusions() {
        let capabilities = |row| catalog_capabilities(serde_json::from_value(row).unwrap());
        let sparse = capabilities(serde_json::json!({"id":"future/unknown"}));
        assert_eq!(sparse.supports_tools, None);
        assert_eq!(sparse.supports_reasoning, None);
        assert_eq!(sparse.image_input, None);
        let text = capabilities(serde_json::json!({
            "id":"future/text", "supported_parameters":[],
            "architecture":{"input_modalities":["text"]}
        }));
        assert_eq!(text.supports_tools, Some(false));
        assert_eq!(text.supports_reasoning, Some(false));
        assert_eq!(text.image_input, Some(false));
        let chat = capabilities(serde_json::json!({
            "id":"future/chat", "supported_parameters":["tools","reasoning"],
            "architecture":{"input_modalities":["text","image"]},
            "reasoning":{"supported_efforts":["high","low","unknown"]},
            "top_provider":{"max_completion_tokens":1024}
        }));
        assert_eq!(chat.supports_tools, Some(true));
        assert_eq!(chat.supports_reasoning, Some(true));
        assert_eq!(chat.image_input, Some(true));
        assert_eq!(chat.lightest_reasoning_effort, Some(ReasoningEffort::Low));
        assert_eq!(chat.max_output_tokens, Some(1024));
    }

    #[test]
    fn capabilities_come_from_each_providers_own_list() {
        assert_eq!(image_support(&ApiBackend::Glm, "glm-5.3"), Some(false));
        assert_eq!(image_support(&ApiBackend::Glm, "glm-5.3-flash"), Some(true));
        // A model no list describes is sent images as they are.
        assert_eq!(image_support(&ApiBackend::Glm, "glm-6"), None);
        assert_eq!(image_support(&ApiBackend::DeepSeek, "not-a-model"), None);
        // Every current Muse model reads images.
        assert_eq!(
            image_support(&ApiBackend::Meta, "muse-spark-1.3"),
            Some(true)
        );
        for backend in [
            ApiBackend::ChatCompletions,
            ApiBackend::Responses,
            ApiBackend::Messages,
            ApiBackend::OpenAiCodex,
        ] {
            assert_eq!(image_support(&backend, "glm-5.3"), None);
            assert_eq!(
                openrouter_capabilities(&backend, "glm-5.3").supports_tools,
                None
            );
        }
        // Tools are never withheld from DeepSeek or GLM models: all of theirs take them.
        assert_eq!(
            openrouter_capabilities(&ApiBackend::DeepSeek, "deepseek-v4-pro").supports_tools,
            None
        );
        assert_eq!(
            openrouter_capabilities(&ApiBackend::Glm, "glm-5.3").supports_tools,
            None
        );
    }

    #[test]
    fn anthropic_models_take_an_api_key_on_the_messages_route() {
        let mut cfg = config("[model_providers.anthropic]");
        // A slug the list has not caught up with still gets the key in the right header.
        cfg.models.default = Some("anthropic/claude-not-listed-yet".into());
        let mut catalog = IndexMap::new();
        extend_catalog_with_models(&cfg, &mut catalog, Vec::new);
        let models: Vec<_> = catalog
            .iter()
            .filter(|(id, _)| id.starts_with("anthropic/"))
            .collect();
        assert!(catalog.contains_key("anthropic/claude-not-listed-yet"));
        assert!(
            models.len() > 1,
            "the list's models and the configured slug"
        );
        for (id, model) in models {
            assert_eq!(
                Some(model.info.model.as_str()),
                id.strip_prefix("anthropic/")
            );
            assert_eq!(model.info.base_url, ANTHROPIC_BASE_URL, "{id}");
            assert_eq!(model.info.api_backend, ApiBackend::Messages, "{id}");
            assert_eq!(
                model.info.auth_scheme,
                xai_grok_sampler::AuthScheme::XApiKey,
                "{id}: an API key is not a bearer token"
            );
            assert_eq!(
                model.info.model_family.as_deref(),
                Some("anthropic"),
                "{id}"
            );
            assert_eq!(
                model.auth_provider.as_ref().unwrap().builtin_provider(),
                Some(ModelProvider::Anthropic),
                "{id}"
            );
        }
    }

    #[test]
    fn anthropic_models_offer_effort_only_with_adaptive_thinking() {
        let levels = |entry: &ModelEntry| -> Vec<ReasoningEffort> {
            entry
                .info
                .reasoning_efforts
                .iter()
                .map(|e| e.value)
                .collect()
        };
        let models = anthropic::builtin_models();
        let model = |id: &str| models.iter().find(|m| m.id == id).unwrap();
        let opus = anthropic_entry(model("claude-opus-5-5"));
        assert_eq!(opus.info.id.as_deref(), Some("anthropic/claude-opus-5-5"));
        assert_eq!(opus.info.context_window.get(), 1_000_000);
        assert_eq!(opus.info.max_completion_tokens, Some(128_000));
        assert_eq!(
            levels(&opus),
            [
                ReasoningEffort::Low,
                ReasoningEffort::Medium,
                ReasoningEffort::High,
                ReasoningEffort::Xhigh,
                ReasoningEffort::Max
            ]
        );
        // The preselected level is the one the model runs at when a request names none.
        assert_eq!(opus.info.reasoning_effort, Some(ReasoningEffort::Medium));
        assert_eq!(
            anthropic_entry(model("claude-haiku-5-5"))
                .info
                .reasoning_effort,
            Some(ReasoningEffort::Medium)
        );
        for id in ["claude-sonnet-5-5", "claude-fable-5-1"] {
            assert_eq!(
                anthropic_entry(model(id)).info.reasoning_effort,
                Some(ReasoningEffort::High),
                "{id}"
            );
        }

        // An effort is sent together with adaptive thinking, which an earlier model refuses:
        // it is offered none, whatever levels it lists, and runs without thinking.
        let budget_only = AnthropicModel {
            id: "claude-opus-4-5-20251101".into(),
            name: "Claude Opus 4.5".into(),
            context_window: Some(200_000),
            max_output_tokens: Some(64_000),
            supports_images: Some(true),
            adaptive_thinking: false,
            efforts: vec!["low".into(), "medium".into(), "high".into()],
        };
        let entry = anthropic_entry(&budget_only);
        assert!(!entry.info.supports_reasoning_effort);
        assert_eq!(entry.info.reasoning_effort, None);
        assert_eq!(entry.info.max_completion_tokens, Some(64_000));
        // A level this build cannot name is left out rather than failing the model.
        let later = AnthropicModel {
            adaptive_thinking: true,
            efforts: vec!["low".into(), "future-level".into(), "max".into()],
            ..budget_only
        };
        assert_eq!(
            levels(&anthropic_entry(&later)),
            [ReasoningEffort::Low, ReasoningEffort::Max]
        );
    }

    #[test]
    fn requests_are_shaped_for_anthropic_only_at_its_own_endpoint() {
        assert!(anthropic_options(&ApiBackend::Messages, ANTHROPIC_BASE_URL).is_some());
        assert!(
            anthropic_options(&ApiBackend::Messages, "https://api.anthropic.com/v1/").is_some()
        );
        // A gateway or another vendor's Messages-compatible API gets the plain request.
        for base_url in [
            "https://gateway.example/v1",
            "https://api.anthropic.com.example/v1",
            "https://api.anthropic.com/v2",
        ] {
            assert!(
                anthropic_options(&ApiBackend::Messages, base_url).is_none(),
                "{base_url}"
            );
        }
        assert!(anthropic_options(&ApiBackend::ChatCompletions, ANTHROPIC_BASE_URL).is_none());

        // An hour unless told otherwise; a value that is neither lifetime changes nothing.
        assert_eq!(anthropic_cache_ttl(None), PromptCacheTtl::OneHour);
        assert_eq!(anthropic_cache_ttl(Some("")), PromptCacheTtl::OneHour);
        assert_eq!(
            anthropic_cache_ttl(Some(" 5M ")),
            PromptCacheTtl::FiveMinutes
        );
        assert_eq!(anthropic_cache_ttl(Some("1h")), PromptCacheTtl::OneHour);
        assert_eq!(anthropic_cache_ttl(Some("30m")), PromptCacheTtl::OneHour);

        // Cache diagnostics are asked for unless switched off by name.
        for on in [None, Some(""), Some("1"), Some("on"), Some("anything else")] {
            assert!(anthropic_cache_diagnostics(on), "{on:?}");
        }
        for off in ["0", "off", " OFF ", "false", "no"] {
            assert!(!anthropic_cache_diagnostics(Some(off)), "{off}");
        }
    }

    #[test]
    #[serial]
    fn anthropic_api_key_in_the_environment_signs_in_without_changing_an_older_default() {
        let _env = isolate_default_env();
        let _key = EnvGuard::set("ANTHROPIC_API_KEY", "sk-ant-api03-fixture");
        assert!(!needs_provider_setup(&config("")));
        let catalog = resolve_model_list(&config(""), None);
        let opus = catalog.get("anthropic/claude-opus-5-5").unwrap();
        let credentials = resolve_credentials(opus, Some("xai-session-fixture"));
        assert_eq!(credentials.api_key.as_deref(), Some("sk-ant-api03-fixture"));
        assert_eq!(
            credentials.auth_scheme,
            xai_grok_sampler::AuthScheme::XApiKey
        );

        // On its own it starts on the main model, wherever a fetched list puts it.
        let cfg = config("");
        let signed_in = |mut entry: ModelEntry| {
            entry.api_key = Some("fixture".into());
            entry
        };
        let native = xai_grok_models::default_model();
        let mut catalog = IndexMap::new();
        catalog.insert(native.into(), ModelEntry::fallback(native, &cfg.endpoints));
        for model in anthropic::builtin_models().iter().rev() {
            catalog.insert(model.catalog_id(), signed_in(anthropic_entry(model)));
        }
        let default =
            |catalog: &IndexMap<String, ModelEntry>| resolve_default_model(&cfg, catalog, false).0;
        assert_eq!(default(&catalog), "anthropic/claude-opus-5-5");
        // Someone already signed in elsewhere keeps the default they had.
        for model in &deepseek::builtin_models() {
            catalog.insert(model.catalog_id(), signed_in(deepseek_entry(model)));
        }
        assert_eq!(default(&catalog), "deepseek/deepseek-v4-pro");
    }
}
