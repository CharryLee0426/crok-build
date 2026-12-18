//! Per-prompt and per-session billing ledgers (not serialized).
//!
//! `total_tokens()` is input + output: Responses wire `total` is live context
//! length. Compaction and other side calls never call `record_main_loop_call`.
//!
//! # Completeness ownership
//!
//! Wire incomplete is the OR of these stores (each has a distinct role):
//!
//! - **`UsageLedger.incomplete`** — durable on the bill snapshot. Set by nested
//!   subagent incomplete fold, drain timeout, true apply-miss, and
//!   `mark_usage_incomplete`. Monotonic for a ledger instance.
//! - **Sticky (`subagent_usage_not_applied` on the coordinator)** — pin-scoped
//!   **report** signal (session-only attribution or apply-miss report). Not a
//!   second token sink; does not stain ledgers by itself.
//! - **Foreground live IDs** — fold may still land; freeze drains ≤120s or fails
//!   closed. Cancel skips multi-second drain (actor-loop safety).
//! - **Background live** — never waits; prompt report incomplete immediately;
//!   spend still folds into the session ledger at completion (no session-ledger
//!   incomplete).
//!
//! Freeze and cancel share one outcome policy: ledger marks only on fail-closed;
//! sticky and background_live are report-level only.
//!
//! Projection (`PromptUsage`) never invents tokens; it only ORs completeness
//! and scrubs costs when partial or incomplete.

use indexmap::IndexMap;
use xai_grok_sampling_types::TokenUsage;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UsageTotals {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cached_read_tokens: u64,
    pub cache_creation_tokens: u64,
    pub reasoning_tokens: u64,
    pub model_calls: u64,
    pub api_duration_ms: u64,
    /// USD ticks (1e10 per USD). Absent when no call reported cost.
    pub cost_usd_ticks: Option<i64>,
    pub cost_missing_calls: u64,
    /// Calls whose cost was worked out from the model's standard API price, the provider having reported none.
    pub cost_estimated_calls: u64,
    /// Time spent generating output after the first token, over the calls that timed it.
    pub decode_duration_ms: u64,
    /// The output tokens of those calls, so `decode_output_tokens / decode_duration_ms` is an average speed.
    pub decode_output_tokens: u64,
}

/// What one model call cost and how long it took, beside its token counts.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct CallMetrics {
    pub api_duration_ms: Option<u64>,
    /// Time from the first output token to the last.
    pub decode_duration_ms: Option<u64>,
    /// What the provider reported, in USD ticks.
    pub cost_usd_ticks: Option<i64>,
    /// The call at the model's standard API price, used when the provider reported no cost.
    pub estimated_cost_usd_ticks: Option<i64>,
}

impl UsageTotals {
    fn from_call(usage: &TokenUsage, metrics: &CallMetrics) -> Self {
        let reported = xai_grok_sampling_types::reported_cost_ticks(metrics.cost_usd_ticks);
        let estimated = reported
            .is_none()
            .then(|| xai_grok_sampling_types::reported_cost_ticks(metrics.estimated_cost_usd_ticks))
            .flatten();
        let cost_usd_ticks = reported.or(estimated);
        let output_tokens = u64::from(usage.completion_tokens);
        let decode_duration_ms = metrics
            .decode_duration_ms
            .filter(|ms| *ms > 0 && output_tokens > 0)
            .unwrap_or(0);
        Self {
            input_tokens: u64::from(usage.prompt_tokens),
            output_tokens,
            cached_read_tokens: u64::from(usage.cached_prompt_tokens),
            cache_creation_tokens: u64::from(usage.cache_creation_prompt_tokens),
            reasoning_tokens: u64::from(usage.reasoning_tokens),
            model_calls: 1,
            api_duration_ms: metrics.api_duration_ms.unwrap_or(0),
            cost_usd_ticks,
            cost_missing_calls: u64::from(cost_usd_ticks.is_none()),
            cost_estimated_calls: u64::from(estimated.is_some()),
            decode_duration_ms,
            decode_output_tokens: if decode_duration_ms > 0 {
                output_tokens
            } else {
                0
            },
        }
    }

    /// Whether any of the cost was worked out from standard API prices rather than reported.
    pub fn cost_is_estimated(&self) -> bool {
        self.cost_usd_ticks.is_some() && self.cost_estimated_calls > 0
    }

    /// Output tokens per second while generating, over the calls that timed it.
    pub fn output_tokens_per_second(&self) -> Option<f64> {
        output_tokens_per_second(self.decode_output_tokens, self.decode_duration_ms)
    }

