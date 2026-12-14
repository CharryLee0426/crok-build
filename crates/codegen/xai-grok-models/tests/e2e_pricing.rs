//! End-to-end: what a session does to estimate a call's cost and size its request, from the
//! endpoint it talks to and the model it picked, through the price lists, the cached
//! OpenRouter catalog and the learned output limits, all offline.

use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde_json::json;
use xai_grok_models::anthropic::{self, ANTHROPIC_BASE_URL};
use xai_grok_models::deepseek::{self, DEEPSEEK_BASE_URL};
use xai_grok_models::glm::{self, GLM_BASE_URL, GLM_CN_BASE_URL};
use xai_grok_models::meta::{self, META_BASE_URL};
use xai_grok_models::openrouter::{self, OPENROUTER_BASE_URL};
use xai_grok_models::pricing::{
    CallTokens, PriceList, USD_TICKS_PER_USD, listed_price, openrouter_price,
};
use xai_grok_models::{default_model, output_limits};

const XAI_BASE_URL: &str = "https://api.x.ai/v1";

fn call(input: u64, cache_read: u64, cache_write: u64, output: u64) -> CallTokens {
    CallTokens {
        input,
        cache_read,
        cache_write,
        output,
    }
}

/// Every provider's endpoint selects its own list, and every model the provider module offers
/// before a fetch is priced there by its wire id; a proxy endpoint this build does not know
/// finds the same price from the picker id.
#[test]
fn each_provider_prices_the_models_it_offers() {
    let at = SystemTime::now();
    let mut offered: Vec<(&str, PriceList, String, String)> = Vec::new();
    for m in anthropic::builtin_models() {
        offered.push((
            ANTHROPIC_BASE_URL,
            PriceList::Anthropic,
            m.catalog_id(),
            m.id,
        ));
    }
    for m in deepseek::builtin_models() {
        offered.push((DEEPSEEK_BASE_URL, PriceList::DeepSeek, m.catalog_id(), m.id));
    }
    for m in meta::builtin_models() {
        offered.push((META_BASE_URL, PriceList::Meta, m.catalog_id(), m.id));
    }
    // The GLM plan's models have no picker namespace of their own.
    for m in &glm::MODELS {
        for base in [GLM_BASE_URL, GLM_CN_BASE_URL] {
            offered.push((base, PriceList::Glm, m.id.to_owned(), m.id.to_owned()));
        }
    }
    offered.push((
        XAI_BASE_URL,
        PriceList::Xai,
        default_model().to_owned(),
        default_model().to_owned(),
    ));
    let sample = call(10_000, 50_000, 2_000, 1_500);
    for (base, list, picker_id, wire_id) in offered {
        assert_eq!(PriceList::for_base_url(base), Some(list), "{base}");
        let price = listed_price(Some(list), &wire_id, at)
            .unwrap_or_else(|| panic!("{wire_id} has no price on {list:?}"));
        let ticks = price.cost_usd_ticks(&sample, false);
        assert!(ticks > 0, "{wire_id}");
        let unknown_endpoint = PriceList::for_base_url("http://127.0.0.1:8080/v1");
        assert_eq!(unknown_endpoint, None);
        assert_eq!(
            listed_price(unknown_endpoint, &picker_id, at),
            Some(price),
            "{picker_id}"
        );
    }
    // OpenRouter's endpoint has no list of its own: its catalog prices its models.
    assert_eq!(
        PriceList::for_base_url(OPENROUTER_BASE_URL),
        Some(PriceList::OpenRouter)
    );
    assert_eq!(
        listed_price(Some(PriceList::OpenRouter), "anthropic/claude-opus-5-5", at),
        None
    );
}

/// A session on the default model: each call is priced on its own, and the session total
/// matches pricing the summed tokens at the rates of the average prompt, within rounding.
/// A call whose prompt crosses into the long tier costs more per token than the rest.
#[test]
fn a_session_on_the_default_model() {
    let at = SystemTime::now();
    let list = PriceList::for_base_url(XAI_BASE_URL);
    let price = listed_price(list, default_model(), at).unwrap();
    let calls = [
        call(12_000, 0, 0, 800),
        call(1_500, 11_000, 0, 1_200),
        call(2_500, 12_000, 0, 3_000),
    ];
    let per_call: i64 = calls
        .iter()
        .map(|tokens| price.cost_usd_ticks(tokens, false))
        .sum();
    let summed = calls
        .iter()
        .fold(CallTokens::default(), |acc, c| CallTokens {
            input: acc.input + c.input,
            cache_read: acc.cache_read + c.cache_read,
            cache_write: acc.cache_write + c.cache_write,
            output: acc.output + c.output,
        });
    let together = price.cost_usd_ticks_over_calls(&summed, calls.len() as u64, false);
    assert!(
        (per_call - together).abs() <= calls.len() as i64,
        "{per_call} vs {together}"
    );
    assert!((price.cost_usd(&summed, false) * USD_TICKS_PER_USD - together as f64).abs() <= 1.0);

    let long = price
        .long_context
        .expect("the default model has a long-context tier");
    let short_call = call(long.from - 1, 0, 0, 0);
    let long_call = call(long.from, 0, 0, 0);
    let per_token = |c: &CallTokens| price.cost_usd(c, false) / c.input as f64;
    assert!(per_token(&long_call) > per_token(&short_call));
}

