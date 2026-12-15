//! `x.ai/session/usage`: cumulative session token and cost totals as [`PromptUsage`].
//!
//! Reads the in-memory [`xai_chat_state::UsageLedger`] (main-loop and folded subagent spend) on top
//! of what earlier agent processes recorded for the session (its `usage.json` when it was loaded),
//! so a resumed session reports its bill since it began. `numTurns` counts this process only.
//! Subagents that are still running count too, with what they have spent so far: their bills only
//! reach the ledger when they finish, and a session that left them out would under-report for as
//! long as they work.
//! Partial costs are scrubbed, since an absent cost does not mean free; `costUsdTicksAtLeast` then
//! carries what is known to have been spent, for a client that shows a floor.

use agent_client_protocol as acp;
use serde::{Deserialize, Serialize};

use super::{ExtResult, parse_params, to_raw_response};
use crate::agent::MvpAgent;
use crate::extensions::notification::PromptUsage;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SessionUsageRequest {
    session_id: String,
}

/// Wire response for `x.ai/session/usage`.
#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUsageResponse {
    pub usage: PromptUsage,
    /// What the session is known to have cost, present only when `usage` leaves its cost out
    /// because the bill is partial or incomplete. A floor to show marked as such, never the bill.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cost_usd_ticks_at_least: Option<i64>,
}

impl SessionUsageResponse {
    pub(crate) fn from_ledger(ledger: &xai_chat_state::UsageLedger) -> Self {
        let usage = PromptUsage::from(ledger);
        let cost_usd_ticks_at_least = match usage.totals.cost_usd_ticks {
            Some(_) => None,
            None => xai_grok_sampling_types::reported_cost_ticks(ledger.totals.cost_usd_ticks),
        };
        Self {
            usage,
            cost_usd_ticks_at_least,
        }
    }
}

#[tracing::instrument(skip_all, fields(method = %args.method))]
pub async fn handle(agent: &MvpAgent, args: &acp::ExtRequest) -> ExtResult {
    match args.method.as_ref() {
        "x.ai/session/usage" => handle_session_usage(agent, args).await,
        _ => Err(acp::Error::method_not_found()),
    }
}

async fn handle_session_usage(agent: &MvpAgent, args: &acp::ExtRequest) -> ExtResult {
    let req: SessionUsageRequest = parse_params(args)?;
    let session_id = acp::SessionId::new(req.session_id.as_str());

    // Wait out an in-flight session/load so a reconnecting client is not answered with not-found
    let Some(handle) = agent.session_handle_waiting_for_load(&session_id).await else {
        return Err(acp::Error::resource_not_found(Some(format!(
            "session not found: {}",
            req.session_id
        ))));
    };

    // Fail closed: a dead chat-state actor is an error, never a zero bill.
    let ledger = handle
        .chat_state_handle
        .try_get_session_usage_since_start()
        .await
        .map_err(|()| acp::Error::internal_error().data("failed to read session usage"))?;

    to_raw_response(&SessionUsageResponse::from_ledger(&ledger))
}

#[cfg(test)]
mod tests {
    use super::*;
    use xai_chat_state::UsageLedger;
    use xai_grok_sampling_types::TokenUsage;

    fn usage(prompt: u32, completion: u32) -> TokenUsage {
        TokenUsage {
            prompt_tokens: prompt,
            completion_tokens: completion,
            total_tokens: 0,
            reasoning_tokens: 0,
            cached_prompt_tokens: 0,
            cache_creation_prompt_tokens: 0,
        }
    }

