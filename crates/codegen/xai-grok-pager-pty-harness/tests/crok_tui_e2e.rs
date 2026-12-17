//! crok's TUI in a real terminal (PTY) against the shared mock model: the welcome screen carries the
//! Crok brand, a typed prompt reaches the model, the reply renders, the status bar's token meter
//! shows the turn's usage, and a double Ctrl+C quits with exit 0 and a `crok --resume` hint.
//!
//! Spawns the real binary, so it is opt-in like the crate's other PTY families:
//!
//! ```bash
//! PAGER_BINARY=<target-dir>/debug/xai-grok-pager \
//!   cargo test -p xai-grok-pager-pty-harness --test crok_tui_e2e -- --ignored
//! ```

use std::path::{Path, PathBuf};
use std::time::Duration;

use anyhow::{Context, Result};
use serde_json::json;
use xai_grok_pager_pty_harness::{
    ContentController, PtyHarness, ScriptedResponse, SseEvent, keys, pager_binary,
};

const ROWS: u16 = 50;
const COLS: u16 = 120;
const PROMPT_TEXT: &str = "count my tokens TUIPROMPT7";
const REPLY_SENTINEL: &str = "TUIREPLY42";
const PROMPT_TOKENS: u64 = 2_000;
const CACHED_TOKENS: u64 = 1_500;
const OUTPUT_TOKENS: u64 = 120;

/// One Responses API turn with a cache read in its usage.
fn responses_turn(text: &str) -> Vec<SseEvent> {
    let response = |status: &str, output: serde_json::Value| {
        json!({
            "id": "resp_crok_tui", "object": "response", "created_at": 1_700_000_000,
            "model": "test-model", "status": status, "output": output,
        })
    };
    let mut completed = response(
        "completed",
        json!([{
            "type": "message", "id": "msg_crok_tui", "role": "assistant", "status": "completed",
            "content": [{"type": "output_text", "text": text, "annotations": []}],
        }]),
    );
    completed["usage"] = json!({
        "input_tokens": PROMPT_TOKENS,
        "output_tokens": OUTPUT_TOKENS,
        "total_tokens": PROMPT_TOKENS + OUTPUT_TOKENS,
        "input_tokens_details": {"cached_tokens": CACHED_TOKENS},
        "output_tokens_details": {"reasoning_tokens": 0},
    });
    [
        json!({"type": "response.created", "sequence_number": 0,
               "response": response("in_progress", json!([]))}),
        json!({"type": "response.output_text.delta", "sequence_number": 1,
               "item_id": "msg_crok_tui", "output_index": 0, "content_index": 0, "delta": text}),
        json!({"type": "response.completed", "sequence_number": 2, "response": completed}),
    ]
    .into_iter()
    .map(|event| SseEvent::data(event.to_string()))
    .chain([SseEvent::data("[DONE]".to_owned())])
    .collect()
}

/// The same turn for the Chat Completions backend.
fn chat_completions_turn(text: &str) -> Vec<SseEvent> {
    let chunk = |choices: serde_json::Value| {
        json!({"id": "chatcmpl-crok-tui", "object": "chat.completion.chunk",
               "created": 1_700_000_000, "model": "test-model", "choices": choices})
    };
    let mut usage = chunk(json!([]));
    usage["usage"] = json!({
        "prompt_tokens": PROMPT_TOKENS,
        "completion_tokens": OUTPUT_TOKENS,
        "total_tokens": PROMPT_TOKENS + OUTPUT_TOKENS,
        "prompt_tokens_details": {"cached_tokens": CACHED_TOKENS},
    });
    [
        chunk(
            json!([{"index": 0, "delta": {"role": "assistant", "content": text},
                      "finish_reason": "stop"}]),
        ),
        usage,
    ]
    .into_iter()
    .map(|event| SseEvent::data(event.to_string()))
    .chain([SseEvent::data("[DONE]".to_owned())])
    .collect()
}

/// Files named `name` under `dir`, recursively.
fn find_files(dir: &Path, name: &str) -> Vec<PathBuf> {
    let mut found = Vec::new();
    let Ok(entries) = std::fs::read_dir(dir) else {
        return found;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            found.extend(find_files(&path, name));
        } else if path.file_name().is_some_and(|file| file == name) {
            found.push(path);
        }
    }
    found
}

#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
#[ignore] // opt-in: spawns the real binary in a PTY (see the module docs)
async fn prompt_reply_token_meter_and_quit() {
    run().await.expect("crok TUI flow");
}

