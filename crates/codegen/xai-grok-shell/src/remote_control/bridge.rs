//! The bridge loop, on the agent's `LocalSet`: keeps the mirrors of this process's sessions current and runs the
//! commands phones and the web send.

use std::collections::{HashMap, HashSet, VecDeque};
use std::rc::Weak;
use std::sync::Arc;
use std::time::{Duration, Instant, SystemTime};

use agent_client_protocol::{self as acp, Agent as _};
use crok_remote::credentials::{self, Credentials};
use crok_remote::link::{
    CatalogOutcome, ClaimOutcome, FromRelay, Link, LinkConfig, LinkState, PatchTarget, ToRelay,
};
use crok_remote::types::{
    CatalogEntry, CommandOutcome, CommandType, EffortOption, EventInput, EventKind, InboxCommand,
    ModelOption, PendingInteraction, PendingOption, SessionFields, SessionStatus, SessionUsage,
    SlashCommand, now_ms,
};
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

use super::attachments;
use super::questions;
use super::transcript::{NewAttachment, Signal, Transcript, Uploaded, shorten};
use super::{
    HostApp, Observed, Observer, PERMISSION_RESOLVED_METHOD, PermissionAsk, QuestionAsk,
    REMOTE_PROMPT_METHOD, REMOTE_STATUS_METHOD,
};
use crate::agent::MvpAgent;

const TICK: Duration = Duration::from_millis(250);
/// While someone has the session open, streamed text goes out this often.
const WATCHED_FLUSH: Duration = Duration::from_millis(750);
/// Otherwise it goes out at message boundaries, or after this long at the latest.
const UNWATCHED_FLUSH: Duration = Duration::from_secs(30);
/// How often a running process looks for a sign-in or sign-out made elsewhere (in ticks: 5 s).
const SETTINGS_CHECK_TICKS: u32 = 20;
/// How much history a mirror starts with: the last few user turns.
const BACKFILL_TURNS: usize = 8;
/// How much of a session no crok runs a viewer gets when opening it.
const HISTORY_TURNS: usize = 20;
/// How often a process offers to list this computer's sessions (in ticks: 10 min). The relay lets one per computer.
const CATALOG_TICKS: u32 = 2_400;
/// How often the process holding this computer's catalog looks for sessions made, changed or deleted on disk since
/// (in ticks: 30 s). Only what changed goes to the relay.
const CATALOG_CHECK_TICKS: u32 = 120;
const TITLE_FALLBACK_MAX: usize = 80;
/// A session opened here for a prompt from elsewhere is closed again after this long without a turn or a viewer.
const ADOPTED_IDLE: Duration = Duration::from_secs(10 * 60);
/// How often idle adopted sessions are looked for (in ticks: 5 s).
const RELEASE_CHECK_TICKS: u32 = 20;
/// How often the models this process can run are compared with what the relay has (in ticks: 2 min).
const MODELS_CHECK_TICKS: u32 = 480;
const PENDING_TITLE_MAX: usize = 300;
const PENDING_DETAIL_MAX: usize = 2_000;
/// How long a mirror may still show a turn once nothing runs in the session, before it ends it (a turn's last updates
/// can trail the call that ran it).
const TURN_END_GRACE: Duration = Duration::from_millis(750);
/// How soon a session's fields go out again after the relay lost a write of them.
const RESEND_DELAY: Duration = Duration::from_secs(2);
/// A session's transcript is read from disk again for the relay at most this often (a write that keeps failing must
/// not keep the disk busy).
const RESYNC_REST: Duration = Duration::from_secs(60);

enum Internal {
    Fields {
        session_id: String,
        fields: SessionFields,
        real_title: bool,
    },
    Backfilled {
        session_id: String,
        events: Vec<EventInput>,
        preview: Option<(EventKind, String)>,
        /// What read them, holding the images still to upload.
        read: Transcript,
    },
    /// Images of a prompt typed here are in the relay's storage (`keys`: the item of each one that was tried).
    Uploaded {
        session_id: String,
        keys: Vec<String>,
        uploaded: Vec<Uploaded>,
    },
    Claimed {
        command: InboxCommand,
        outcome: ClaimOutcome,
    },
    PromptReturned {
        session_id: String,
        command_id: String,
        error: Option<String>,
    },
    /// A command a task finished (session info).
    Complete { command_id: String, result: Value },
    /// A git request finished; a branch change names the branch now checked out.
    GitRan {
        command_id: String,
        session_id: String,
        branch: Option<String>,
        result: Value,
    },
    /// This computer's sessions, listed for the upload the relay granted (`None`: no upload this time).
    Catalog {
        upload: Option<(String, Vec<CatalogEntry>)>,
    },
    /// This computer's sessions, listed again by the process holding its catalog (`None`: the folder was unreadable).
    CatalogListed { entries: Option<Vec<CatalogEntry>> },
    /// How a catalog upload (`removed: None`) or update ended.
    CatalogSent {
        activation: u32,
        sync_id: String,
        entries: Vec<CatalogEntry>,
        removed: Option<Vec<String>>,
        outcome: CatalogOutcome,
    },
    /// A transcript read from disk for a `history` command.
    History {
        command_id: String,
        session_id: String,
        session_doc_id: String,
        events: Vec<EventInput>,
        preview: Option<(EventKind, String)>,
        read: Transcript,
    },
    /// A session opened for a prompt from elsewhere is loaded (or could not be).
    Opened {
        session_id: String,
        error: Option<String>,
    },
    /// A session opened for a `create` command (its crok id), or why it could not be.
    Created {
        command: InboxCommand,
        result: Result<String, String>,
    },
    /// The relay gave the new session its row (`error`: it refused).
    Bound {
        session_id: String,
        command: InboxCommand,
        error: Option<String>,
    },
    /// A config command ran: the session's model and thinking level now, or the error.
    ConfigApplied {
        session_id: String,
        command_id: String,
        result: Result<(Option<String>, Option<String>), String>,
    },
    /// A session's slash commands, read from the agent.
    Commands {
        session_id: String,
        commands: Vec<SlashCommand>,
    },
    /// A permission request was answered (`by_remote`: from another device) or dropped by the agent.
    PermissionSettled {
        session_id: String,
        id: String,
        by_remote: bool,
    },
}

/// The computer's catalog as this process last sent it, while this process holds it: later checks send only what
/// changed on disk.
struct CatalogHold {
    sync_id: String,
    sent: HashMap<String, CatalogEntry>,
}

/// What a new listing changes against the catalog as it was sent: sessions new or changed on disk, and the ids of those
/// gone since.
fn catalog_changes(
    sent: &HashMap<String, CatalogEntry>,
    listed: &[CatalogEntry],
) -> (Vec<CatalogEntry>, Vec<String>) {
    let changed: Vec<CatalogEntry> = listed
        .iter()
        .filter(|entry| sent.get(&entry.session_id) != Some(*entry))
        .cloned()
        .collect();
    let ids: HashSet<&str> = listed.iter().map(|e| e.session_id.as_str()).collect();
    let mut removed: Vec<String> = sent
        .keys()
        .filter(|id| !ids.contains(id.as_str()))
        .cloned()
        .collect();
    removed.sort();
    (changed, removed)
}

/// A permission request or the agent's questions, offered to every device; the first answer wins.
struct PendingPermission {
    id: String,
    tool_call_id: String,
    /// Takes the option a device chose.
    remote: Option<oneshot::Sender<String>>,
    /// The front end shows it too (it must drop its prompt when another device answers).
    visible: bool,
}

struct Mirror {
    cwd: String,
    /// Opened with history (resumed): the mirror starts with a backfill.
    loaded: bool,
    /// A prompt was sent: worth mirroring even when new.
    had_prompt: bool,
    /// The upsert went out.
    requested: bool,
    /// The relay has it (the upsert came back).
    registered: bool,
    backfill_pending: bool,
    /// What the relay has, and what it should have; the difference goes out each tick.
    sent: SessionFields,
    desired: SessionFields,
    /// When to send every field again, after the relay lost a write of them.
    resend_at: Option<Instant>,
    /// When to send the transcript again from disk, after the relay lost a write of it, and when that was last done.
    resync_at: Option<Instant>,
    last_resync: Option<Instant>,
    has_real_title: bool,
    transcript: Transcript,
    turn_running: bool,
    live_prompt_id: Option<String>,
    /// The front end's prompt calls still out (a queued prompt's call is out until it runs or leaves the queue).
    local_prompts: u32,
    /// Since when nothing has run in the session while the mirror still shows a turn.
    stalled_since: Option<Instant>,
    remote_running: Option<String>,
    queue: VecDeque<InboxCommand>,
    boundary: bool,
    last_flush: Instant,
    /// The newest preview line, published at a boundary or once the turn is over.
    latest_preview: Option<(EventKind, String)>,
    /// Opened by the bridge for a prompt sent from elsewhere; the front end does not show it.
    adopted: bool,
    /// Still loading (adopted): its prompts wait.
    opening: bool,
    /// Since when an adopted session has had nothing to do.
    idle_since: Option<Instant>,
    permission: Option<PendingPermission>,
    /// The session's slash commands as the agent advertises them, and what the relay has.
    commands: Option<Vec<SlashCommand>>,
    sent_commands: Option<Vec<SlashCommand>>,
}

impl Mirror {
    fn new(cwd: String, prefix: &str) -> Mirror {
        Mirror {
            adopted: false,
            opening: false,
            idle_since: None,
            permission: None,
            commands: None,
            sent_commands: None,
            cwd: cwd.clone(),
            loaded: false,
            had_prompt: false,
            requested: false,
            registered: false,
            backfill_pending: false,
            sent: SessionFields::default(),
            desired: SessionFields {
                cwd: Some(cwd),
                status: Some(SessionStatus::Idle),
                ..SessionFields::default()
            },
            resend_at: None,
            resync_at: None,
            last_resync: None,
            has_real_title: false,
            transcript: Transcript::new(prefix.to_string(), false),
            turn_running: false,
            live_prompt_id: None,
            local_prompts: 0,
            stalled_since: None,
            remote_running: None,
            queue: VecDeque::new(),
            boundary: false,
            last_flush: Instant::now(),
            latest_preview: None,
        }
    }

    fn publish_preview(&mut self) {
        if let Some((kind, text)) = self.latest_preview.take() {
            self.desired.preview = Some(text);
            self.desired.preview_kind = Some(kind);
        }
    }

    fn worth_mirroring(&self) -> bool {
        self.loaded || self.had_prompt
    }

    fn set_status(&mut self, status: SessionStatus) {
        self.desired.status = Some(status);
    }

    /// The relay lost a write of the transcript: it has to be sent again from disk.
    fn events_lost(&mut self, now: Instant) {
        let since_last = self.last_resync.map(|at| now.duration_since(at));
        self.resync_at.get_or_insert(now + resync_delay(since_last));
    }

    /// Whether to send the transcript again from disk now. Not while a turn runs: what is read from disk leaves the
    /// running turn out, and replacing the relay's copy would drop what it has of that turn.
    fn resync_due(&self, now: Instant) -> bool {
        self.resync_at.is_some_and(|at| at <= now)
            && self.registered
            && !self.backfill_pending
            && !self.turn_running
            && self.remote_running.is_none()
    }

    /// Until the agent names the session, its first prompt's first line does.
    fn title_from_prompt(&mut self, text: &str) {
        if self.has_real_title || self.desired.title.is_some() {
            return;
        }
        let line = text
            .lines()
            .map(str::trim)
            .find(|l| !l.is_empty())
            .unwrap_or("");
        if !line.is_empty() {
            self.desired.title = Some(shorten(line, TITLE_FALLBACK_MAX));
        }
    }
}

/// How long after the relay lost a write of a session's transcript it is read from disk again: soon the first time,
/// then no sooner than [`RESYNC_REST`] after the last time (`since_last`).
fn resync_delay(since_last: Option<Duration>) -> Duration {
    match since_last {
        Some(since) if since < RESYNC_REST => (RESYNC_REST - since).max(RESEND_DELAY),
        _ => RESEND_DELAY,
    }
}

/// Whether a prompt for a session the relay has nobody running opens the session here. A mirror means the session is
/// open here or being opened, unless it is what is left of a session the agent has since dropped (`resident`: the
/// agent still has it): its row was closed then, and no crok would take the prompt.
fn adoptable(mirror: Option<&Mirror>, resident: bool) -> bool {
    mirror.is_none_or(|mirror| !mirror.requested && !mirror.opening && !resident)
}

pub(crate) struct Bridge {
    agent: Weak<MvpAgent>,
    app: HostApp,
    observer: Observer,
    rx: mpsc::UnboundedReceiver<Observed>,
    internal_tx: mpsc::UnboundedSender<Internal>,
    internal_rx: mpsc::UnboundedReceiver<Internal>,
    link: Option<Link>,
    link_rx: Option<mpsc::UnboundedReceiver<FromRelay>>,
    credentials: Option<Credentials>,
    /// (credentials file time, `[remote] enabled`) at the last check.
    seen: Option<(Option<SystemTime>, bool)>,
    reported: Option<&'static str>,
    mirrors: HashMap<String, Mirror>,
    handled: HashSet<String>,
    watched: HashMap<String, Instant>,
    /// Makes this process's transcript keys unique next to earlier runs' (`l3f2a…`).
    generation: String,
    activations: u32,
    /// Each listed session's project, from the last catalog, for the sessions this process mirrors.
    project_of: HashMap<String, String>,
    /// A catalog offer, listing, upload or update is under way.
    catalog_busy: bool,
    /// Set while this process holds the computer's catalog (its last upload went through).
    catalog: Option<CatalogHold>,
    /// The relay's last inbox asked for the computer's sessions to be listed (`catalogWanted`): nobody holds the
    /// catalog, or someone pressed Refresh since the last listing began. Offered again while it stays set, as an offer
    /// made while a check was under way was skipped.
    catalog_wanted: bool,
    /// Numbers permission requests, so an answer to an old one is told apart.
    interactions: u64,
    /// The models (with thinking levels) the relay has for this process.
    sent_models: Option<Vec<ModelOption>>,
}

async fn recv_opt<T>(rx: &mut Option<mpsc::UnboundedReceiver<T>>) -> Option<Option<T>> {
    match rx {
        Some(rx) => Some(rx.recv().await),
        None => std::future::pending().await,
    }
}

fn raw(value: &Value) -> Arc<serde_json::value::RawValue> {
    serde_json::value::to_raw_value(value)
        .map(Arc::from)
        .unwrap_or_else(|_| {
            Arc::from(serde_json::value::to_raw_value(&json!({})).expect("empty object"))
        })
}