    #[test]
    fn response_serializes_ledger_as_prompt_usage_wire_shape() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("grok-build", &usage(100, 10), Some(50), Some(20_000_000));
        let v = serde_json::to_value(SessionUsageResponse::from_ledger(&ledger)).unwrap();
        assert_eq!(
            v.pointer("/usage/inputTokens"),
            Some(&serde_json::json!(100))
        );
        assert_eq!(
            v.pointer("/usage/outputTokens"),
            Some(&serde_json::json!(10))
        );
        assert_eq!(v.pointer("/usage/numTurns"), Some(&serde_json::json!(1)));
        assert_eq!(
            v.pointer("/usage/costUsdTicks"),
            Some(&serde_json::json!(20_000_000))
        );
        assert_eq!(
            v.pointer("/usage/modelUsage/grok-build/inputTokens"),
            Some(&serde_json::json!(100))
        );
        let rt: SessionUsageResponse = serde_json::from_value(v).unwrap();
        assert_eq!(rt.usage.totals.cost_usd_ticks, Some(20_000_000));
    }

    #[test]
    fn response_scrubs_partial_costs() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("a", &usage(100, 10), None, Some(70));
        ledger.record_main_loop_call("a", &usage(50, 5), None, None);
        let v = serde_json::to_value(SessionUsageResponse::from_ledger(&ledger)).unwrap();
        // Scrubbed cost is either omitted or serialized as null.
        assert!(
            v.pointer("/usage/costUsdTicks")
                .is_none_or(serde_json::Value::is_null),
            "{v:?}"
        );
        assert_eq!(
            v.pointer("/usage/costIsPartial"),
            Some(&serde_json::json!(true))
        );
        // What was reported stays available as a floor.
        assert_eq!(
            v.pointer("/costUsdTicksAtLeast"),
            Some(&serde_json::json!(70))
        );
    }

    fn subagent_spend(input_tokens: u64, cost: i64) -> Vec<(String, xai_chat_state::UsageTotals)> {
        vec![(
            "a".to_owned(),
            xai_chat_state::UsageTotals {
                input_tokens,
                model_calls: 1,
                cost_usd_ticks: Some(cost),
                ..Default::default()
            },
        )]
    }

    #[test]
    fn response_counts_running_subagents_and_a_complete_bill_has_no_floor() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("a", &usage(100, 10), Some(50), Some(300));
        let running = subagent_spend(40, 70);
        let shown = ledger.with_live_subagents([running.as_slice()]);
        let v = serde_json::to_value(SessionUsageResponse::from_ledger(&shown)).unwrap();
        assert_eq!(
            v.pointer("/usage/inputTokens"),
            Some(&serde_json::json!(140))
        );
        assert_eq!(v.pointer("/usage/modelCalls"), Some(&serde_json::json!(2)));
        assert_eq!(
            v.pointer("/usage/costUsdTicks"),
            Some(&serde_json::json!(370))
        );
        // A subagent's calls are not the main agent's rounds.
        assert_eq!(v.pointer("/usage/numTurns"), Some(&serde_json::json!(1)));
        assert!(v.pointer("/usage/usageIsIncomplete").is_none(), "{v:?}");
        assert!(v.pointer("/costUsdTicksAtLeast").is_none(), "{v:?}");
    }

    #[test]
    fn an_incomplete_bill_keeps_what_is_known_as_a_floor() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("a", &usage(100, 10), None, Some(300));
        // A stopped subagent's bill may under-count, which marks the session's.
        ledger.record_subagent(&subagent_spend(40, 70), true);
        let v = serde_json::to_value(SessionUsageResponse::from_ledger(&ledger)).unwrap();
        assert_eq!(
            v.pointer("/usage/usageIsIncomplete"),
            Some(&serde_json::json!(true))
        );
        assert!(
            v.pointer("/usage/costUsdTicks")
                .is_none_or(serde_json::Value::is_null),
            "an incomplete bill is not reported as the cost: {v:?}"
        );
        assert_eq!(
            v.pointer("/costUsdTicksAtLeast"),
            Some(&serde_json::json!(370))
        );
        assert_eq!(
            v.pointer("/usage/inputTokens"),
            Some(&serde_json::json!(140))
        );
        let rt: SessionUsageResponse = serde_json::from_value(v).unwrap();
        assert_eq!(rt.cost_usd_ticks_at_least, Some(370));
    }

    #[test]
    fn a_bill_with_no_reported_cost_has_no_floor() {
        let mut ledger = UsageLedger::default();
        ledger.record_main_loop_call("a", &usage(100, 10), None, None);
        ledger.mark_incomplete();
        let v = serde_json::to_value(SessionUsageResponse::from_ledger(&ledger)).unwrap();
        assert!(v.pointer("/costUsdTicksAtLeast").is_none(), "{v:?}");
    }
}