async fn run() -> Result<()> {
    let content = ContentController::start()
        .await
        .context("start mock model")?;
    let reply = format!("{REPLY_SENTINEL} counted.");
    let mut turn = content.expect_agent_turn_with_responses(
        "crok tui turn",
        ScriptedResponse::sse(responses_turn(&reply)),
        ScriptedResponse::sse(chat_completions_turn(&reply)),
    );
    // A response decoded in zero time has no output rate to show.
    content.set_chunk_delay(Some(Duration::from_millis(60)));

    let project = tempfile::tempdir().context("project dir")?;
    std::fs::create_dir_all(project.path().join(".git")).context("create .git")?;
    let binary = pager_binary().context("resolve the crok binary")?;
    let mut tui = PtyHarness::spawn_with_content_in_dir(
        &binary,
        ROWS,
        COLS,
        &content,
        &[],
        Some(project.path()),
    )
    .context("spawn crok in a PTY")?;
    // ConPTY asks the terminal where the cursor is (ESC[6n) as it starts and draws nothing until it
    // hears back, so on Windows the harness answers like a real terminal.
    if cfg!(windows) {
        tui.set_respond_to_queries(true);
    }

    tui.wait_for_text("Quit", Duration::from_secs(30))
        .context("welcome screen")?;
    let welcome = tui.screen_contents();
    assert!(
        welcome.contains("Crok Build"),
        "the welcome screen should carry the Crok brand:\n{welcome}"
    );

    tui.inject_keys(PROMPT_TEXT.as_bytes())
        .context("type prompt")?;
    tui.wait_for_text(PROMPT_TEXT, Duration::from_secs(10))
        .context("prompt echoed in the composer")?;
    tui.inject_keys(keys::ENTER).context("submit prompt")?;
    tui.wait_for_text(REPLY_SENTINEL, Duration::from_secs(30))
        .with_context(|| format!("reply on screen\n{}", tui.screen_contents()))?;

    tui.wait_for_text("75% cached", Duration::from_secs(15))
        .with_context(|| format!("cache rate in the status bar\n{}", tui.screen_contents()))?;
    let screen = tui.screen_contents();
    assert!(
        screen.contains("\u{2191}2.0K \u{2193}120"),
        "input and output token counts missing from the status bar:\n{screen}"
    );
    assert!(
        screen.contains("tok/s"),
        "output rate missing from the status bar:\n{screen}"
    );
    assert!(
        screen.contains(PROMPT_TEXT),
        "the sent prompt should stay in the transcript:\n{screen}"
    );

    let sent = content
        .request_bodies()
        .iter()
        .any(|body| body.to_string().contains(PROMPT_TEXT));
    assert!(sent, "the typed prompt never reached the model");

    // The mock finished serving the scripted turn to whichever backend crok uses.
    tokio::time::timeout(Duration::from_secs(15), turn.wait_satisfied())
        .await
        .context("the scripted turn was served in full")?;
    turn.assert_satisfied();

    tui.wait_for_turn_idle(Duration::from_secs(15))
        .context("turn idle before quitting")?;
    // The first Ctrl+C arms quit on an idle prompt; the second, sent while the hint shows, confirms.
    let before_quit = tui.raw_output().len();
    tui.inject_keys(keys::CTRL_C).context("first Ctrl+C")?;
    tui.wait_for_text("press again to quit", Duration::from_secs(5))
        .with_context(|| format!("quit hint\n{}", tui.screen_contents()))?;
    tui.inject_keys(keys::CTRL_C).context("second Ctrl+C")?;
    let code = tui
        .wait_for_exit_and_drain(Duration::from_secs(15), Duration::from_secs(3))
        .context("crok exits after double Ctrl+C")?;
    assert_eq!(code, 0, "double Ctrl+C is a clean quit");
    let after = String::from_utf8_lossy(&tui.raw_output()[before_quit..]).into_owned();
    assert!(
        after.contains("crok --resume "),
        "the exit hint should name `crok --resume`:\n{after}"
    );

    let histories = find_files(content.sandbox().grok_home(), "prompt_history.jsonl");
    let recorded = histories
        .iter()
        .any(|path| std::fs::read_to_string(path).is_ok_and(|text| text.contains(PROMPT_TEXT)));
    assert!(
        recorded,
        "prompt history should hold the prompt: {histories:?}"
    );
    Ok(())
}