    pub fn total_tokens(&self) -> u64 {
        self.input_tokens.saturating_add(self.output_tokens)
    }

    pub fn cost_is_partial(&self) -> bool {
        self.cost_usd_ticks.is_some() && self.cost_missing_calls > 0
    }

    fn fold_totals(&mut self, other: &UsageTotals) {
        let Self {
            input_tokens,
            output_tokens,
            cached_read_tokens,
            cache_creation_tokens,
            reasoning_tokens,
            model_calls,
            api_duration_ms,
            cost_usd_ticks,
            cost_missing_calls,
            cost_estimated_calls,
            decode_duration_ms,
            decode_output_tokens,
        } = other;
        self.input_tokens = self.input_tokens.saturating_add(*input_tokens);
        self.output_tokens = self.output_tokens.saturating_add(*output_tokens);
        self.cached_read_tokens = self.cached_read_tokens.saturating_add(*cached_read_tokens);
        self.cache_creation_tokens = self
            .cache_creation_tokens
            .saturating_add(*cache_creation_tokens);
        self.reasoning_tokens = self.reasoning_tokens.saturating_add(*reasoning_tokens);
        self.model_calls = self.model_calls.saturating_add(*model_calls);
        self.api_duration_ms = self.api_duration_ms.saturating_add(*api_duration_ms);
        self.cost_missing_calls = self.cost_missing_calls.saturating_add(*cost_missing_calls);
        self.cost_estimated_calls = self
            .cost_estimated_calls
            .saturating_add(*cost_estimated_calls);
        self.cost_usd_ticks = merge_cost_ticks(self.cost_usd_ticks, *cost_usd_ticks);
        self.decode_duration_ms = self.decode_duration_ms.saturating_add(*decode_duration_ms);
        self.decode_output_tokens = self
            .decode_output_tokens
            .saturating_add(*decode_output_tokens);
    }
}

/// Tokens per second, rounded to a tenth; `None` until something was timed.
pub fn output_tokens_per_second(output_tokens: u64, duration_ms: u64) -> Option<f64> {
    (output_tokens > 0 && duration_ms > 0)
        .then(|| (output_tokens as f64 * 10_000.0 / duration_ms as f64).round() / 10.0)
}