/// An extension method's JSON result; unwraps the `{"result": …}` envelope some handlers use.
async fn ext_json(agent: &MvpAgent, method: &str, params: Value) -> Option<Value> {
    let response = agent
        .ext_method(acp::ExtRequest::new(method, raw(&params)))
        .await
        .ok()?;
    let value: Value = serde_json::from_str(response.0.get()).ok()?;
    match value.as_object() {
        Some(object) if object.contains_key("result") && object.len() <= 2 => {
            object.get("result").cloned()
        }
        _ => Some(value),
    }
}

fn number(value: Option<&Value>) -> Option<f64> {
    value.and_then(Value::as_f64)
}

/// The session's usage and context, as the relay stores them.
fn usage_fields(info: Option<&Value>, usage: Option<&Value>) -> SessionUsage {
    let totals = usage.and_then(|u| u.get("usage"));
    let ticks = number(totals.and_then(|t| t.get("costUsdTicks")));
    let context = info.and_then(|i| i.get("context"));
    SessionUsage {
        input_tokens: number(totals.and_then(|t| t.get("inputTokens"))),
        output_tokens: number(totals.and_then(|t| t.get("outputTokens"))),
        cached_tokens: number(totals.and_then(|t| t.get("cachedReadTokens"))),
        reasoning_tokens: number(totals.and_then(|t| t.get("reasoningTokens"))),
        cost_usd: ticks.map(|t| t / xai_grok_models::pricing::USD_TICKS_PER_USD),
        context_tokens: number(context.and_then(|c| c.get("used"))),
        context_window: number(context.and_then(|c| c.get("total"))).filter(|w| *w > 0.0),
        output_tokens_per_second: number(info.and_then(|i| i.get("outputTokensPerSecond"))),
    }
}

/// What a phone's info request gets back.
fn info_result(
    session_id: &str,
    cwd: &str,
    fields: &SessionFields,
    info: Option<&Value>,
    usage: Option<&Value>,
) -> Value {
    let totals = usage_fields(info, usage);
    let model = info
        .and_then(|i| i.get("modelDisplayName").or_else(|| i.get("model")))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| fields.model.clone());
    json!({
        "sessionId": session_id,
        "title": fields.title,
        "model": model,
        "modelId": fields.model,
        "effort": fields.effort,
        "cwd": info.and_then(|i| i.get("cwd")).cloned().unwrap_or_else(|| json!(cwd)),
        "gitBranch": fields.git_branch,
        "turns": info.and_then(|i| i.get("turns")).cloned(),
        "messages": info.and_then(|i| i.get("context")).and_then(|c| c.get("messageCount")).cloned(),
        "outputTokensPerSecond": info.and_then(|i| i.get("outputTokensPerSecond")).cloned(),
        "usage": {
            "inputTokens": totals.input_tokens,
            "outputTokens": totals.output_tokens,
            "cachedTokens": totals.cached_tokens,
            "reasoningTokens": totals.reasoning_tokens,
            "costUsd": totals.cost_usd,
        },
        "context": { "used": totals.context_tokens, "window": totals.context_window },
    })
}

fn permission_response(outcome: Value) -> acp::RequestPermissionResponse {
    serde_json::from_value(json!({ "outcome": outcome })).unwrap_or_else(|_| {
        serde_json::from_value(json!({ "outcome": { "outcome": "cancelled" } }))
            .expect("a cancelled permission response")
    })
}

fn cancelled() -> acp::RequestPermissionResponse {
    permission_response(json!({ "outcome": "cancelled" }))
}

fn selected(option_id: &str) -> acp::RequestPermissionResponse {
    permission_response(json!({ "outcome": "selected", "optionId": option_id }))
}

/// An answer to the agent's questions, as the ext method returns it.
fn question_ext_response(
    response: xai_grok_tools::implementations::grok_build::ask_user_question::AskUserQuestionExtResponse,
) -> acp::ExtResponse {
    serde_json::value::to_raw_value(&response)
        .map(|raw| acp::ExtResponse::new(raw.into()))
        .unwrap_or_else(|_| {
            acp::ExtResponse::new(
                serde_json::value::to_raw_value(&json!({ "outcome": "cancelled" }))
                    .expect("a cancelled answer")
                    .into(),
            )
        })
}

fn question_response(
    response: xai_grok_tools::implementations::grok_build::ask_user_question::AskUserQuestionExtResponse,
) -> xai_acp_lib::AcpResult<acp::ExtResponse> {
    Ok(question_ext_response(response))
}

/// Waits for the first answer to a request offered to the front end (`front_end`, when it shows the session) and on
/// the relay (`remote`, the text of a device's `commands:answer`), and gives it to the agent through `reply`. When
/// neither can answer any more, the agent hears `nobody()`; when the agent gave up waiting, nothing is sent. Returns
/// whether the answer came from another device.
async fn first_answer<T>(
    reply: oneshot::Sender<xai_acp_lib::AcpResult<T>>,
    front_end: Option<oneshot::Receiver<xai_acp_lib::AcpResult<T>>>,
    remote: oneshot::Receiver<String>,
    from_remote: impl FnOnce(String) -> T,
    nobody: impl FnOnce() -> T,
) -> bool {
    let mut reply = reply;
    let mut front_end = front_end;
    let mut remote = Some(remote);
    enum Heard<T> {
        FrontEnd(Option<xai_acp_lib::AcpResult<T>>),
        Remote(Option<String>),
        Gone,
    }
    let (answer, by_remote) = loop {
        let heard = {
            let from_front_end = async {
                match front_end.as_mut() {
                    Some(front_end) => front_end.await.ok(),
                    None => std::future::pending().await,
                }
            };
            let from_relay = async {
                match remote.as_mut() {
                    Some(remote) => remote.await.ok(),
                    None => std::future::pending().await,
                }
            };
            tokio::select! {
                answer = from_front_end => Heard::FrontEnd(answer),
                text = from_relay => Heard::Remote(text),
                _ = reply.closed() => Heard::Gone,
            }
        };
        match heard {
            Heard::FrontEnd(Some(answer)) => break (Some(answer), false),
            // The front end let go without answering: only another device can.
            Heard::FrontEnd(None) => front_end = None,
            Heard::Remote(Some(text)) => break (Some(Ok(from_remote(text))), true),
            // Signed out: only the front end can answer now.
            Heard::Remote(None) => remote = None,
            Heard::Gone => break (None, false),
        }
        if front_end.is_none() && remote.is_none() {
            break (Some(Ok(nobody())), false);
        }
    };
    if let Some(answer) = answer {
        let _ = reply.send(answer);
    }
    by_remote
}