/// DeepSeek through its endpoint costs half off-peak: the same session at 02:00 UTC on a
/// Monday and at the weekend.
#[test]
fn a_deepseek_session_costs_less_off_peak() {
    // Monday 2025-10-13 02:00 UTC, and the Saturday after it.
    let monday = UNIX_EPOCH + Duration::from_secs(20_374 * 86_400 + 2 * 3_600);
    let saturday = monday + Duration::from_secs(5 * 86_400);
    let list = PriceList::for_base_url(DEEPSEEK_BASE_URL);
    let tokens = call(400_000, 600_000, 0, 50_000);
    for model in deepseek::builtin_models() {
        let peak = listed_price(list, &model.id, monday).unwrap();
        let off = listed_price(list, &model.id, saturday).unwrap();
        let (peak, off) = (
            peak.cost_usd_ticks(&tokens, false),
            off.cost_usd_ticks(&tokens, false),
        );
        assert!((peak - 2 * off).abs() <= 1, "{}: {peak} vs {off}", model.id);
    }
}

/// An OpenRouter model picked from the cached catalog: its request asks for the listed output
/// ceiling held to the default, then for no more than a refusal taught; the lesson is kept in
/// the limits file for the next run; and the call is priced from the cached catalog.
#[test]
fn an_openrouter_model_from_catalog_to_cost() {
    let dir = tempfile::tempdir().unwrap();
    let catalog = dir.path().join("cache").join("openrouter-models.json");
    std::fs::create_dir_all(catalog.parent().unwrap()).unwrap();
    std::fs::write(
        &catalog,
        json!({"version": 1, "fetched_at": 1, "models": [
            {"id": "minimax/minimax-m4", "name": "MiniMax M4", "context_length": 1048576,
             "supported_parameters": ["tools", "reasoning"],
             "top_provider": {"max_completion_tokens": 524288},
             "pricing": {"prompt": "0.0000003", "completion": "0.0000012",
                         "input_cache_read": "0.00000003"}},
            {"id": "small/model", "top_provider": {"max_completion_tokens": 4096},
             "pricing": {"prompt": "0.0000001", "completion": "0.0000002"}}
        ]})
        .to_string(),
    )
    .unwrap();

    let models = openrouter::read_cached_models(&catalog).unwrap();
    let m4 = models
        .iter()
        .find(|m| m.id == "minimax/minimax-m4")
        .unwrap();
    assert!(m4.supports_tools() && m4.supports_reasoning());
    let picker_id = m4.catalog_id();
    assert_eq!(picker_id, "openrouter/minimax/minimax-m4");
    assert_eq!(
        m4.default_output_limit(),
        Some(openrouter::DEFAULT_OUTPUT_CEILING)
    );
    let small = models.iter().find(|m| m.id == "small/model").unwrap();
    assert_eq!(small.default_output_limit(), Some(4_096));

    // The first request is refused for asking more than 262,144; the limit is learned.
    let limits = dir.path().join("state").join("output-limits.json");
    output_limits::open(&limits);
    let ask = |default: Option<u64>| match (default, output_limits::learned(&picker_id)) {
        (Some(default), Some(learned)) => Some(default.min(learned)),
        (default, learned) => default.or(learned),
    };
    assert_eq!(ask(m4.default_output_limit()), Some(131_072));
    assert!(output_limits::learn(&picker_id, 100_000));
    assert!(!output_limits::learn(&picker_id, 120_000));
    assert_eq!(ask(m4.default_output_limit()), Some(100_000));
    // A later `open` does not move the file.
    output_limits::open(&dir.path().join("elsewhere.json"));
    assert!(output_limits::learn("openrouter/small/model", 2_048));
    assert!(!dir.path().join("elsewhere.json").exists());
    let saved: serde_json::Value =
        serde_json::from_str(&std::fs::read_to_string(&limits).unwrap()).unwrap();
    assert_eq!(
        saved["limits"][picker_id.as_str()]["max_output_tokens"],
        100_000
    );
    assert_eq!(
        saved["limits"]["openrouter/small/model"]["max_output_tokens"],
        2_048
    );

    // Priced from the catalog: 100K in, 400K read, 20K out.
    let pricing = openrouter::cached_pricing(&catalog, &m4.id).unwrap();
    let price = openrouter_price(&pricing).unwrap();
    let cost = price.cost_usd(&call(100_000, 400_000, 0, 20_000), false);
    assert!((cost - (0.03 + 0.012 + 0.024)).abs() < 1e-9, "{cost}");
    assert_eq!(
        listed_price(
            PriceList::for_base_url(OPENROUTER_BASE_URL),
            &picker_id,
            SystemTime::now()
        ),
        None
    );
}
