//! Default model IDs loaded from `default_models.json` at runtime.
//! Edit that JSON file to change them.
//!
//! At runtime each model is resolved from the first of these that is set: CLI flag, ENV var, config.toml, remote settings, these defaults.

#![deny(clippy::indexing_slicing)]

use std::sync::LazyLock;

pub mod anthropic;
pub mod deepseek;
pub mod glm;
pub mod meta;
pub mod openrouter;
pub mod output_limits;
pub mod pricing;

/// The raw JSON, embedded at compile time.
/// It is `pub` because `xai_grok_shell::models` re-exports it and `agent::config` reads it.
pub const DEFAULT_MODELS_JSON: &str = include_str!("../default_models.json");

#[derive(serde::Deserialize)]
struct DefaultModels {
    default: String,
    /// Falls back to `default` if not specified in JSON.
    web_search: Option<String>,
    /// Falls back to `default` if not specified in JSON.
    image_description: Option<String>,
    /// Falls back to `default` if not specified in JSON.
    session_summary: Option<String>,
    models: Vec<DefaultModelEntry>,
}

#[derive(serde::Deserialize)]
struct DefaultModelEntry {
    model: String,
}

static DEFAULTS: LazyLock<DefaultModels> = LazyLock::new(|| {
    let defaults: DefaultModels = serde_json::from_str(DEFAULT_MODELS_JSON)
        .expect("default_models.json: invalid JSON or missing 'default' field");

    // Baked-in JSON: a mismatch here is a developer error
    let model_ids: Vec<&str> = defaults.models.iter().map(|m| m.model.as_str()).collect();
    assert!(
        model_ids.contains(&defaults.default.as_str()),
        "default_models.json: 'default' is '{}' but 'models' array only has {model_ids:?}",
        defaults.default,
    );

    defaults
});

/// Primary model for coding tasks and general fallback.
pub fn default_model() -> &'static str {
    &DEFAULTS.default
}

/// Model for web search tool synthesis. Falls back to default model.
pub fn default_web_search_model() -> &'static str {
    DEFAULTS.web_search.as_deref().unwrap_or(&DEFAULTS.default)
}

/// Model for image describe. Falls back to default model.
pub fn default_image_description_model() -> &'static str {
    DEFAULTS
        .image_description
        .as_deref()
        .unwrap_or(&DEFAULTS.default)
}

/// Model for session title generation. Falls back to default model.
pub fn default_session_summary_model() -> &'static str {
    DEFAULTS
        .session_summary
        .as_deref()
        .unwrap_or(&DEFAULTS.default)
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::time::SystemTime;

    use serde_json::Value;

    use super::*;
    use crate::pricing::{PriceList, listed_price};

    fn defaults_json() -> Value {
        serde_json::from_str(DEFAULT_MODELS_JSON).unwrap()
    }

    fn models() -> Vec<Value> {
        defaults_json()
            .get("models")
            .and_then(Value::as_array)
            .cloned()
            .unwrap()
    }

    fn text<'a>(value: &'a Value, key: &str) -> Option<&'a str> {
        value.get(key).and_then(Value::as_str)
    }

    /// The accessors return what the JSON names, and every role names a listed model.
    #[test]
    fn every_role_names_a_listed_model() {
        let json = defaults_json();
        let ids: HashSet<String> = models()
            .iter()
            .filter_map(|m| text(m, "model").map(str::to_owned))
            .collect();
        for (role, value) in [
            ("default", default_model()),
            ("web_search", default_web_search_model()),
            ("image_description", default_image_description_model()),
            ("session_summary", default_session_summary_model()),
        ] {
            assert!(ids.contains(value), "{role} = {value} is not listed");
            if let Some(named) = text(&json, role) {
                assert_eq!(named, value, "{role}");
            }
        }
    }

    /// A role the JSON leaves out deserializes as absent, which the accessors read as the
    /// default model.
    #[test]
    fn roles_are_optional_in_the_json() {
        let parsed: DefaultModels =
            serde_json::from_str(r#"{"default": "m", "models": [{"model": "m"}]}"#).unwrap();
        assert_eq!(parsed.default, "m");
        assert!(parsed.web_search.is_none());
        assert!(parsed.image_description.is_none());
        assert!(parsed.session_summary.is_none());
        assert!(serde_json::from_str::<DefaultModels>(r#"{"models": []}"#).is_err());
    }

    /// Each entry is usable as written: unique ids, a positive context window, a compaction
    /// threshold that is a percentage, and an effort list whose single default is the
    /// model's `reasoning_effort`.
    #[test]
    fn every_entry_is_well_formed() {
        let mut seen = HashSet::new();
        for model in models() {
            let id = text(&model, "model").unwrap();
            assert!(seen.insert(id.to_owned()), "{id} listed twice");
            assert_eq!(text(&model, "id"), Some(id), "{id}: id and model differ");
            assert!(!text(&model, "name").unwrap_or_default().is_empty(), "{id}");
            let window = model.get("context_window").and_then(Value::as_u64).unwrap();
            assert!(window > 0, "{id}");
            if let Some(percent) = model
                .get("auto_compact_threshold_percent")
                .and_then(Value::as_u64)
            {
                assert!((1..=100).contains(&percent), "{id}: {percent}");
            }
            let efforts = model
                .get("reasoning_efforts")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            if model.get("supports_reasoning_effort") == Some(&Value::Bool(true)) {
                assert!(!efforts.is_empty(), "{id}");
            }
            let values: Vec<&str> = efforts.iter().filter_map(|e| text(e, "value")).collect();
            assert_eq!(
                values.len(),
                efforts.len(),
                "{id}: an effort without a value"
            );
            assert_eq!(
                values.iter().collect::<HashSet<_>>().len(),
                values.len(),
                "{id}: repeated effort"
            );
            let defaults: Vec<&str> = efforts
                .iter()
                .filter(|e| e.get("default") == Some(&Value::Bool(true)))
                .filter_map(|e| text(e, "value"))
                .collect();
            if !efforts.is_empty() {
                assert_eq!(defaults.len(), 1, "{id}: one default effort");
                assert_eq!(
                    text(&model, "reasoning_effort"),
                    defaults.first().copied(),
                    "{id}"
                );
            }
        }
        assert!(!seen.is_empty());
    }

    /// Every default model has a standard price on xAI's list, so a session's cost can be
    /// estimated when the API reports none, and its long-context tier starts inside the window.
    #[test]
    fn every_default_model_is_priced() {
        for model in models() {
            let id = text(&model, "model").unwrap();
            let price = listed_price(Some(PriceList::Xai), id, SystemTime::now())
                .unwrap_or_else(|| panic!("{id} has no xAI price"));
            let window = model.get("context_window").and_then(Value::as_u64).unwrap();
            if let Some(long) = price.long_context {
                assert!(long.from < window, "{id}");
            }
        }
    }
}