/// What a permission request asks, for the relay: the tool call's title, kind and command or path, and the choices.
fn pending_interaction(request: &acp::RequestPermissionRequest, number: u64) -> PendingInteraction {
    let value = serde_json::to_value(request).unwrap_or(Value::Null);
    let call = value.get("toolCall").cloned().unwrap_or(Value::Null);
    let text_content = call
        .get("content")
        .and_then(Value::as_array)
        .and_then(|items| {
            items.iter().find_map(|item| {
                item.get("content")
                    .and_then(|c| c.get("text"))
                    .and_then(Value::as_str)
                    .map(str::to_owned)
                    .or_else(|| {
                        item.get("path")
                            .and_then(Value::as_str)
                            .map(|p| format!("Edit {p}"))
                    })
            })
        });
    let raw = call.get("rawInput");
    let detail = raw
        .and_then(|r| r.get("command").or_else(|| r.get("cmd")))
        .and_then(Value::as_str)
        .map(str::to_owned)
        .or_else(|| {
            raw.and_then(|r| r.get("path").or_else(|| r.get("file_path")))
                .and_then(Value::as_str)
                .map(str::to_owned)
        })
        .or(text_content);
    let title = call
        .get("title")
        .and_then(Value::as_str)
        .filter(|t| !t.trim().is_empty())
        .unwrap_or("Allow this?");
    let options = value
        .get("options")
        .and_then(Value::as_array)
        .map(|options| {
            options
                .iter()
                .filter_map(|o| {
                    Some(PendingOption {
                        option_id: o.get("optionId")?.as_str()?.to_string(),
                        name: o
                            .get("name")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                        kind: o
                            .get("kind")
                            .and_then(Value::as_str)
                            .unwrap_or("")
                            .to_string(),
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    PendingInteraction {
        id: format!("{}#{number}", request.tool_call.tool_call_id),
        kind: "permission".into(),
        title: shorten(title, PENDING_TITLE_MAX),
        detail: detail.map(|d| shorten(&d, PENDING_DETAIL_MAX)),
        tool_kind: call.get("kind").and_then(Value::as_str).map(str::to_owned),
        options,
        questions: None,
        at: now_ms(),
    }
}

/// A config option of `configOptions` by id (`model`, `reasoning_effort`).
fn config_option<'a>(options: &'a [Value], id: &str) -> Option<&'a Value> {
    options
        .iter()
        .find(|option| option.get("id").and_then(Value::as_str) == Some(id))
}

/// A model's thinking levels from its catalog meta (`supportsReasoningEffort`, `reasoningEfforts`), the way the TUI and
/// Crok Desktop read them, and the default one's id.
fn model_efforts(
    meta: Option<&serde_json::Map<String, Value>>,
) -> (Vec<EffortOption>, Option<String>) {
    let supported = meta
        .and_then(|m| m.get("supportsReasoningEffort"))
        .and_then(Value::as_bool)
        == Some(true);
    if !supported {
        return (Vec::new(), None);
    }
    let mut default = None;
    let mut efforts: Vec<EffortOption> = meta
        .and_then(|m| m.get("reasoningEfforts"))
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|item| {
            let value = item
                .get("value")
                .and_then(Value::as_str)
                .or_else(|| item.as_str())?
                .to_string();
            let id = item
                .get("id")
                .and_then(Value::as_str)
                .unwrap_or(&value)
                .to_string();
            if item.get("default").and_then(Value::as_bool) == Some(true) {
                default = Some(id.clone());
            }
            Some(EffortOption {
                name: item
                    .get("label")
                    .and_then(Value::as_str)
                    .filter(|l| !l.is_empty())
                    .map(str::to_owned)
                    .unwrap_or_else(|| effort_label(&value)),
                description: item
                    .get("description")
                    .and_then(Value::as_str)
                    .filter(|d| !d.is_empty())
                    .map(str::to_owned),
                value: Some(value),
                id,
            })
        })
        .collect();
    if efforts.is_empty() {
        // Supported without a list: the agent's built-in menu.
        efforts = crate::agent::session_config::legacy_session_effort_options()
            .into_iter()
            .map(|option| EffortOption {
                name: option.label,
                description: option.description,
                value: Some(option.value.as_ref().to_string()),
                id: option.id,
            })
            .collect();
    }
    (efforts, default)
}

fn effort_label(value: &str) -> String {
    match value {
        "xhigh" => "Extra high".to_string(),
        other => {
            let mut chars = other.chars();
            chars
                .next()
                .map(|first| first.to_uppercase().chain(chars).collect())
                .unwrap_or_default()
        }
    }
}

/// Every model this process can run, with the thinking levels each offers — what the session pickers show here.
fn model_catalog(agent: &MvpAgent) -> Vec<ModelOption> {
    agent
        .model_state(None)
        .available_models
        .iter()
        .map(|model| {
            let id = model.model_id.0.to_string();
            let (efforts, listed_default) = model_efforts(model.meta.as_ref());
            let default_effort = listed_default.or_else(|| {
                let level = agent
                    .models_manager
                    .model_default_reasoning_effort(&id)?
                    .as_ref()
                    .to_string();
                efforts
                    .iter()
                    .find(|e| e.value.as_deref() == Some(level.as_str()))
                    .map(|e| e.id.clone())
            });
            ModelOption {
                name: if model.name.is_empty() {
                    id.clone()
                } else {
                    model.name.clone()
                },
                description: model.description.clone().filter(|d| !d.is_empty()),
                efforts,
                default_effort,
                id,
            }
        })
        .collect()
}

/// Names a session's model the way this computer's model list does (the ids of `bridge:setModels`), so other devices
/// find it there with its thinking levels. A session keeps its model as the provider calls it (`claude-sonnet-5-5`,
/// `deepseek-flash`, OpenRouter's `deepseek/deepseek-v4.1-flash`), while the list names it by catalog key
/// (`anthropic/claude-sonnet-5-5`, `deepseek/deepseek-flash`, `openrouter/deepseek/deepseek-v4.1-flash`).
struct ModelKeys {
    models: indexmap::IndexMap<String, crate::agent::config::ModelEntry>,
    available: indexmap::IndexMap<acp::ModelId, acp::ModelInfo>,
}

impl ModelKeys {
    fn of(agent: &MvpAgent) -> Self {
        Self {
            models: agent.models_manager.models(),
            available: agent.models_manager.available(),
        }
    }

    /// The list's id for `model`, the way crok resolves a resumed session's model; unchanged when the list lacks it.
    fn key(&self, model: &str) -> String {
        crate::agent::remote_config::selectable_catalog_key_for_persisted(
            &self.models,
            &self.available,
            &acp::ModelId::new(model),
        )
        .map(|key| key.0.to_string())
        .unwrap_or_else(|| model.to_string())
    }

    /// Catalog rows with their models named as the list names them.
    fn rename(&self, entries: &mut [CatalogEntry]) {
        for entry in entries {
            if let Some(model) = entry.model.as_mut() {
                *model = self.key(model);
            }
        }
    }
}

/// The most models the relay keeps for a computer (`bridge:setModels`).
const MAX_PUBLISHED_MODELS: usize = 1_000;

/// The catalog in the order other devices' pickers list it: this computer's default model, then its own providers'
/// models, then OpenRouter's (several hundred, listed first here), within the relay's limit.
fn for_pickers(models: Vec<ModelOption>, default: &str) -> Vec<ModelOption> {
    let rank = |model: &ModelOption| {
        if model.id == default {
            0
        } else if model.id.starts_with("openrouter/") {
            2
        } else {
            1
        }
    };
    let mut models = models;
    models.sort_by_key(rank);
    models.truncate(MAX_PUBLISHED_MODELS);
    models
}

/// Applies the model and thinking level chosen for a session started from another device, before its first prompt.
async fn apply_start_setup(
    agent: &MvpAgent,
    session_id: &str,
    model: Option<&str>,
    effort: Option<&str>,
) -> Result<(), String> {
    let model = model
        .map(str::trim)
        .filter(|m| !m.is_empty())
        .map(str::to_owned);
    if let Some(model) = model.as_deref() {
        set_config_option(agent, session_id, "model", model).await?;
    }
    let Some(effort) = effort.map(str::trim).filter(|e| !e.is_empty()) else {
        return Ok(());
    };
    let current = model.unwrap_or_else(|| {
        agent
            .model_state(Some(&acp::SessionId::new(session_id)))
            .current_model_id
            .0
            .to_string()
    });
    let id = effort_option_id(&model_catalog(agent), &current, effort);
    set_config_option(agent, session_id, "reasoning_effort", &id).await
}

async fn set_config_option(
    agent: &MvpAgent,
    session_id: &str,
    config_id: &str,
    value: &str,
) -> Result<(), String> {
    let request = json!({
        "sessionId": session_id,
        "configId": config_id,
        "value": value,
    });
    let request = serde_json::from_value::<acp::SetSessionConfigOptionRequest>(request)
        .map_err(|error| error.to_string())?;
    agent
        .set_session_config_option(request)
        .await
        .map(|_| ())
        .map_err(|error| error.message.to_string())
}

/// The option id of a thinking level of `model`, named by its id or by the level it stands for (`high`).
fn effort_option_id(models: &[ModelOption], model: &str, wanted: &str) -> String {
    models
        .iter()
        .find(|m| m.id == model)
        .and_then(|m| {
            m.efforts
                .iter()
                .find(|e| e.id == wanted || e.value.as_deref() == Some(wanted))
        })
        .map(|e| e.id.clone())
        .unwrap_or_else(|| wanted.to_string())
}

/// The model and thinking level a `configOptions` list says are selected.
fn selected_config(options: &[Value]) -> (Option<String>, Option<String>) {
    let current = |id: &str| {
        config_option(options, id)
            .and_then(|option| option.get("currentValue"))
            .and_then(Value::as_str)
            .map(str::to_owned)
    };
    (current("model"), current("reasoning_effort"))
}

/// ACP `AvailableCommand`s as the relay lists them: name, description, input hint.
fn slash_commands(commands: &[Value]) -> Vec<SlashCommand> {
    commands
        .iter()
        .filter_map(|command| {
            let name = command
                .get("name")
                .and_then(Value::as_str)?
                .trim_start_matches('/')
                .to_string();
            if name.is_empty() {
                return None;
            }
            Some(SlashCommand {
                name,
                description: command
                    .get("description")
                    .and_then(Value::as_str)
                    .unwrap_or("")
                    .to_string(),
                hint: command
                    .get("input")
                    .and_then(|input| input.get("hint"))
                    .and_then(Value::as_str)
                    .filter(|hint| !hint.is_empty())
                    .map(str::to_owned),
            })
        })
        .collect()
}

/// The turn the agent runs in the session now, by its prompt id (`Some(None)`: none), as the session itself says;
/// `None` when that cannot be told (the session is not resident here).
fn agent_turn(agent: &Weak<MvpAgent>, session_id: &str) -> Option<Option<String>> {
    let agent = agent.upgrade()?;
    let handle = agent.resident_handle(&acp::SessionId::new(session_id))?;
    let current = handle.current_prompt_id.lock().ok()?.clone();
    Some(current)
}

fn status_from_activity(activity: &str) -> Option<SessionStatus> {
    match activity {
        "working" => Some(SessionStatus::Running),
        "needs_input" => Some(SessionStatus::Waiting),
        "idle" | "completed" | "dormant" => Some(SessionStatus::Idle),
        "dead" => Some(SessionStatus::Error),
        _ => None,
    }
}

/// The last `turns` user turns of a session, read from disk (`updates.jsonl`; the session need not be loaded), as
/// transcript items and the list's preview, and the transcript that read them (its prompts' images still to upload).
/// `skip_prompt` leaves out the turn that is running now.
async fn read_transcript(
    agent: &MvpAgent,
    session_id: &str,
    cwd: &str,
    turns: usize,
    skip_prompt: Option<&str>,
    prefix: String,
) -> (Vec<EventInput>, Option<(EventKind, String)>, Transcript) {
    let response = ext_json(
        agent,
        "x.ai/session/updates",
        json!({ "sessionId": session_id, "cwd": cwd, "turnIndex": turns }),
    )
    .await;
    let mut transcript = Transcript::new(prefix, true);
    let updates = response
        .as_ref()
        .and_then(|r| r.get("updates"))
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    for update in &updates {
        let method = update.get("method").and_then(Value::as_str).unwrap_or("");
        let Some(params) = update.get("params") else {
            continue;
        };
        let prompt_id = params
            .get("_meta")
            .and_then(|m| m.get("promptId"))
            .and_then(Value::as_str);
        if skip_prompt.is_some() && prompt_id == skip_prompt {
            continue;
        }
        let at = update
            .get("timestamp")
            .and_then(Value::as_f64)
            .unwrap_or(0.0)
            * 1000.0;
        transcript.apply(method, params, at);
    }
    transcript.close_text();
    let events = transcript.take_dirty();
    let preview = transcript.preview();
    (events, preview, transcript)
}

async fn git_branch(cwd: String) -> Option<String> {
    let output = tokio::time::timeout(
        Duration::from_secs(2),
        tokio::process::Command::new("git")
            .args(["-C", &cwd, "rev-parse", "--abbrev-ref", "HEAD"])
            .stdin(std::process::Stdio::null())
            .stderr(std::process::Stdio::null())
            .output(),
    )
    .await
    .ok()?
    .ok()?;
    if !output.status.success() {
        return None;
    }
    let branch = String::from_utf8_lossy(&output.stdout).trim().to_string();
    (!branch.is_empty() && branch != "HEAD").then_some(branch)
}

impl Bridge {
    pub(crate) fn new(
        agent: Weak<MvpAgent>,
        app: HostApp,
        observer: Observer,
        rx: mpsc::UnboundedReceiver<Observed>,
    ) -> Bridge {
        let (internal_tx, internal_rx) = mpsc::unbounded_channel();
        let generation = uuid::Uuid::new_v4().simple().to_string()[..6].to_string();
        Bridge {
            agent,
            app,
            observer,
            rx,
            internal_tx,
            internal_rx,
            link: None,
            link_rx: None,
            credentials: None,
            seen: None,
            reported: None,
            mirrors: HashMap::new(),
            handled: HashSet::new(),
            watched: HashMap::new(),
            generation,
            activations: 0,
            project_of: HashMap::new(),
            catalog_busy: false,
            catalog: None,
            catalog_wanted: false,
            interactions: 0,
            sent_models: None,
        }
    }

    fn prefix(&self) -> String {
        format!("{}{}-", self.generation, self.activations)
    }

    pub(crate) async fn run(mut self, mut stop: oneshot::Receiver<oneshot::Sender<()>>) {
        self.check_settings();
        // Files other devices sent with prompts, saved here: those of a month ago go.
        drop(tokio::task::spawn_blocking(crok_remote::files::prune_saved));
        let mut tick = tokio::time::interval(TICK);
        tick.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
        let mut ticks = 0u32;
        loop {
            tokio::select! {
                done = &mut stop => {
                    if let Some(link) = self.link.take() {
                        let finished = link.stop();
                        let _ = tokio::time::timeout(Duration::from_secs(2), finished).await;
                    }
                    if let Ok(done) = done {
                        let _ = done.send(());
                    }
                    return;
                }
                observed = self.rx.recv() => match observed {
                    Some(observed) => self.on_observed(observed),
                    None => return,
                },
                Some(internal) = self.internal_rx.recv() => self.on_internal(internal),
                message = recv_opt(&mut self.link_rx) => match message {
                    Some(Some(message)) => self.on_relay(message),
                    _ => self.on_link_closed(),
                },
                _ = tick.tick() => {
                    ticks = ticks.wrapping_add(1);
                    if ticks.is_multiple_of(SETTINGS_CHECK_TICKS) {
                        self.check_settings();
                    }
                    if ticks.is_multiple_of(CATALOG_TICKS) {
                        self.offer_catalog();
                    } else if ticks.is_multiple_of(CATALOG_CHECK_TICKS) {
                        self.check_catalog();
                    }
                    if ticks.is_multiple_of(RELEASE_CHECK_TICKS) {
                        self.release_idle();
                        // Still wanted: the offer at the inbox was skipped (a check was under way) or came too soon.
                        if self.catalog_wanted {
                            self.offer_catalog();
                        }
                    }
                    if ticks.is_multiple_of(MODELS_CHECK_TICKS) {
                        self.refresh_models();
                    }
                    self.observer.viewer().tick();
                    self.settle_turns();
                    self.flush();
                }
            }
        }
    }

    fn report(&mut self, state: &'static str) {
        if self.reported == Some(state) {
            return;
        }
        self.reported = Some(state);
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let params = json!({
            "state": state,
            "account": self.credentials.as_ref().map(|c| c.account.display()),
            "device": self.credentials.as_ref().map(|c| c.device_name.clone()),
            "server": self.credentials.as_ref().map(|c| c.server.clone()),
        });
        agent
            .gateway
            .forward_fire_and_forget(acp::ExtNotification::new(
                REMOTE_STATUS_METHOD,
                raw(&params),
            ));
    }

    /// Signs the bridge in or out when `credentials.json` or `[remote] enabled` changed.
    fn check_settings(&mut self) {
        let enabled = crok_remote::settings::load().enabled;
        let current = (credentials::modified(), enabled);
        if self.seen == Some(current) {
            return;
        }
        self.seen = Some(current);
        let credentials = if enabled {
            credentials::load().ok().flatten()
        } else {
            None
        };
        match (credentials, &self.credentials) {
            (Some(new), Some(old))
                if new.device_id == old.device_id && new.server == old.server => {}
            (Some(new), _) => {
                self.deactivate();
                self.activate(new);
            }
            (None, Some(_)) => {
                self.deactivate();
                self.credentials = None;
                self.report("off");
            }
            (None, None) => self.report("off"),
        }
    }

    fn activate(&mut self, credentials: Credentials) {
        let config = LinkConfig {
            credentials: credentials.clone(),
            app: self.app,
            app_version: xai_grok_version::full_version().to_string(),
            can_adopt: true,
        };
        let (link, link_rx) = match Link::spawn(config) {
            Ok(pair) => pair,
            Err(error) => {
                tracing::warn!(%error, "remote control: cannot start the link");
                return;
            }
        };
        self.activations += 1;
        self.observer
            .viewer()
            .set_link(Some(link.sender()), Some(credentials.device_id.clone()));
        self.credentials = Some(credentials);
        self.link = Some(link);
        self.link_rx = Some(link_rx);
        self.observer.set_live(true);
        self.report("connecting");
        let prefix = self.prefix();
        let agent = self.agent.upgrade();
        let resident: HashSet<String> = agent
            .as_ref()
            .map(|agent| {
                agent
                    .resident_ids()
                    .into_iter()
                    .map(|id| id.0.to_string())
                    .collect()
            })
            .unwrap_or_default();
        let ids: Vec<String> = self.mirrors.keys().cloned().collect();
        for id in ids {
            let Some(mirror) = self.mirrors.get_mut(&id) else {
                continue;
            };
            mirror.transcript = Transcript::new(prefix.clone(), false);
            // What the agent says now, not what was seen while signed out.
            let running = agent_turn(&self.agent, &id).flatten();
            mirror.turn_running = running.is_some();
            mirror.set_status(if running.is_some() {
                SessionStatus::Running
            } else {
                SessionStatus::Idle
            });
            mirror.live_prompt_id = running;
            if mirror.worth_mirroring() && resident.contains(&id) {
                // Signed in after the session started: it has history the relay has not seen.
                mirror.loaded = true;
                self.register(&id);
            }
        }
        self.fetch_roster();
        self.catalog_busy = false;
        self.offer_catalog();
        self.sent_models = None;
        self.refresh_models();
    }

    /// Tells the relay which models this process can run, with their thinking levels, when that changed.
    fn refresh_models(&mut self) {
        if !self.active() {
            return;
        }
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let default = agent.model_state(None).current_model_id.0.to_string();
        let models = for_pickers(model_catalog(&agent), &default);
        if models.is_empty() || self.sent_models.as_ref() == Some(&models) {
            return;
        }
        self.sent_models = Some(models.clone());
        self.send(ToRelay::SetModels { models });
    }

    /// Offers to list every session on this computer's disk; the relay lets one crok process per computer do it, at
    /// most every 10 minutes. The listing runs only when granted.
    fn offer_catalog(&mut self) {
        if !self.active() || self.catalog_busy {
            return;
        }
        self.catalog_busy = true;
        let (reply, granted) = oneshot::channel();
        self.send(ToRelay::BeginCatalog { reply });
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let upload = match granted.await.ok().flatten() {
                Some(sync_id) => super::catalog::list()
                    .await
                    .map(|entries| (sync_id, entries)),
                None => None,
            };
            let _ = tx.send(Internal::Catalog { upload });
        });
    }

    /// Looks for sessions made, changed or deleted on disk since this process last sent the catalog it holds.
    fn check_catalog(&mut self) {
        if !self.active() || self.catalog_busy || self.catalog.is_none() {
            return;
        }
        self.catalog_busy = true;
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let entries = super::catalog::list().await;
            let _ = tx.send(Internal::CatalogListed { entries });
        });
    }

    /// Waits for the relay's answer to a catalog upload or update.
    fn await_catalog(
        &self,
        sync_id: String,
        entries: Vec<CatalogEntry>,
        removed: Option<Vec<String>>,
        outcome: oneshot::Receiver<CatalogOutcome>,
    ) {
        let tx = self.internal_tx.clone();
        let activation = self.activations;
        tokio::task::spawn_local(async move {
            let outcome = outcome.await.unwrap_or(CatalogOutcome::Failed);
            let _ = tx.send(Internal::CatalogSent {
                activation,
                sync_id,
                entries,
                removed,
                outcome,
            });
        });
    }

    /// Sessions mirrored here follow the projects the catalog puts them in.
    fn follow_projects(&mut self) {
        for (session_id, mirror) in &mut self.mirrors {
            if let Some(project) = self.project_of.get(session_id) {
                mirror.desired.project_path = Some(project.clone());
            }
        }
    }

    fn deactivate(&mut self) {
        self.link = None;
        self.link_rx = None;
        self.catalog = None;
        self.catalog_wanted = false;
        self.observer.set_live(false);
        self.observer.viewer().set_link(None, None);
        self.watched.clear();
        self.handled.clear();
        for (session_id, mirror) in &mut self.mirrors {
            self.observer.set_shared(session_id, false);
            mirror.requested = false;
            mirror.registered = false;
            mirror.backfill_pending = false;
            mirror.sent = SessionFields::default();
            mirror.resend_at = None;
            mirror.resync_at = None;
            mirror.stalled_since = None;
            mirror.sent_commands = None;
            mirror.remote_running = None;
            mirror.queue.clear();
            // Nobody can answer from elsewhere now: the front end's own answer (if it was asked) still counts.
            if let Some(permission) = mirror.permission.as_mut() {
                permission.remote = None;
            }
            let _ = mirror.transcript.take_dirty();
        }
        if self.credentials.is_some() {
            self.report("connecting");
        }
    }

    /// The link ended on its own (it could not open its connection, or lost it for good). The credentials file and the
    /// setting did not change, so nothing would start another: the next settings check starts from nothing, as at
    /// launch.
    fn on_link_closed(&mut self) {
        self.deactivate();
        self.credentials = None;
        self.seen = None;
    }

    fn send(&self, message: ToRelay) {
        if let Some(link) = &self.link {
            link.send(message);
        }
    }

    fn active(&self) -> bool {
        self.link.is_some()
    }

    /// Creates the session's mirror on the relay. History follows once it is registered.
    fn register(&mut self, session_id: &str) {
        if !self.active() {
            return;
        }
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        if mirror.requested {
            return;
        }
        mirror.requested = true;
        mirror.backfill_pending = mirror.loaded;
        if mirror.desired.title.is_none() {
            mirror.desired.title = Some(String::new());
        }
        // The project the last catalog put it in; a new session's is guessed by the relay until the next catalog.
        if mirror.desired.project_path.is_none() {
            mirror.desired.project_path = self.project_of.get(session_id).cloned();
        }
        let mut fields = mirror.desired.clone();
        if fields.title.as_deref() == Some("") {
            fields.title = None;
        }
        mirror.sent = fields.clone();
        let cwd = mirror.cwd.clone();
        self.send(ToRelay::UpsertSession {
            session_id: session_id.to_string(),
            fields: Box::new(fields),
        });
        let tx = self.internal_tx.clone();
        let id = session_id.to_string();
        tokio::task::spawn_local(async move {
            if let Some(branch) = git_branch(cwd).await {
                let _ = tx.send(Internal::Fields {
                    session_id: id,
                    fields: SessionFields {
                        git_branch: Some(branch),
                        ..SessionFields::default()
                    },
                    real_title: false,
                });
            }
        });
    }

    /// Titles, models and efforts from the agent's roster (titles of resumed sessions come from disk).
    fn fetch_roster(&self) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let tx = self.internal_tx.clone();
        let wanted: HashSet<String> = self.mirrors.keys().cloned().collect();
        tokio::task::spawn_local(async move {
            for entry in agent.build_roster().await {
                if !wanted.contains(&entry.session_id) || !entry.resident {
                    continue;
                }
                let real_title = entry.title.as_deref().is_some_and(|t| !t.trim().is_empty());
                let _ = tx.send(Internal::Fields {
                    session_id: entry.session_id,
                    fields: SessionFields {
                        title: entry.title.filter(|t| !t.trim().is_empty()),
                        model: entry.model_id,
                        effort: entry
                            .reasoning_effort
                            .and_then(|e| serde_json::to_value(e).ok())
                            .and_then(|v| v.as_str().map(str::to_owned)),
                        ..SessionFields::default()
                    },
                    real_title,
                });
            }
        });
    }

    fn on_observed(&mut self, observed: Observed) {
        match observed {
            Observed::SessionOpened {
                session_id,
                cwd,
                loaded,
            } => {
                let prefix = self.prefix();
                let mirror = self
                    .mirrors
                    .entry(session_id.clone())
                    .or_insert_with(|| Mirror::new(cwd, &prefix));
                mirror.loaded |= loaded;
                // The person opened here a session the bridge was running for someone else: it is theirs now.
                mirror.adopted = false;
                mirror.idle_since = None;
                if loaded && self.active() {
                    self.register(&session_id);
                    self.fetch_roster();
                }
            }
            Observed::PromptSent {
                session_id,
                prompt_id,
                text,
                attachments,
            } => {
                let prefix = self.prefix();
                let active = self.active();
                let cwd = self
                    .agent
                    .upgrade()
                    .and_then(|agent| {
                        agent.resident_handle(&acp::SessionId::new(session_id.as_str()))
                    })
                    .map(|handle| handle.info.cwd.clone())
                    .unwrap_or_default();
                let mirror = self
                    .mirrors
                    .entry(session_id.clone())
                    .or_insert_with(|| Mirror::new(cwd, &prefix));
                mirror.had_prompt = true;
                mirror.turn_running = true;
                mirror.live_prompt_id = prompt_id;
                mirror.local_prompts = mirror.local_prompts.saturating_add(1);
                mirror.set_status(SessionStatus::Running);
                mirror.title_from_prompt(&text);
                if active {
                    mirror.transcript.user_prompt(
                        &text,
                        "local",
                        None,
                        None,
                        now_ms(),
                        attachments,
                    );
                    mirror.boundary = true;
                    self.register(&session_id);
                    self.upload_prompt_images(&session_id);
                }
            }
            // Its turn ends with the agent's own signals; `settle_turns` ends it if those named another prompt.
            Observed::PromptReturned { session_id } => {
                if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                    mirror.local_prompts = mirror.local_prompts.saturating_sub(1);
                }
            }
            Observed::SessionClosed { session_id } => {
                self.observer.set_shared(&session_id, false);
                if let Some(mirror) = self.mirrors.remove(&session_id)
                    && mirror.requested
                {
                    self.send(ToRelay::CloseSession { session_id });
                }
            }
            Observed::Outgoing { method, params } => self.on_outgoing(&method, &params),
            Observed::Permission(ask) => self.on_permission(*ask),
            Observed::Question(ask) => self.on_question(*ask),
        }
    }

    /// A permission request from a mirrored or adopted session: offered on the relay to every device, while the front
    /// end (for a session it shows) asks on the computer too. The first answer goes to the agent.
    fn on_permission(&mut self, ask: PermissionAsk) {
        let PermissionAsk {
            session_id,
            request,
            reply,
            front_end,
        } = ask;
        let registered = self.mirrors.get(&session_id).is_some_and(|m| m.registered);
        if !self.active() || !registered {
            // Nobody else can answer: the front end decides, or (an adopted session) the request is turned down.
            tokio::task::spawn_local(async move {
                let answer = match front_end {
                    Some(front_end) => front_end.await.unwrap_or_else(|_| Ok(cancelled())),
                    None => Ok(cancelled()),
                };
                let _ = reply.send(answer);
            });
            return;
        }
        self.interactions += 1;
        let pending = pending_interaction(&request, self.interactions);
        let id = pending.id.clone();
        let (remote_tx, remote_rx) = oneshot::channel::<String>();
        if let Some(mirror) = self.mirrors.get_mut(&session_id) {
            mirror.permission = Some(PendingPermission {
                id: id.clone(),
                tool_call_id: request.tool_call.tool_call_id.to_string(),
                remote: Some(remote_tx),
                visible: front_end.is_some(),
            });
            mirror.set_status(SessionStatus::Waiting);
        }
        self.send(ToRelay::SetPending {
            session_id: session_id.clone(),
            pending: Some(pending),
        });
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let by_remote = first_answer(
                reply,
                front_end,
                remote_rx,
                |option| selected(&option),
                cancelled,
            )
            .await;
            let _ = tx.send(Internal::PermissionSettled {
                session_id,
                id,
                by_remote,
            });
        });
    }

    /// The agent's questions in a mirrored or adopted session: offered on the relay to every device (a pending request
    /// of kind `question`), while the front end (for a session it shows) asks on the computer too. The first answer
    /// goes to the agent; a session nobody can answer for here or elsewhere hears that the person skipped.
    fn on_question(&mut self, ask: QuestionAsk) {
        let QuestionAsk {
            session_id,
            params,
            reply,
            front_end,
        } = ask;
        let registered = self.mirrors.get(&session_id).is_some_and(|m| m.registered);
        self.interactions += 1;
        let request = questions::question_request(&params, self.interactions);
        let (true, true, Some(request)) = (self.active(), registered, request) else {
            tokio::task::spawn_local(async move {
                let answer = match front_end {
                    Some(front_end) => front_end
                        .await
                        .unwrap_or_else(|_| question_response(questions::skipped())),
                    None => question_response(questions::skipped()),
                };
                let _ = reply.send(answer);
            });
            return;
        };
        let questions::QuestionRequest {
            tool_call_id,
            pending,
            asked,
        } = request;
        let id = pending.id.clone();
        let (remote_tx, remote_rx) = oneshot::channel::<String>();
        if let Some(mirror) = self.mirrors.get_mut(&session_id) {
            mirror.permission = Some(PendingPermission {
                id: id.clone(),
                tool_call_id,
                remote: Some(remote_tx),
                visible: front_end.is_some(),
            });
            mirror.set_status(SessionStatus::Waiting);
        }
        self.send(ToRelay::SetPending {
            session_id: session_id.clone(),
            pending: Some(pending),
        });
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let by_remote = first_answer(
                reply,
                front_end,
                remote_rx,
                |text| question_ext_response(questions::response_for_relay_answer(&text, &asked)),
                || question_ext_response(questions::skipped()),
            )
            .await;
            let _ = tx.send(Internal::PermissionSettled {
                session_id,
                id,
                by_remote,
            });
        });
    }

    fn on_outgoing(&mut self, method: &str, params: &Value) {
        if method == super::PROMPT_COMPLETE_METHOD {
            self.on_prompt_complete(params);
            return;
        }
        if !self.active() {
            return;
        }
        if method == crate::agent::roster::SESSIONS_CHANGED_METHOD {
            self.on_roster_changed(params);
            return;
        }
        let Some(session_id) = params.get("sessionId").and_then(Value::as_str) else {
            return;
        };
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        let update_kind = params
            .get("update")
            .and_then(|u| u.get("sessionUpdate"))
            .and_then(Value::as_str)
            .unwrap_or("");
        if update_kind == "available_commands_update" {
            let commands = params
                .get("update")
                .and_then(|u| u.get("availableCommands"))
                .and_then(Value::as_array)
                .map(|commands| slash_commands(commands))
                .unwrap_or_default();
            mirror.commands = Some(commands);
            return;
        }
        let activity = matches!(
            update_kind,
            "agent_message_chunk" | "agent_thought_chunk" | "tool_call" | "tool_call_update"
        );
        if activity && !mirror.turn_running {
            // A turn the front end did not start (a background task finishing, a scheduled prompt), unless nothing runs
            // in the session: then these are the last updates of a turn that is over (a stopped tool call's end).
            let turn = agent_turn(&self.agent, session_id);
            if mirror.local_prompts > 0 || turn != Some(None) {
                mirror.turn_running = true;
                if let Some(Some(prompt_id)) = turn {
                    mirror.live_prompt_id = Some(prompt_id);
                }
                mirror.set_status(SessionStatus::Running);
                if !mirror.requested && mirror.worth_mirroring() {
                    let id = session_id.to_string();
                    self.register(&id);
                }
            }
        }
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        if !mirror.requested {
            return;
        }
        let (signals, boundary) = mirror.transcript.apply(method, params, now_ms());
        mirror.boundary |= boundary;
        let mut finished_remote = None;
        let mut turn_done = false;
        for signal in signals {
            match signal {
                Signal::Plan(plan) => mirror.desired.plan = Some(plan),
                Signal::Title(title) => {
                    mirror.has_real_title = true;
                    mirror.desired.title = Some(title);
                }
                Signal::Model(model) => mirror.desired.model = Some(model),
                Signal::NeedsInput => mirror.set_status(SessionStatus::Waiting),
                Signal::InputResolved => {
                    if mirror.turn_running {
                        mirror.set_status(SessionStatus::Running);
                    }
                }
                Signal::TurnCompleted {
                    prompt_id,
                    stop_reason,
                } => {
                    // The end of an earlier turn (its `prompt_complete` already ended it, and the next one started).
                    if let (Some(ended), Some(live)) =
                        (prompt_id.as_deref(), mirror.live_prompt_id.as_deref())
                        && ended != live
                    {
                        continue;
                    }
                    if !mirror.turn_running {
                        continue;
                    }
                    mirror.turn_running = false;
                    mirror.live_prompt_id = None;
                    mirror.set_status(SessionStatus::Idle);
                    mirror.boundary = true;
                    turn_done = true;
                    if let Some(command_id) = mirror.remote_running.take() {
                        finished_remote = Some((command_id, stop_reason));
                    }
                }
            }
        }
        let id = session_id.to_string();
        if let Some((command_id, _)) = finished_remote {
            self.complete(&command_id, CommandOutcome::Done, None, None);
        }
        if turn_done {
            self.refresh_usage(&id);
            self.run_next(&id);
        }
    }

    /// `x.ai/session/prompt_complete`: a turn ended. Seen even while signed out, so turn state is right at sign-in.
    fn on_prompt_complete(&mut self, params: &Value) {
        let Some(session_id) = params.get("sessionId").and_then(Value::as_str) else {
            return;
        };
        let prompt_id = params.get("promptId").and_then(Value::as_str);
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        if !mirror.turn_running {
            return;
        }
        if let (Some(ended), Some(live)) = (prompt_id, mirror.live_prompt_id.as_deref())
            && ended != live
        {
            return;
        }
        let id = session_id.to_string();
        self.end_turn(&id);
    }

    /// The session's turn is over: idle for every device, the remote prompt that ran it done, the next one waiting
    /// starts.
    fn end_turn(&mut self, session_id: &str) {
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        mirror.turn_running = false;
        mirror.live_prompt_id = None;
        mirror.stalled_since = None;
        mirror.set_status(SessionStatus::Idle);
        mirror.boundary = true;
        if let Some(command_id) = mirror.remote_running.take() {
            self.complete(&command_id, CommandOutcome::Done, None, None);
        }
        if self.active() {
            self.refresh_usage(session_id);
            self.run_next(session_id);
        }
    }

    /// Ends a turn a mirror still shows once nothing runs in the session: no prompt call from the front end or from
    /// another device is out, and the agent runs no turn. The usual end (`prompt_complete`, the turn's own
    /// `turn_completed`) can name another prompt than the mirror waits for, when a queued prompt left the queue unrun
    /// or joined the running turn; the session would show as working everywhere else until its next turn, and prompts
    /// sent from other devices would wait behind it.
    fn settle_turns(&mut self) {
        if !self.active() {
            return;
        }
        let now = Instant::now();
        let mut over = Vec::new();
        for (session_id, mirror) in &mut self.mirrors {
            let shows_turn =
                mirror.turn_running || mirror.desired.status == Some(SessionStatus::Running);
            let stalled = shows_turn
                && mirror.registered
                && !mirror.opening
                && mirror.local_prompts == 0
                && mirror.remote_running.is_none()
                && mirror.permission.is_none()
                && agent_turn(&self.agent, session_id) == Some(None);
            if !stalled {
                mirror.stalled_since = None;
                continue;
            }
            let since = *mirror.stalled_since.get_or_insert(now);
            if now.duration_since(since) >= TURN_END_GRACE {
                over.push(session_id.clone());
            }
        }
        for session_id in over {
            tracing::debug!(%session_id, "remote control: ending a turn that is over");
            self.end_turn(&session_id);
        }
    }

    fn on_roster_changed(&mut self, params: &Value) {
        if let Some(upserted) = params.get("upserted").and_then(Value::as_array) {
            for entry in upserted {
                let Some(id) = entry.get("sessionId").and_then(Value::as_str) else {
                    continue;
                };
                let Some(mirror) = self.mirrors.get_mut(id) else {
                    continue;
                };
                if let Some(title) = entry
                    .get("title")
                    .and_then(Value::as_str)
                    .filter(|t| !t.trim().is_empty())
                {
                    mirror.has_real_title = true;
                    mirror.desired.title = Some(title.to_string());
                }
                if let Some(model) = entry.get("modelId").and_then(Value::as_str) {
                    mirror.desired.model = Some(model.to_string());
                }
                if let Some(effort) = entry.get("reasoningEffort").and_then(Value::as_str) {
                    mirror.desired.effort = Some(effort.to_string());
                }
                if let Some(cwd) = entry
                    .get("cwd")
                    .and_then(Value::as_str)
                    .filter(|c| !c.is_empty())
                {
                    mirror.desired.cwd = Some(cwd.to_string());
                }
                if let Some(status) = entry
                    .get("activity")
                    .and_then(Value::as_str)
                    .and_then(status_from_activity)
                {
                    // A remote prompt waiting for its turn keeps the session busy, and so does a turn the agent runs
                    // (a queued prompt that started as the row's turn ended).
                    let busy = mirror.remote_running.is_some()
                        || matches!(agent_turn(&self.agent, id), Some(Some(_)));
                    if !(status == SessionStatus::Idle && busy) {
                        mirror.set_status(status);
                    }
                }
            }
        }
        if let Some(removed) = params.get("removed").and_then(Value::as_array) {
            for id in removed.iter().filter_map(Value::as_str) {
                if let Some(mirror) = self.mirrors.get_mut(id)
                    && mirror.requested
                {
                    mirror.requested = false;
                    mirror.registered = false;
                    let session_id = id.to_string();
                    self.send(ToRelay::CloseSession { session_id });
                }
            }
        }
    }

    fn on_relay(&mut self, message: FromRelay) {
        match message {
            FromRelay::State(LinkState::Connected) => {
                if self.reported != Some("connected") {
                    self.observer.viewer().watch_again();
                }
                self.report("connected");
            }
            FromRelay::State(LinkState::Connecting) => self.report("connecting"),
            FromRelay::Query { id, result } => {
                let viewer = self.observer.viewer().clone();
                viewer.on_query(id, result.map_err(|e| e.to_string()));
            }
            FromRelay::Registered { session_id, .. } => {
                let Some(mirror) = self.mirrors.get_mut(&session_id) else {
                    return;
                };
                // Every upsert answers with the row; the history is read once, when the row first comes back (field
                // updates go out while it is being read).
                let backfill = mirror.backfill_pending && !mirror.registered;
                mirror.registered = true;
                let knows_commands = mirror.commands.is_some();
                self.observer.set_shared(&session_id, true);
                if !knows_commands {
                    self.fetch_commands(&session_id);
                }
                // An adopted session's prompt waited for its mirror; it starts before the backfill reads the
                // transcript, so the backfill leaves it out.
                self.run_next(&session_id);
                if backfill {
                    self.backfill(&session_id);
                }
            }
            FromRelay::Inbox(inbox) => {
                let now = Instant::now();
                self.watched.clear();
                for view in inbox.views {
                    let ahead = (view.until - inbox.server_time).max(0.0);
                    self.watched
                        .insert(view.session_id, now + Duration::from_millis(ahead as u64));
                }
                if let Some(hosted) = inbox.hosted {
                    self.release_taken(&hosted.into_iter().collect());
                }
                // The crok that kept this computer's sessions listed is gone, or someone pressed Refresh: list them at
                // once rather than at the next regular offer. Refresh asks the holder too (the relay grants whichever
                // crok here asks first).
                self.catalog_wanted = inbox.catalog_wanted;
                if self.catalog_wanted {
                    self.offer_catalog();
                }
                // A command the relay no longer has waiting never comes back: nothing to remember of it.
                let waiting: HashSet<&str> = inbox.commands.iter().map(|c| c.id.as_str()).collect();
                self.handled.retain(|id| waiting.contains(id.as_str()));
                for command in inbox.commands {
                    // A kind of command this crok does not know (a newer relay): another crok may.
                    if command.kind == CommandType::Unknown
                        || !self.handled.insert(command.id.clone())
                    {
                        continue;
                    }
                    // A transcript to read from disk needs no mirror here: any crok on this computer can serve it.
                    // A git read does neither: it runs in the session's folder. A prompt for a session nobody runs
                    // opens the session first.
                    let standalone =
                        matches!(command.kind, CommandType::History | CommandType::Git);
                    let resident = agent_turn(&self.agent, &command.session_id).is_some();
                    let adopt = (command.adopt
                        && adoptable(self.mirrors.get(&command.session_id), resident))
                        || command.kind == CommandType::Create;
                    if !standalone
                        && !adopt
                        && !self
                            .mirrors
                            .get(&command.session_id)
                            .is_some_and(|m| m.registered)
                    {
                        self.handled.remove(&command.id);
                        continue;
                    }
                    let (reply, claimed) = oneshot::channel();
                    self.send(ToRelay::Claim {
                        command_id: command.id.clone(),
                        reply,
                    });
                    let tx = self.internal_tx.clone();
                    tokio::task::spawn_local(async move {
                        let outcome = claimed.await.unwrap_or(ClaimOutcome::Failed);
                        let _ = tx.send(Internal::Claimed { command, outcome });
                    });
                }
            }
            FromRelay::FieldsLost { session_id } => {
                if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                    mirror
                        .resend_at
                        .get_or_insert_with(|| Instant::now() + RESEND_DELAY);
                }
            }
            FromRelay::EventsLost { session_id } => {
                if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                    mirror.events_lost(Instant::now());
                }
            }
            FromRelay::SignedOut => {
                self.deactivate();
                self.credentials = None;
                self.seen = None;
                self.report("off");
            }
        }
    }

    fn on_internal(&mut self, internal: Internal) {
        match internal {
            Internal::Fields {
                session_id,
                fields,
                real_title,
            } => {
                if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                    if real_title {
                        mirror.has_real_title = true;
                    } else if mirror.has_real_title {
                        let mut fields = fields;
                        fields.title = None;
                        mirror.desired.merge(fields);
                        return;
                    }
                    mirror.desired.merge(fields);
                }
            }
            Internal::Backfilled {
                session_id,
                events,
                preview,
                read,
            } => {
                let Some(mirror) = self.mirrors.get_mut(&session_id) else {
                    return;
                };
                if !mirror.backfill_pending {
                    return;
                }
                mirror.backfill_pending = false;
                if let Some((kind, text)) = preview {
                    mirror.desired.preview = Some(text);
                    mirror.desired.preview_kind = Some(kind);
                }
                mirror.boundary = true;
                self.send(ToRelay::PushEvents {
                    session_id: session_id.clone(),
                    events,
                    replace: true,
                });
                self.upload_read_images(read, session_id.clone(), PatchTarget::Session(session_id));
            }
            Internal::Uploaded {
                session_id,
                mut keys,
                uploaded,
            } => {
                let Some(mirror) = self.mirrors.get_mut(&session_id) else {
                    return;
                };
                for image in &uploaded {
                    mirror.transcript.set_upload(image);
                    if let Some(at) = keys.iter().position(|key| *key == image.key) {
                        keys.swap_remove(at);
                    }
                }
                // The ones that could not go: their items keep the name without a preview.
                for key in &keys {
                    mirror.transcript.upload_done(key);
                }
                mirror.boundary = true;
            }
            Internal::Claimed { command, outcome } => match outcome {
                ClaimOutcome::Claimed => self.execute(command),
                ClaimOutcome::Taken => {}
                // The relay may still have it waiting: the next inbox that lists it is a new chance to claim it.
                ClaimOutcome::Failed => {
                    self.handled.remove(&command.id);
                }
            },
            Internal::Complete { command_id, result } => {
                self.complete(&command_id, CommandOutcome::Done, Some(result), None);
            }
            Internal::GitRan {
                command_id,
                session_id,
                branch,
                result,
            } => {
                self.complete(&command_id, CommandOutcome::Done, Some(result), None);
                // A branch switch made from another device reaches the relay for viewers only when this process
                // mirrors the session; a catalog row is not claimed by reading its repository.
                if let Some(branch) = branch {
                    if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                        mirror.desired.git_branch = Some(branch.clone());
                        self.send(ToRelay::UpsertSession {
                            session_id,
                            fields: Box::new(SessionFields {
                                git_branch: Some(branch),
                                ..SessionFields::default()
                            }),
                        });
                    } else {
                        // The session is only listed from disk here: another process may run it, so update its row
                        // without claiming the session.
                        self.send(ToRelay::SetBranch { session_id, branch });
                    }
                }
            }
            Internal::Catalog { upload } => {
                self.catalog_busy = false;
                let Some((sync_id, mut entries)) = upload else {
                    return;
                };
                if let Some(agent) = self.agent.upgrade() {
                    ModelKeys::of(&agent).rename(&mut entries);
                }
                self.project_of = entries
                    .iter()
                    .map(|e| (e.session_id.clone(), e.project_path.clone()))
                    .collect();
                self.follow_projects();
                self.catalog_busy = true;
                let (reply, outcome) = oneshot::channel();
                self.send(ToRelay::Catalog {
                    sync_id: sync_id.clone(),
                    entries: entries.clone(),
                    reply,
                });
                self.await_catalog(sync_id, entries, None, outcome);
            }
            Internal::CatalogListed { entries } => {
                let (Some(hold), Some(mut entries)) = (self.catalog.as_ref(), entries) else {
                    self.catalog_busy = false;
                    return;
                };
                // Named as when they were sent, so only real changes go out.
                if let Some(agent) = self.agent.upgrade() {
                    ModelKeys::of(&agent).rename(&mut entries);
                }
                let (changed, removed) = catalog_changes(&hold.sent, &entries);
                if changed.is_empty() && removed.is_empty() {
                    self.catalog_busy = false;
                    return;
                }
                let sync_id = hold.sync_id.clone();
                for entry in &changed {
                    self.project_of
                        .insert(entry.session_id.clone(), entry.project_path.clone());
                }
                for id in &removed {
                    self.project_of.remove(id);
                }
                self.follow_projects();
                let (reply, outcome) = oneshot::channel();
                self.send(ToRelay::CatalogUpdate {
                    sync_id: sync_id.clone(),
                    entries: changed.clone(),
                    removed: removed.clone(),
                    reply,
                });
                self.await_catalog(sync_id, changed, Some(removed), outcome);
            }
            Internal::CatalogSent {
                activation,
                sync_id,
                entries,
                removed,
                outcome,
            } => {
                self.catalog_busy = false;
                if activation != self.activations {
                    return;
                }
                match (outcome, removed) {
                    (CatalogOutcome::Done, None) => {
                        self.catalog = Some(CatalogHold {
                            sync_id,
                            sent: entries
                                .into_iter()
                                .map(|e| (e.session_id.clone(), e))
                                .collect(),
                        });
                    }
                    (CatalogOutcome::Done, Some(removed)) => {
                        if let Some(hold) = self.catalog.as_mut().filter(|h| h.sync_id == sync_id) {
                            for id in removed {
                                hold.sent.remove(&id);
                            }
                            for entry in entries {
                                hold.sent.insert(entry.session_id.clone(), entry);
                            }
                        }
                    }
                    // The same changes go again at the next check.
                    (CatalogOutcome::Failed, Some(_)) => {}
                    // Another process holds the catalog now (or the relay takes no updates): it lists the sessions.
                    _ => self.catalog = None,
                }
            }
            Internal::History {
                command_id,
                session_id,
                session_doc_id,
                events,
                preview,
                read,
            } => {
                self.send(ToRelay::PushHistory {
                    session_doc_id: session_doc_id.clone(),
                    command_id,
                    events,
                    preview,
                });
                self.upload_read_images(read, session_id, PatchTarget::Doc(session_doc_id));
            }
            Internal::Opened { session_id, error } => self.on_opened(session_id, error),
            Internal::Created { command, result } => self.on_created(command, result),
            Internal::Bound {
                session_id,
                command,
                error,
            } => self.on_bound(session_id, command, error),
            Internal::ConfigApplied {
                session_id,
                command_id,
                result,
            } => self.on_config_applied(session_id, command_id, result),
            Internal::Commands {
                session_id,
                commands,
            } => {
                if let Some(mirror) = self.mirrors.get_mut(&session_id)
                    && mirror.commands.is_none()
                {
                    mirror.commands = Some(commands);
                }
            }
            Internal::PermissionSettled {
                session_id,
                id,
                by_remote,
            } => {
                let Some(mirror) = self.mirrors.get_mut(&session_id) else {
                    return;
                };
                if mirror.permission.as_ref().map(|p| p.id.as_str()) != Some(id.as_str()) {
                    return;
                }
                let Some(permission) = mirror.permission.take() else {
                    return;
                };
                if mirror.turn_running {
                    mirror.set_status(SessionStatus::Running);
                }
                self.send(ToRelay::SetPending {
                    session_id: session_id.clone(),
                    pending: None,
                });
                if by_remote && permission.visible {
                    // Answered on another device: the front end drops the prompt it still shows.
                    self.tell_front_end(
                        PERMISSION_RESOLVED_METHOD,
                        json!({ "sessionId": session_id, "toolCallId": permission.tool_call_id }),
                    );
                }
            }
            Internal::PromptReturned {
                session_id,
                command_id,
                error,
            } => {
                let Some(mirror) = self.mirrors.get_mut(&session_id) else {
                    return;
                };
                if mirror.remote_running.as_deref() != Some(command_id.as_str()) {
                    return;
                }
                // The turn ended without the usual turn-completed update (rejected, or failed early).
                mirror.remote_running = None;
                mirror.turn_running = false;
                mirror.set_status(SessionStatus::Idle);
                mirror.boundary = true;
                if let Some(error) = &error {
                    mirror
                        .transcript
                        .notice(EventKind::Error, error, Some("failed"), now_ms());
                }
                let outcome = if error.is_some() {
                    CommandOutcome::Failed
                } else {
                    CommandOutcome::Done
                };
                self.complete(&command_id, outcome, None, error);
                self.run_next(&session_id);
            }
        }
    }

    fn complete(
        &self,
        command_id: &str,
        outcome: CommandOutcome,
        result: Option<Value>,
        error: Option<String>,
    ) {
        self.send(ToRelay::Complete {
            command_id: command_id.to_string(),
            outcome,
            result,
            error,
        });
    }

    fn execute(&mut self, command: InboxCommand) {
        if command.kind == CommandType::History {
            self.read_history(command);
            return;
        }
        if command.kind == CommandType::Git {
            self.run_git(command);
            return;
        }
        if command.kind == CommandType::Create {
            self.create(command);
            return;
        }
        let session_id = command.session_id.clone();
        let resident = agent_turn(&self.agent, &session_id).is_some();
        if command.adopt && adoptable(self.mirrors.get(&session_id), resident) {
            self.adopt(command);
            return;
        }
        let Some(mirror) = self.mirrors.get_mut(&session_id) else {
            self.complete(
                &command.id,
                CommandOutcome::Failed,
                None,
                Some("This session is no longer open on the computer.".into()),
            );
            return;
        };
        match command.kind {
            CommandType::Prompt => {
                if mirror.turn_running
                    || mirror.remote_running.is_some()
                    || mirror.opening
                    || !mirror.registered
                {
                    // Delivered and waiting: it runs when the current turn ends (or the session is open).
                    mirror.queue.push_back(command);
                } else {
                    self.start_prompt(command);
                }
            }
            CommandType::A2uiAction => {
                let mut prompt_cmd = command;
                let raw = prompt_cmd.text.clone().unwrap_or_default();
                let formatted =
                    serde_json::from_str::<crate::extensions::a2ui::A2uiActionRequest>(&raw)
                        .map(|req| crate::extensions::a2ui::format_a2ui_action_prompt(&req))
                        .unwrap_or_else(|_| format!("[A2UI Action]\n```json\n{raw}\n```"));
                prompt_cmd.kind = CommandType::Prompt;
                prompt_cmd.text = Some(formatted);
                if mirror.turn_running
                    || mirror.remote_running.is_some()
                    || mirror.opening
                    || !mirror.registered
                {
                    mirror.queue.push_back(prompt_cmd);
                } else {
                    self.start_prompt(prompt_cmd);
                }
            }
            CommandType::Config => {
                if mirror.opening || !mirror.registered {
                    mirror.queue.push_back(command);
                } else {
                    self.apply_config(command);
                }
            }
            CommandType::Answer => {
                let answers_this = mirror
                    .permission
                    .as_ref()
                    .is_some_and(|p| command.interaction_id.as_deref() == Some(p.id.as_str()));
                let remote = answers_this
                    .then(|| mirror.permission.as_mut().and_then(|p| p.remote.take()))
                    .flatten();
                match remote {
                    Some(remote) => {
                        let _ = remote.send(command.text.clone().unwrap_or_default());
                        self.complete(&command.id, CommandOutcome::Done, None, None);
                    }
                    None => self.complete(
                        &command.id,
                        CommandOutcome::Failed,
                        None,
                        Some("That request was already answered.".into()),
                    ),
                }
            }
            CommandType::Cancel => {
                let dropped: Vec<String> = mirror.queue.drain(..).map(|c| c.id).collect();
                for id in dropped {
                    self.complete(
                        &id,
                        CommandOutcome::Failed,
                        None,
                        Some("Stopped before it ran.".into()),
                    );
                }
                if let Some(agent) = self.agent.upgrade() {
                    let sid = session_id.clone();
                    tokio::task::spawn_local(async move {
                        let _ = agent.cancel(acp::CancelNotification::new(sid)).await;
                    });
                }
                self.complete(&command.id, CommandOutcome::Done, None, None);
            }
            CommandType::Info => {
                let Some(agent) = self.agent.upgrade() else {
                    return;
                };
                let fields = mirror.desired.clone();
                let cwd = mirror.cwd.clone();
                let command_id = command.id.clone();
                let tx = self.internal_tx.clone();
                tokio::task::spawn_local(async move {
                    let info = ext_json(
                        &agent,
                        "x.ai/session/info",
                        json!({ "sessionId": session_id }),
                    )
                    .await;
                    let usage = ext_json(
                        &agent,
                        "x.ai/session/usage",
                        json!({ "sessionId": session_id }),
                    )
                    .await;
                    let result =
                        info_result(&session_id, &cwd, &fields, info.as_ref(), usage.as_ref());
                    let _ = tx.send(Internal::Complete { command_id, result });
                });
            }
            CommandType::History
            | CommandType::Create
            | CommandType::Git
            | CommandType::Unknown => {}
        }
    }

    /// A front end's git request, run in the session's folder. It needs no mirror: any crok on this computer can
    /// read the repository, and a branch change runs only when the person asked for one.
    fn run_git(&self, command: InboxCommand) {
        let command_id = command.id.clone();
        let session_id = command.session_id.clone();
        let cwd = command.cwd.clone().unwrap_or_default();
        let request = command
            .text
            .as_deref()
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
            .unwrap_or(Value::Null);
        let changes_branch = matches!(
            request.get("op").and_then(Value::as_str),
            Some("switch" | "create")
        );
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let result = super::git::handle(&cwd, request).await;
            let branch = changes_branch
                .then(|| {
                    result
                        .get("branch")
                        .and_then(Value::as_str)
                        .map(str::to_owned)
                })
                .flatten();
            let _ = tx.send(Internal::GitRan {
                command_id,
                session_id,
                branch,
                result,
            });
        });
    }

    /// A new session asked for from another device: open it here, hidden from the front end, then give the relay its id.
    fn create(&mut self, command: InboxCommand) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let observer = self.observer.clone();
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let cwd = command.cwd.clone().unwrap_or_default();
            let folder = std::path::PathBuf::from(&cwd);
            let result = if cwd.is_empty() || !folder.is_absolute() {
                Err("The folder is unknown.".to_string())
            } else if !folder.is_dir() {
                Err(format!("{cwd} is not a folder on this computer."))
            } else {
                match agent.new_session(acp::NewSessionRequest::new(folder)).await {
                    Ok(response) => {
                        let session_id = response.session_id.to_string();
                        observer.hide(&session_id);
                        // The model and thinking level picked where the session was started apply before its first
                        // prompt, as if they had been chosen here.
                        match apply_start_setup(
                            &agent,
                            &session_id,
                            command.model.as_deref(),
                            command.effort.as_deref(),
                        )
                        .await
                        {
                            Ok(()) => Ok(session_id),
                            Err(error) => {
                                let _ = agent
                                    .close_session(acp::CloseSessionRequest::new(
                                        session_id.clone(),
                                    ))
                                    .await;
                                Err(format!(
                                    "The computer could not set its model or thinking level: {error}"
                                ))
                            }
                        }
                    }
                    Err(error) => Err(error.message.to_string()),
                }
            };
            let _ = tx.send(Internal::Created { command, result });
        });
    }

    fn on_created(&mut self, command: InboxCommand, result: Result<String, String>) {
        let session_id = match result {
            Ok(session_id) => session_id,
            Err(error) => {
                tracing::warn!(%error, "remote control: cannot start a session asked for from another device");
                self.complete(
                    &command.id,
                    CommandOutcome::Failed,
                    None,
                    Some(format!(
                        "The computer could not start this session: {error}"
                    )),
                );
                return;
            }
        };
        tracing::info!(%session_id, "remote control: started a session asked for from another device");
        let prefix = self.prefix();
        let mut mirror = Mirror::new(command.cwd.clone().unwrap_or_default(), &prefix);
        mirror.adopted = true;
        mirror.opening = true;
        mirror.had_prompt = true;
        self.mirrors.insert(session_id.clone(), mirror);
        let (reply, bound) = oneshot::channel();
        self.send(ToRelay::BindSession {
            session_doc_id: command.session_doc_id.clone(),
            session_id: session_id.clone(),
            reply,
        });
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let error = match bound.await {
                Ok(Ok(())) => None,
                Ok(Err(error)) => Some(error),
                Err(_) => Some("The relay connection closed.".to_string()),
            };
            let _ = tx.send(Internal::Bound {
                session_id,
                command,
                error,
            });
        });
    }

    fn on_bound(&mut self, session_id: String, mut command: InboxCommand, error: Option<String>) {
        if let Some(error) = error {
            self.complete(&command.id, CommandOutcome::Failed, None, Some(error));
            self.release(&session_id, false);
            return;
        }
        let Some(mirror) = self.mirrors.get_mut(&session_id) else {
            return;
        };
        mirror.opening = false;
        // The command still names the relay's placeholder id.
        command.session_id = session_id.clone();
        // A first prompt may be photos and files alone.
        if command
            .text
            .as_deref()
            .is_some_and(|t| !t.trim().is_empty())
            || !command.attachments.is_empty()
        {
            // Its first prompt runs once the mirror is registered.
            mirror.set_status(SessionStatus::Running);
            mirror.queue.push_back(command);
        } else {
            mirror.idle_since = Some(Instant::now());
            self.complete(
                &command.id,
                CommandOutcome::Done,
                Some(json!({ "sessionId": session_id })),
                None,
            );
        }
        self.register(&session_id);
        self.fetch_roster();
    }

    /// Sets the session's model or thinking level, as the front end's pickers do.
    fn apply_config(&mut self, command: InboxCommand) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let session_id = command.session_id.clone();
        if let Some(mirror) = self.mirrors.get_mut(&session_id) {
            mirror.idle_since = None;
        }
        let request = json!({
            "sessionId": session_id,
            "configId": command.config_id.clone().unwrap_or_default(),
            "value": command.text.clone().unwrap_or_default(),
        });
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let result = match serde_json::from_value::<acp::SetSessionConfigOptionRequest>(request)
            {
                Err(error) => Err(error.to_string()),
                Ok(request) => match agent.set_session_config_option(request).await {
                    Ok(response) => {
                        let options: Vec<Value> = response
                            .config_options
                            .iter()
                            .filter_map(|option| serde_json::to_value(option).ok())
                            .collect();
                        Ok(selected_config(&options))
                    }
                    Err(error) => Err(error.message.to_string()),
                },
            };
            let _ = tx.send(Internal::ConfigApplied {
                session_id,
                command_id: command.id,
                result,
            });
        });
    }

    fn on_config_applied(
        &mut self,
        session_id: String,
        command_id: String,
        result: Result<(Option<String>, Option<String>), String>,
    ) {
        match result {
            Ok((model, effort)) => {
                // The config option names the level by its option id; sessions report the level itself.
                let effort = effort.map(|id| {
                    self.sent_models
                        .iter()
                        .flatten()
                        .filter(|m| model.as_deref().is_none_or(|current| m.id == current))
                        .flat_map(|m| m.efforts.iter())
                        .find(|e| e.id == id)
                        .and_then(|e| e.value.clone())
                        .unwrap_or(id)
                });
                if let Some(mirror) = self.mirrors.get_mut(&session_id) {
                    if model.is_some() {
                        mirror.desired.model = model.clone();
                    }
                    if effort.is_some() {
                        mirror.desired.effort = effort.clone();
                    }
                }
                self.complete(
                    &command_id,
                    CommandOutcome::Done,
                    Some(json!({ "model": model, "effort": effort })),
                    None,
                );
                self.refresh_models();
                self.fetch_roster();
            }
            Err(error) => self.complete(&command_id, CommandOutcome::Failed, None, Some(error)),
        }
        self.run_next(&session_id);
    }

    /// The session's slash commands, for a mirror that has not seen the agent advertise them.
    fn fetch_commands(&self, session_id: &str) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let tx = self.internal_tx.clone();
        let session_id = session_id.to_string();
        tokio::task::spawn_local(async move {
            let Some(response) = ext_json(
                &agent,
                "x.ai/commands/list",
                json!({ "sessionId": session_id }),
            )
            .await
            else {
                return;
            };
            let commands = response
                .get("commands")
                .and_then(Value::as_array)
                .map(|commands| slash_commands(commands))
                .unwrap_or_default();
            let _ = tx.send(Internal::Commands {
                session_id,
                commands,
            });
        });
    }

    /// Reads the last turns of a session no crok runs from disk, for a viewer who opened it.
    fn read_history(&self, command: InboxCommand) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let prefix = format!("{}h", self.prefix());
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let cwd = command.cwd.clone().unwrap_or_default();
            let (events, preview, read) = read_transcript(
                &agent,
                &command.session_id,
                &cwd,
                HISTORY_TURNS,
                None,
                prefix,
            )
            .await;
            let _ = tx.send(Internal::History {
                command_id: command.id,
                session_id: command.session_id,
                session_doc_id: command.session_doc_id,
                events,
                preview,
                read,
            });
        });
    }

    fn start_prompt(&mut self, command: InboxCommand) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let session_id = command.session_id.clone();
        let Some(mirror) = self.mirrors.get_mut(&session_id) else {
            return;
        };
        let text = command.text.clone().unwrap_or_default();
        let prompt_id = format!("remote-{}", command.id);
        // Agent Observability tags the turn this prompt starts `origin=relay`.
        xai_grok_sampler::observe::note_prompt_origin(&session_id, "relay");
        mirror.idle_since = None;
        mirror.remote_running = Some(command.id.clone());
        mirror.turn_running = true;
        mirror.had_prompt = true;
        mirror.live_prompt_id = Some(prompt_id.clone());
        mirror.set_status(SessionStatus::Running);
        mirror.title_from_prompt(&text);
        let files = command.attachments.clone();
        mirror.transcript.user_prompt(
            &text,
            "remote",
            Some(&command.id),
            Some(&command.from_label),
            now_ms(),
            files.iter().cloned().map(NewAttachment::Stored).collect(),
        );
        mirror.boundary = true;
        let notice = json!({
            "sessionId": session_id,
            "promptId": prompt_id,
            "text": text,
            "from": command.from_label,
            "fromKind": command.from_kind,
            "attachments": files
                .iter()
                .map(|file| json!({
                    "name": file.name,
                    "kind": file.kind,
                    "mimeType": file.mime_type,
                    "url": file.url,
                }))
                .collect::<Vec<_>>(),
        });
        agent
            .gateway
            .forward_fire_and_forget(acp::ExtNotification::new(
                REMOTE_PROMPT_METHOD,
                raw(&notice),
            ));
        let tx = self.internal_tx.clone();
        let command_id = command.id;
        tokio::task::spawn_local(async move {
            // The photos and files come down before the prompt runs; one that cannot fails the prompt.
            let blocks =
                match attachments::prompt_blocks(&text, &files, &session_id, &command_id).await {
                    Ok(blocks) => blocks,
                    Err(error) => {
                        let _ = tx.send(Internal::PromptReturned {
                            session_id,
                            command_id,
                            error: Some(error),
                        });
                        return;
                    }
                };
            let mut meta = acp::Meta::new();
            meta.insert("promptId".into(), Value::String(prompt_id));
            let request = acp::PromptRequest::new(session_id.clone(), blocks).meta(meta);
            let error = agent
                .prompt(request)
                .await
                .err()
                .map(|e| e.message.to_string());
            let _ = tx.send(Internal::PromptReturned {
                session_id,
                command_id,
                error,
            });
        });
    }

    /// Sends the images of a prompt typed here to the relay's storage; its item goes out again with them.
    fn upload_prompt_images(&mut self, session_id: &str) {
        let Some(link) = self.link.as_ref().map(Link::sender) else {
            return;
        };
        let Some(mirror) = self.mirrors.get_mut(session_id) else {
            return;
        };
        let pending = mirror.transcript.take_pending_images();
        if pending.is_empty() {
            return;
        }
        let keys = pending.iter().map(|image| image.key.clone()).collect();
        let tx = self.internal_tx.clone();
        let session_id = session_id.to_string();
        tokio::task::spawn_local(async move {
            let uploaded =
                attachments::upload_images(link, session_id.clone(), pending, false).await;
            let _ = tx.send(Internal::Uploaded {
                session_id,
                keys,
                uploaded,
            });
        });
    }

    /// Uploads the images of a transcript read from disk (linking the ones the relay already has) and sends their
    /// items again with them, after the transcript itself went out.
    fn upload_read_images(&self, mut read: Transcript, session_id: String, target: PatchTarget) {
        let pending = read.take_pending_images();
        if pending.is_empty() {
            return;
        }
        let Some(link) = self.link.as_ref().map(Link::sender) else {
            return;
        };
        tokio::task::spawn_local(async move {
            let uploaded =
                attachments::upload_images(link.clone(), session_id, pending, true).await;
            for image in &uploaded {
                read.set_upload(image);
            }
            let events = read.take_dirty();
            if !events.is_empty() {
                let _ = link.send(ToRelay::PatchEvents { target, events });
            }
        });
    }

    /// Runs what waits for the session: config changes at once, the next prompt when no turn is running.
    fn run_next(&mut self, session_id: &str) {
        loop {
            let Some(m) = self.mirrors.get_mut(session_id) else {
                return;
            };
            if m.opening || !m.registered {
                return;
            }
            let busy = m.turn_running || m.remote_running.is_some();
            let config_first = m
                .queue
                .front()
                .is_some_and(|c| c.kind == CommandType::Config);
            if busy && !config_first {
                return;
            }
            let Some(next) = m.queue.pop_front() else {
                if !busy && m.adopted && m.idle_since.is_none() {
                    m.idle_since = Some(Instant::now());
                }
                return;
            };
            if next.kind == CommandType::Config {
                self.apply_config(next);
                continue;
            }
            self.start_prompt(next);
            return;
        }
    }

    /// Sends the front end an ext notification (it passes the tee like the agent's own).
    fn tell_front_end(&self, method: &str, params: Value) {
        if let Some(agent) = self.agent.upgrade() {
            agent
                .gateway
                .forward_fire_and_forget(acp::ExtNotification::new(method, raw(&params)));
        }
    }

    /// A prompt for a session nobody on this computer runs: open it here, hidden from the front end, then run the
    /// prompt (the relay already made this process the session's runner when it handed over the command).
    fn adopt(&mut self, command: InboxCommand) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let session_id = command.session_id.clone();
        let cwd = command.cwd.clone().unwrap_or_default();
        let prefix = self.prefix();
        let mut mirror = Mirror::new(cwd.clone(), &prefix);
        mirror.adopted = true;
        mirror.opening = true;
        mirror.loaded = true;
        mirror.had_prompt = true;
        mirror.queue.push_back(command);
        self.mirrors.insert(session_id.clone(), mirror);
        self.observer.hide(&session_id);
        let tx = self.internal_tx.clone();
        tokio::task::spawn_local(async move {
            let error = if cwd.is_empty() || !std::path::Path::new(&cwd).is_absolute() {
                Some("The session's folder is unknown.".to_string())
            } else {
                let mut meta = acp::Meta::new();
                meta.insert("noReplay".into(), Value::Bool(true));
                let request =
                    acp::LoadSessionRequest::new(session_id.clone(), std::path::PathBuf::from(cwd))
                        .mcp_servers(Vec::new())
                        .meta(meta);
                agent
                    .load_session(request)
                    .await
                    .err()
                    .map(|e| e.message.to_string())
            };
            let _ = tx.send(Internal::Opened { session_id, error });
        });
    }

    fn on_opened(&mut self, session_id: String, error: Option<String>) {
        let Some(mirror) = self.mirrors.get_mut(&session_id) else {
            return;
        };
        mirror.opening = false;
        let Some(error) = error else {
            tracing::info!(%session_id, "remote control: opened a session for a remote prompt");
            self.register(&session_id);
            self.fetch_roster();
            self.run_next(&session_id);
            return;
        };
        tracing::warn!(%session_id, %error, "remote control: cannot open a session for a remote prompt");
        let waiting: Vec<String> = mirror.queue.drain(..).map(|c| c.id).collect();
        self.mirrors.remove(&session_id);
        self.observer.reveal(&session_id);
        for id in waiting {
            self.complete(
                &id,
                CommandOutcome::Failed,
                None,
                Some(format!("The computer could not open this session: {error}")),
            );
        }
        // The relay made this process its runner when the prompt was claimed: give it back.
        self.send(ToRelay::CloseSession { session_id });
    }

    /// Closes adopted sessions that have been idle a while (or at once while signed out).
    fn release_idle(&mut self) {
        let active = self.active();
        let now = Instant::now();
        let idle: Vec<String> = self
            .mirrors
            .iter()
            .filter(|(id, m)| {
                m.adopted
                    && !m.opening
                    && !m.turn_running
                    && m.remote_running.is_none()
                    && m.queue.is_empty()
                    && m.permission.is_none()
                    && self.watched.get(*id).is_none_or(|until| *until <= now)
                    && (!active || m.idle_since.is_some_and(|t| t.elapsed() >= ADOPTED_IDLE))
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in idle {
            self.release(&id, true);
        }
    }

    /// Adopted sessions another crok on this computer took over (the relay no longer has them here): close them here
    /// once they are idle, so two processes do not write one session.
    fn release_taken(&mut self, hosted: &HashSet<String>) {
        let taken: Vec<String> = self
            .mirrors
            .iter()
            .filter(|(id, m)| {
                m.adopted
                    && m.registered
                    && !m.opening
                    && !m.turn_running
                    && m.remote_running.is_none()
                    && !hosted.contains(*id)
            })
            .map(|(id, _)| id.clone())
            .collect();
        for id in taken {
            self.release(&id, false);
        }
    }

    fn release(&mut self, session_id: &str, tell_relay: bool) {
        let Some(mirror) = self.mirrors.remove(session_id) else {
            return;
        };
        tracing::info!(%session_id, "remote control: closing a session opened for a remote prompt");
        self.observer.set_shared(session_id, false);
        if tell_relay && mirror.requested {
            self.send(ToRelay::CloseSession {
                session_id: session_id.to_string(),
            });
        }
        let Some(agent) = self.agent.upgrade() else {
            self.observer.reveal(session_id);
            return;
        };
        let observer = self.observer.clone();
        let id = session_id.to_string();
        tokio::task::spawn_local(async move {
            let _ = agent
                .close_session(acp::CloseSessionRequest::new(id.clone()))
                .await;
            observer.reveal(&id);
        });
    }

    fn refresh_usage(&self, session_id: &str) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let tx = self.internal_tx.clone();
        let session_id = session_id.to_string();
        tokio::task::spawn_local(async move {
            let info = ext_json(
                &agent,
                "x.ai/session/info",
                json!({ "sessionId": session_id }),
            )
            .await;
            let usage = ext_json(
                &agent,
                "x.ai/session/usage",
                json!({ "sessionId": session_id }),
            )
            .await;
            let _ = tx.send(Internal::Fields {
                session_id,
                fields: SessionFields {
                    usage: Some(usage_fields(info.as_ref(), usage.as_ref())),
                    ..SessionFields::default()
                },
                real_title: false,
            });
        });
    }

    /// Replays the last few turns from disk into the mirror (replacing whatever the relay had).
    fn backfill(&self, session_id: &str) {
        let Some(agent) = self.agent.upgrade() else {
            return;
        };
        let Some(mirror) = self.mirrors.get(session_id) else {
            return;
        };
        let cwd = mirror.cwd.clone();
        let skip_prompt = mirror.live_prompt_id.clone();
        let prefix = format!("{}b", self.prefix());
        let tx = self.internal_tx.clone();
        let session_id = session_id.to_string();
        tokio::task::spawn_local(async move {
            let (events, preview, read) = read_transcript(
                &agent,
                &session_id,
                &cwd,
                BACKFILL_TURNS,
                skip_prompt.as_deref(),
                prefix,
            )
            .await;
            let _ = tx.send(Internal::Backfilled {
                session_id,
                events,
                preview,
                read,
            });
        });
    }

    fn flush(&mut self) {
        if !self.active() {
            return;
        }
        let now = Instant::now();
        let mut out = Vec::new();
        let mut unregistered = Vec::new();
        let mut resyncs = Vec::new();
        let agent = self.agent.upgrade();
        let mut keys: Option<ModelKeys> = None;
        for (session_id, mirror) in &mut self.mirrors {
            // The model by the model list's id (looked up only when it changed), so other devices show its name and
            // thinking level rather than the provider's id.
            if let (Some(agent), Some(model)) = (agent.as_deref(), mirror.desired.model.as_deref())
                && mirror.sent.model.as_deref() != Some(model)
            {
                let key = keys.get_or_insert_with(|| ModelKeys::of(agent)).key(model);
                mirror.desired.model = Some(key);
            }
            let resend = mirror.resend_at.is_some_and(|at| at <= now);
            if resend {
                mirror.resend_at = None;
            }
            if !mirror.registered {
                // The upsert that would have created its row was lost.
                if resend && mirror.requested {
                    mirror.requested = false;
                    unregistered.push(session_id.clone());
                }
                continue;
            }
            if resend {
                // The relay may lack any of its fields: they all go out again.
                mirror.sent = SessionFields::default();
            }
            // The relay may lack items or their latest state: the transcript is read from disk and replaces the
            // relay's, as when the mirror was made.
            if mirror.resync_due(now) {
                mirror.resync_at = None;
                mirror.last_resync = Some(now);
                mirror.backfill_pending = true;
                resyncs.push(session_id.clone());
            }
            // History read from disk goes out before the live transcript (it replaces what the relay has); the
            // session's fields, its status among them, need not wait for it.
            if !mirror.backfill_pending {
                let watched = self
                    .watched
                    .get(session_id)
                    .is_some_and(|until| *until > now);
                let since = now.duration_since(mirror.last_flush);
                let due = mirror.boundary
                    || (watched && since >= WATCHED_FLUSH)
                    || since >= UNWATCHED_FLUSH;
                if mirror.transcript.has_dirty() && due {
                    let events = mirror.transcript.take_dirty();
                    out.push(ToRelay::PushEvents {
                        session_id: session_id.clone(),
                        events,
                        replace: false,
                    });
                    mirror.last_flush = now;
                    let at_boundary = mirror.boundary;
                    mirror.boundary = false;
                    if let Some(preview) = mirror.transcript.preview() {
                        mirror.latest_preview = Some(preview);
                    }
                    // Lists show "working…" for a running session, and every session write re-sends every viewer's
                    // whole list: the preview goes out at message boundaries and when the turn is over, not with
                    // each chunk.
                    if at_boundary {
                        mirror.publish_preview();
                    }
                    mirror.transcript.compact();
                } else if !mirror.transcript.has_dirty() {
                    mirror.boundary = false;
                }
                if !mirror.turn_running {
                    mirror.publish_preview();
                }
            }
            if mirror.commands.is_some() && mirror.commands != mirror.sent_commands {
                mirror.sent_commands = mirror.commands.clone();
                out.push(ToRelay::SetCommands {
                    session_id: session_id.clone(),
                    commands: mirror.commands.clone().unwrap_or_default(),
                });
            }
            let mut changes = mirror.sent.changes_to(&mirror.desired);
            if changes.title.as_deref() == Some("") {
                changes.title = None;
            }
            if !changes.is_empty() {
                mirror.sent.merge(changes.clone());
                out.push(ToRelay::UpsertSession {
                    session_id: session_id.clone(),
                    fields: Box::new(changes),
                });
            }
        }
        for message in out {
            self.send(message);
        }
        for session_id in unregistered {
            self.register(&session_id);
        }
        for session_id in resyncs {
            self.backfill(&session_id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// One request offered to the front end and on the relay: `(reply, its receiver, front end sender, relay sender)`.
    #[allow(clippy::type_complexity)]
    fn offered() -> (
        oneshot::Sender<xai_acp_lib::AcpResult<String>>,
        oneshot::Receiver<xai_acp_lib::AcpResult<String>>,
        oneshot::Sender<xai_acp_lib::AcpResult<String>>,
        oneshot::Receiver<xai_acp_lib::AcpResult<String>>,
        oneshot::Sender<String>,
        oneshot::Receiver<String>,
    ) {
        let (reply, agent) = oneshot::channel();
        let (front_tx, front_rx) = oneshot::channel();
        let (remote_tx, remote_rx) = oneshot::channel();
        (reply, agent, front_tx, front_rx, remote_tx, remote_rx)
    }

    fn answered(agent: oneshot::Receiver<xai_acp_lib::AcpResult<String>>) -> String {
        agent
            .blocking_recv()
            .ok()
            .and_then(Result::ok)
            .unwrap_or_default()
    }

    #[test]
    fn the_first_answer_wins_whoever_gives_it() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .build()
            .unwrap();
        let remote = |text: String| format!("relay:{text}");
        let nobody = || "skipped".to_string();

        // The computer's own card answers.
        let (reply, agent, front_tx, front_rx, _remote_tx, remote_rx) = offered();
        front_tx.send(Ok("here".into())).unwrap();
        let by_remote = runtime.block_on(first_answer(
            reply,
            Some(front_rx),
            remote_rx,
            remote,
            nobody,
        ));
        assert!(!by_remote);
        assert_eq!(answered(agent), "here");

        // A phone answers; the computer's card is still open.
        let (reply, agent, _front_tx, front_rx, remote_tx, remote_rx) = offered();
        remote_tx.send("blue".into()).unwrap();
        let by_remote = runtime.block_on(first_answer(
            reply,
            Some(front_rx),
            remote_rx,
            remote,
            nobody,
        ));
        assert!(by_remote);
        assert_eq!(answered(agent), "relay:blue");

        // The front end let go without answering (an adopted session has none): the relay still can.
        let (reply, agent, front_tx, front_rx, remote_tx, remote_rx) = offered();
        drop(front_tx);
        remote_tx.send("large".into()).unwrap();
        assert!(runtime.block_on(first_answer(
            reply,
            Some(front_rx),
            remote_rx,
            remote,
            nobody
        )));
        assert_eq!(answered(agent), "relay:large");

        // Nobody is left to answer (signed out, card gone): the agent hears the fallback.
        let (reply, agent, front_tx, front_rx, remote_tx, remote_rx) = offered();
        drop(front_tx);
        drop(remote_tx);
        assert!(!runtime.block_on(first_answer(
            reply,
            Some(front_rx),
            remote_rx,
            remote,
            nobody
        )));
        assert_eq!(answered(agent), "skipped");

        // The agent stopped waiting (timeout, cancelled turn): nothing is sent and nothing hangs.
        let (reply, agent, _front_tx, front_rx, _remote_tx, remote_rx) = offered();
        drop(agent);
        assert!(!runtime.block_on(first_answer(
            reply,
            Some(front_rx),
            remote_rx,
            remote,
            nobody
        )));
    }

    #[test]
    fn a_question_answer_from_the_relay_reaches_the_agent_as_an_ext_response() {
        let request = questions::question_request(
            &json!({ "toolCallId": "c1", "questions": [{ "question": "Which color?", "options": [{ "label": "Blue" }] }] }),
            1,
        )
        .unwrap();
        let text = json!({ "answers": [{ "question": "Which color?", "selected": ["Blue"] }] })
            .to_string();
        let response =
            question_ext_response(questions::response_for_relay_answer(&text, &request.asked));
        let value: Value = serde_json::from_str(response.0.get()).unwrap();
        assert_eq!(
            value,
            json!({ "outcome": "accepted", "answers": { "Which color?": ["Blue"] } })
        );
        let skipped: Value =
            serde_json::from_str(question_ext_response(questions::skipped()).0.get()).unwrap();
        assert_eq!(skipped, json!({ "outcome": "cancelled" }));
    }

    #[test]
    fn usage_keeps_the_computers_session_average_speed() {
        let info = json!({
            "context": { "used": 1_200, "total": 200_000 },
            "outputTokensPerSecond": 42.5,
        });
        let usage = json!({
            "usage": {
                "inputTokens": 1_200,
                "outputTokens": 300,
                "cachedReadTokens": 800,
                "reasoningTokens": 20,
                "costUsdTicks": 100_000_000,
            },
        });
        let fields = usage_fields(Some(&info), Some(&usage));
        assert_eq!(fields.output_tokens_per_second, Some(42.5));
        assert_eq!(fields.context_tokens, Some(1_200.0));
        let result = info_result(
            "s",
            "/w/api",
            &SessionFields::default(),
            Some(&info),
            Some(&usage),
        );
        assert_eq!(result["outputTokensPerSecond"], json!(42.5));
        assert_eq!(result["gitBranch"], Value::Null);
    }

    #[test]
    fn efforts_come_from_the_model_meta_with_ids_and_levels() {
        let meta = json!({
            "supportsReasoningEffort": true,
            "reasoningEfforts": [
                { "id": "balanced", "value": "medium", "label": "Balanced" },
                { "id": "deep", "value": "xhigh", "label": "Deep", "description": "Slow", "default": true },
            ],
        });
        let (efforts, default) = model_efforts(meta.as_object());
        assert_eq!(efforts.len(), 2);
        assert_eq!(efforts[0].id, "balanced");
        assert_eq!(efforts[0].value.as_deref(), Some("medium"));
        assert_eq!(efforts[1].description.as_deref(), Some("Slow"));
        assert_eq!(default.as_deref(), Some("deep"));
    }

    #[test]
    fn a_model_without_thinking_levels_offers_none_and_a_bare_flag_gets_the_built_in_menu() {
        assert!(
            model_efforts(json!({ "reasoningEfforts": [{ "value": "high" }] }).as_object())
                .0
                .is_empty()
        );
        let (built_in, _) = model_efforts(json!({ "supportsReasoningEffort": true }).as_object());
        assert!(
            built_in
                .iter()
                .any(|e| e.id == "high" && e.value.as_deref() == Some("high"))
        );
        assert_eq!(effort_label("xhigh"), "Extra high");
        assert_eq!(effort_label("low"), "Low");
    }

    fn bridge() -> Bridge {
        let (tx, rx) = mpsc::unbounded_channel();
        let observer = Observer(std::rc::Rc::new(super::super::ObserverInner {
            tx,
            live: std::cell::Cell::new(false),
            hidden: std::cell::RefCell::new(HashSet::new()),
            shared: std::cell::RefCell::new(HashSet::new()),
            viewer: super::super::viewer::Viewer::new(),
        }));
        Bridge::new(Weak::new(), HostApp::Tui, observer, rx)
    }

    fn command(id: &str) -> InboxCommand {
        serde_json::from_value(json!({
            "_id": id,
            "sessionDocId": "doc",
            "sessionId": "s1",
            "type": "prompt",
            "text": "hi",
            "fromLabel": "iPhone",
            "createdAt": 1.0,
        }))
        .expect("a command")
    }

    #[test]
    fn a_command_whose_claim_failed_can_be_claimed_again() {
        let mut bridge = bridge();
        for (id, outcome) in [
            ("lost", ClaimOutcome::Failed),
            ("taken", ClaimOutcome::Taken),
        ] {
            bridge.handled.insert(id.to_string());
            bridge.on_internal(Internal::Claimed {
                command: command(id),
                outcome,
            });
        }
        assert!(!bridge.handled.contains("lost"));
        // Another crok has it: asking again would only be refused again.
        assert!(bridge.handled.contains("taken"));
    }

    #[test]
    fn a_link_that_ended_on_its_own_is_started_again_at_the_next_settings_check() {
        let mut bridge = bridge();
        bridge.credentials = Some(Credentials {
            server: "https://relay.example".into(),
            device_id: "device".into(),
            refresh_token: "token".into(),
            device_name: "This Mac".into(),
            account: Default::default(),
            linked_at: 0,
        });
        bridge.seen = Some((None, true));
        bridge.on_link_closed();
        // With either left as it was, the check would find nothing changed and leave the bridge without a link.
        assert!(bridge.seen.is_none());
        assert!(bridge.credentials.is_none());
    }

    #[test]
    fn a_session_the_agent_dropped_is_opened_again_for_a_prompt_from_elsewhere() {
        assert!(adoptable(None, false));
        let mut mirror = Mirror::new("/w".into(), "p-");
        // What `on_roster_changed` leaves of a session the agent removed: its row closed, the mirror still here.
        assert!(adoptable(Some(&mirror), false));
        // A session the agent still has is not opened a second time.
        assert!(!adoptable(Some(&mirror), true));
        mirror.opening = true;
        assert!(!adoptable(Some(&mirror), false));
        mirror.opening = false;
        mirror.requested = true;
        assert!(!adoptable(Some(&mirror), false));
    }

    #[test]
    fn a_lost_transcript_write_is_made_up_from_disk_once_no_turn_runs() {
        let start = Instant::now();
        let mut mirror = Mirror::new("/w".into(), "p-");
        mirror.registered = true;
        assert!(!mirror.resync_due(start + RESYNC_REST));
        mirror.events_lost(start);
        // More losses before it is made up for change nothing.
        mirror.events_lost(start + Duration::from_secs(1));
        assert!(!mirror.resync_due(start));
        assert!(mirror.resync_due(start + RESEND_DELAY));
        mirror.turn_running = true;
        assert!(!mirror.resync_due(start + RESEND_DELAY));
        mirror.turn_running = false;
        mirror.backfill_pending = true;
        assert!(!mirror.resync_due(start + RESEND_DELAY));
    }

    #[test]
    fn a_transcript_is_not_read_from_disk_over_and_over() {
        assert_eq!(resync_delay(None), RESEND_DELAY);
        assert_eq!(
            resync_delay(Some(Duration::from_secs(10))),
            RESYNC_REST - Duration::from_secs(10)
        );
        assert_eq!(
            resync_delay(Some(RESYNC_REST - Duration::from_millis(1))),
            RESEND_DELAY
        );
        assert_eq!(resync_delay(Some(RESYNC_REST * 2)), RESEND_DELAY);
        // As `flush` leaves a mirror once it has started the read.
        let start = Instant::now();
        let mut mirror = Mirror::new("/w".into(), "p-");
        mirror.registered = true;
        mirror.last_resync = Some(start);
        mirror.events_lost(start + Duration::from_secs(10));
        assert!(!mirror.resync_due(start + Duration::from_secs(30)));
        assert!(mirror.resync_due(start + RESYNC_REST));
    }

    fn catalog_entry(id: &str, title: &str) -> CatalogEntry {
        CatalogEntry {
            session_id: id.into(),
            title: title.into(),
            cwd: "/w".into(),
            project_path: "/w".into(),
            created_at: 1.0,
            last_activity_at: 2.0,
            model: None,
            effort: None,
            git_branch: None,
            preview: None,
        }
    }

    #[test]
    fn a_catalog_check_sends_only_what_changed_on_disk() {
        let sent: HashMap<String, CatalogEntry> = [
            catalog_entry("kept", "Kept"),
            catalog_entry("renamed", "Old name"),
            catalog_entry("deleted", "Gone"),
        ]
        .into_iter()
        .map(|e| (e.session_id.clone(), e))
        .collect();
        let listed = [
            catalog_entry("kept", "Kept"),
            catalog_entry("renamed", "New name"),
            catalog_entry("new", "Made on the phone"),
        ];
        let (changed, removed) = catalog_changes(&sent, &listed);
        let ids: Vec<&str> = changed.iter().map(|e| e.session_id.as_str()).collect();
        assert_eq!(ids, ["renamed", "new"]);
        assert_eq!(removed, ["deleted"]);
        let unchanged: Vec<CatalogEntry> = sent.values().cloned().collect();
        let (changed, removed) = catalog_changes(&sent, &unchanged);
        assert!(changed.is_empty() && removed.is_empty());
    }

    #[test]
    fn slash_commands_keep_name_description_and_hint() {
        let commands = slash_commands(&[
            json!({ "name": "compact", "description": "Compress history" }),
            json!({ "name": "/review-pr", "description": "Review", "input": { "hint": "<number>" } }),
            json!({ "name": "", "description": "nameless" }),
        ]);
        assert_eq!(commands.len(), 2);
        assert_eq!(commands[1].name, "review-pr");
        assert_eq!(commands[1].hint.as_deref(), Some("<number>"));
        assert_eq!(commands[0].hint, None);
    }

    #[test]
    fn a_thinking_level_is_matched_by_option_id_or_level() {
        let models = vec![ModelOption {
            id: "grok-4".into(),
            name: "Grok 4".into(),
            description: None,
            efforts: vec![EffortOption {
                id: "deep".into(),
                name: "Deep".into(),
                value: Some("xhigh".into()),
                description: None,
            }],
            default_effort: Some("deep".into()),
        }];
        assert_eq!(effort_option_id(&models, "grok-4", "deep"), "deep");
        assert_eq!(effort_option_id(&models, "grok-4", "xhigh"), "deep");
        assert_eq!(effort_option_id(&models, "grok-4", "max"), "max");
    }

    #[test]
    fn pickers_list_the_default_then_own_providers_then_openrouter_within_the_relays_limit() {
        let model = |id: &str| ModelOption {
            id: id.into(),
            name: id.into(),
            description: None,
            efforts: Vec::new(),
            default_effort: None,
        };
        let mut catalog: Vec<ModelOption> = (0..1_200)
            .map(|i| model(&format!("openrouter/vendor/model-{i}")))
            .collect();
        catalog.extend(["anthropic/claude-sonnet-5-5", "deepseek/deepseek-flash"].map(model));
        let listed = for_pickers(catalog, "deepseek/deepseek-flash");
        let ids: Vec<&str> = listed.iter().take(4).map(|m| m.id.as_str()).collect();
        assert_eq!(
            ids,
            [
                "deepseek/deepseek-flash",
                "anthropic/claude-sonnet-5-5",
                "openrouter/vendor/model-0",
                "openrouter/vendor/model-1",
            ]
        );
        assert_eq!(listed.len(), MAX_PUBLISHED_MODELS);
    }

    #[test]
    fn sessions_name_their_model_by_the_lists_id_not_the_providers() {
        // Catalog key → the id the provider takes (what a session file keeps).
        let catalog = [
            ("anthropic/claude-sonnet-5-5", "claude-sonnet-5-5"),
            ("deepseek/deepseek-flash", "deepseek-flash"),
            (
                "openrouter/~deepseek/deepseek-flash-latest",
                "~deepseek/deepseek-flash-latest",
            ),
        ];
        let keys = ModelKeys {
            models: catalog
                .iter()
                .map(|(key, slug)| {
                    let entry = crate::agent::config::ModelEntry {
                        info: crate::agent::config::ModelInfo::fallback(slug),
                        mtls_cert_dir: None,
                        api_key: None,
                        env_key: None,
                        auth_provider: None,
                        api_base_url: None,
                    };
                    (key.to_string(), entry)
                })
                .collect(),
            available: catalog
                .iter()
                .map(|(key, _)| {
                    let id = acp::ModelId::new(*key);
                    (id.clone(), acp::ModelInfo::new(id, *key))
                })
                .collect(),
        };
        assert_eq!(keys.key("claude-sonnet-5-5"), "anthropic/claude-sonnet-5-5");
        assert_eq!(
            keys.key("deepseek/deepseek-flash"),
            "deepseek/deepseek-flash"
        );
        assert_eq!(
            keys.key("~deepseek/deepseek-flash-latest"),
            "openrouter/~deepseek/deepseek-flash-latest"
        );
        // A model this computer no longer offers keeps its name.
        assert_eq!(keys.key("grok-3"), "grok-3");

        let mut entries = vec![
            CatalogEntry {
                model: Some("deepseek-flash".into()),
                ..catalog_entry("a", "A")
            },
            catalog_entry("b", "B"),
        ];
        keys.rename(&mut entries);
        assert_eq!(entries[0].model.as_deref(), Some("deepseek/deepseek-flash"));
        assert_eq!(entries[1].model, None);
    }

    #[test]
    fn the_selected_model_and_level_are_read_from_config_options() {
        let options = vec![
            json!({ "id": "model", "currentValue": "grok-4", "options": [] }),
            json!({ "id": "reasoning_effort", "currentValue": "deep", "options": [] }),
        ];
        assert_eq!(
            selected_config(&options),
            (Some("grok-4".to_string()), Some("deep".to_string()))
        );
        assert_eq!(selected_config(&[]), (None, None));
    }
}