fn merge_cost_ticks(a: Option<i64>, b: Option<i64>) -> Option<i64> {
    match (a, b) {
        (None, None) => None,
        (a, b) => Some(a.unwrap_or(0).saturating_add(b.unwrap_or(0))),
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct UsageLedger {
    pub totals: UsageTotals,
    pub by_model: IndexMap<String, UsageTotals>,
    /// Main-agent loop rounds for `num_turns` (subagents excluded).
    pub main_loop_model_calls: u64,
    /// Bill may under-count (drain timeout, nested subagent incomplete, apply failure).
    pub incomplete: bool,
}

impl UsageLedger {
    /// Fold one main-agent-loop model call. This is the only writer of
    /// `main_loop_model_calls` (the wire `numTurns`); side calls such as
    /// compaction must not use it.
    pub fn record_main_loop_call(
        &mut self,
        model_id: &str,
        usage: &TokenUsage,
        api_duration_ms: Option<u64>,
        cost_usd_ticks: Option<i64>,
    ) {
        self.record_main_loop_call_with(
            model_id,
            usage,
            &CallMetrics {
                api_duration_ms,
                cost_usd_ticks,
                ..CallMetrics::default()
            },
        );
    }

    /// [`Self::record_main_loop_call`] with the call's timing and an estimated cost.
    pub fn record_main_loop_call_with(
        &mut self,
        model_id: &str,
        usage: &TokenUsage,
        metrics: &CallMetrics,
    ) {
        let call = UsageTotals::from_call(usage, metrics);
        self.main_loop_model_calls = self.main_loop_model_calls.saturating_add(1);
        self.fold_entry(model_id, &call);
    }

    /// Fold subagent usage without incrementing `main_loop_model_calls`.
    pub fn record_subagent(&mut self, by_model: &[(String, UsageTotals)], incomplete: bool) {
        for (model_id, totals) in by_model {
            self.fold_entry(model_id, totals);
        }
        if incomplete {
            self.incomplete = true;
        }
    }

    pub fn mark_incomplete(&mut self) {
        self.incomplete = true;
    }

    /// Folds totals recorded elsewhere (an earlier agent process's turns) under `model_id`,
    /// without counting a main-loop call.
    pub fn fold(&mut self, model_id: &str, totals: &UsageTotals) {
        self.fold_entry(model_id, totals);
    }

    /// This ledger with what `earlier` recorded for the same session in front of it: the
    /// session's bill since it began, when this ledger only covers the current process.
    pub fn since_start(&self, earlier: &UsageLedger) -> UsageLedger {
        let mut merged = earlier.clone();
        for (model_id, totals) in &self.by_model {
            merged.fold_entry(model_id, totals);
        }
        merged.main_loop_model_calls = merged
            .main_loop_model_calls
            .saturating_add(self.main_loop_model_calls);
        merged.incomplete |= self.incomplete;
        merged
    }

    /// This ledger with `live` on top: what subagents that are still running have spent so far.
    /// Their spend only reaches a ledger when they finish, so a read without it under-counts for
    /// as long as they work. It is a view for display: nothing here is recorded.
    pub fn with_live_subagents<'a>(
        &self,
        live: impl IntoIterator<Item = &'a [(String, UsageTotals)]>,
    ) -> UsageLedger {
        let mut merged = self.clone();
        for by_model in live {
            for (model_id, totals) in by_model {
                merged.fold_entry(model_id, totals);
            }
        }
        merged
    }

    fn fold_entry(&mut self, model_id: &str, totals: &UsageTotals) {
        self.totals.fold_totals(totals);
        self.by_model
            .entry(model_id.to_owned())
            .or_default()
            .fold_totals(totals);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tu(prompt: u32, completion: u32) -> TokenUsage {
        TokenUsage {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: 999_999,
            reasoning_tokens: 0,
            cached_prompt_tokens: 0,
            cache_creation_prompt_tokens: 0,
        }
    }

    #[test]
    fn running_subagents_count_on_top_of_the_ledger_without_being_recorded() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("m", &tu(100, 10), Some(50), Some(300));
        let child = vec![(
            "m".to_owned(),
            UsageTotals {
                input_tokens: 40,
                output_tokens: 4,
                model_calls: 2,
                api_duration_ms: 25,
                cost_usd_ticks: Some(70),
                ..Default::default()
            },
        )];
        let other_child = vec![(
            "other".to_owned(),
            UsageTotals {
                input_tokens: 7,
                model_calls: 1,
                cost_usd_ticks: Some(5),
                ..Default::default()
            },
        )];

        let shown = ledger.with_live_subagents([child.as_slice(), other_child.as_slice()]);
        assert_eq!(shown.totals.input_tokens, 147);
        assert_eq!(shown.totals.output_tokens, 14);
        assert_eq!(shown.totals.model_calls, 4);
        assert_eq!(shown.totals.api_duration_ms, 75);
        assert_eq!(shown.totals.cost_usd_ticks, Some(375));
        assert_eq!(shown.by_model["m"].input_tokens, 140);
        assert_eq!(shown.by_model["other"].cost_usd_ticks, Some(5));
        // A subagent's calls are not main-loop rounds, and running is not the same as incomplete.
        assert_eq!(shown.main_loop_model_calls, 1);
        assert!(!shown.incomplete);
        // The ledger itself records nothing until the subagents' bills land.
        assert_eq!(ledger.totals.input_tokens, 100);
        assert_eq!(ledger.totals.cost_usd_ticks, Some(300));
        assert!(!ledger.by_model.contains_key("other"));
        // With nothing running the view is the ledger.
        assert_eq!(ledger.with_live_subagents([]), ledger);
    }

    #[test]
    fn since_start_puts_the_earlier_processes_in_front() {
        let mut earlier = UsageLedger::default();
        earlier.fold(
            "a",
            &UsageTotals {
                input_tokens: 1_000,
                output_tokens: 100,
                model_calls: 3,
                cost_usd_ticks: Some(50),
                cost_estimated_calls: 3,
                decode_duration_ms: 2_000,
                decode_output_tokens: 100,
                ..Default::default()
            },
        );
        assert_eq!(earlier.main_loop_model_calls, 0);
        let mut live = UsageLedger::default();
        live.record_main_loop_call_with(
            "b",
            &tu(10, 20),
            &CallMetrics {
                decode_duration_ms: Some(500),
                estimated_cost_usd_ticks: Some(7),
                ..CallMetrics::default()
            },
        );
        let total = live.since_start(&earlier);
        assert_eq!(total.totals.input_tokens, 1_010);
        assert_eq!(total.totals.output_tokens, 120);
        assert_eq!(total.totals.model_calls, 4);
        assert_eq!(total.totals.cost_usd_ticks, Some(57));
        assert!(total.totals.cost_is_estimated());
        assert_eq!(total.totals.output_tokens_per_second(), Some(48.0));
        assert_eq!(total.by_model.keys().collect::<Vec<_>>(), ["a", "b"]);
        assert_eq!(total.main_loop_model_calls, 1);
        // Nothing earlier: the ledger as it is.
        assert_eq!(live.since_start(&UsageLedger::default()), live);
    }

    #[test]
    fn an_estimated_cost_fills_in_only_where_none_was_reported() {
        let mut ledger = UsageLedger::default();
        let estimated = |ticks| CallMetrics {
            estimated_cost_usd_ticks: Some(ticks),
            ..CallMetrics::default()
        };
        ledger.record_main_loop_call_with("a", &tu(100, 10), &estimated(40));
        assert_eq!(ledger.totals.cost_usd_ticks, Some(40));
        assert!(ledger.totals.cost_is_estimated());
        assert!(!ledger.totals.cost_is_partial());
        // A reported cost wins over the estimate beside it.
        ledger.record_main_loop_call_with(
            "a",
            &tu(100, 10),
            &CallMetrics {
                cost_usd_ticks: Some(70),
                estimated_cost_usd_ticks: Some(1_000),
                ..CallMetrics::default()
            },
        );
        assert_eq!(ledger.totals.cost_usd_ticks, Some(110));
        assert_eq!(ledger.totals.cost_estimated_calls, 1);
        // A model with no known price leaves the bill partial, as before.
        ledger.record_main_loop_call_with("b", &tu(5, 1), &CallMetrics::default());
        assert!(ledger.totals.cost_is_partial());
        assert_eq!(
            ledger.by_model.get("a").map(UsageTotals::cost_is_estimated),
            Some(true)
        );
        assert_eq!(
            ledger.by_model.get("b").map(UsageTotals::cost_is_estimated),
            Some(false)
        );
    }

    #[test]
    fn generation_time_adds_up_to_an_average_speed() {
        let mut ledger = UsageLedger::default();
        let timed = |ms| CallMetrics {
            api_duration_ms: Some(ms + 500),
            decode_duration_ms: Some(ms),
            ..CallMetrics::default()
        };
        ledger.record_main_loop_call_with("a", &tu(100, 300), &timed(10_000));
        ledger.record_main_loop_call_with("a", &tu(100, 200), &timed(2_500));
        // A call with no output or no timing says nothing about speed.
        ledger.record_main_loop_call_with("a", &tu(100, 0), &timed(4_000));
        ledger.record_main_loop_call_with("a", &tu(100, 50), &CallMetrics::default());
        assert_eq!(ledger.totals.decode_output_tokens, 500);
        assert_eq!(ledger.totals.decode_duration_ms, 12_500);
        assert_eq!(ledger.totals.output_tokens, 550);
        assert_eq!(ledger.totals.output_tokens_per_second(), Some(40.0));
        assert_eq!(UsageTotals::default().output_tokens_per_second(), None);
        assert_eq!(output_tokens_per_second(1_000, 3_000), Some(333.3));
    }

    #[test]
    fn ledger_sums_partial_subagent_and_zero_cost() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("m", &tu(1, 1), None, Some(0));
        assert_eq!(ledger.totals.cost_usd_ticks, None);
        assert_eq!(ledger.totals.cost_missing_calls, 1);

        ledger.record_main_loop_call("a", &tu(100, 10), Some(100), None);
        ledger.record_main_loop_call("a", &tu(50, 5), Some(50), Some(70));
        assert_eq!(ledger.totals.cost_usd_ticks, Some(70));
        assert!(ledger.totals.cost_is_partial());
        assert_eq!(ledger.main_loop_model_calls, 3);

        ledger.record_subagent(
            &[(
                "b".into(),
                UsageTotals {
                    input_tokens: 5,
                    model_calls: 1,
                    ..Default::default()
                },
            )],
            false,
        );
        assert_eq!(ledger.by_model.get("b").map(|m| m.input_tokens), Some(5));
        assert_eq!(ledger.main_loop_model_calls, 3);
        assert_eq!(ledger.totals.model_calls, 4);
        assert!(!ledger.incomplete);

        ledger.record_subagent(&[], true);
        assert!(ledger.incomplete);
    }
}
