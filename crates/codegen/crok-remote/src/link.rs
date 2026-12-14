//! The network side of one running crok process: its own thread and Tokio runtime holding the Convex WebSocket, so
//! the agent's thread never waits on the network.
//!
//! The process registers as a host (`bridge:connect`), heartbeats every 30 s, writes its sessions' mirrors in order,
//! and streams `bridge:inbox` back. A device that was signed out elsewhere (`REVOKED`) deletes its credentials and
//! reports [`FromRelay::SignedOut`]. A connection the relay does not know the device on (`UNAUTHENTICATED`: it came
//! back while no new token could be had) is given its token again; the device stays signed in.

use std::collections::{BTreeMap, HashMap, VecDeque};
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use convex::base_client::AuthTokenFetcher;
use convex::{
    AuthenticationToken, ConvexClient, ConvexClientBuilder, FunctionResult, WebSocketState,
};
use futures::StreamExt;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

use crate::api::{AccessToken, Api, ApiError};
use crate::credentials::{self, Credentials};
use crate::types::{
    CatalogEntry, CommandOutcome, EventInput, EventKind, HostApp, Inbox, ModelOption,
    PendingInteraction, SessionFields, SlashCommand,
};

const HEARTBEAT: Duration = Duration::from_secs(30);
const MAX_EVENTS_PER_CALL: usize = 100;
const MAX_CATALOG_PER_CALL: usize = 100;
const MAX_CATALOG_REMOVED_PER_CALL: usize = 500;
/// Refresh the access token this long before it expires.
const REFRESH_MARGIN_MS: f64 = 5.0 * 60.0 * 1000.0;
/// The waits between further tries at a new token when the connection asks for one and the relay cannot be asked: a
/// connection that comes back without a token answers nothing until it has one.
const REFRESH_RETRIES: [Duration; 3] = [
    Duration::from_secs(1),
    Duration::from_secs(2),
    Duration::from_secs(4),
];
/// A connection the relay keeps answering `UNAUTHENTICATED` on is given its token again this often at most.
const REAUTH_EVERY: Duration = Duration::from_secs(5);
/// What a command's sender is told when the relay would not store the command's answer.
const ANSWER_REFUSED: &str = "The answer was too large for the relay.";

#[derive(Clone, Debug)]
pub struct LinkConfig {
    pub credentials: Credentials,
    pub app: HostApp,
    pub app_version: String,
    /// This process opens sessions nobody runs when a prompt arrives for one (`bridge:connect`'s `canAdopt`).
    pub can_adopt: bool,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CallKind {
    Query,
    Mutation,
}

/// The value a relay function returned, or its error (`code` is the relay's error code, such as `OFFLINE`).
pub type CallResult = Result<Value, ApiError>;

/// What the agent side asks the relay to do. Mirror writes go out in order; calls and subscriptions (this computer
/// viewing other computers' sessions) run beside them.
#[derive(Debug)]
pub enum ToRelay {
    UpsertSession {
        session_id: String,
        fields: Box<SessionFields>,
    },
    /// A branch this computer's git command checked out, for a session another process may run.
    SetBranch {
        session_id: String,
        branch: String,
    },
    PushEvents {
        session_id: String,
        events: Vec<EventInput>,
        replace: bool,
    },
    /// Items already on the relay, again with what changed (images uploaded after a transcript went out); items the
    /// relay no longer has are not added.
    PatchEvents {
        target: PatchTarget,
        events: Vec<EventInput>,
    },
    CloseSession {
        session_id: String,
    },
    Claim {
        command_id: String,
        reply: oneshot::Sender<ClaimOutcome>,
    },
    Complete {
        command_id: String,
        outcome: CommandOutcome,
        result: Option<Value>,
        error: Option<String>,
    },
    /// Asks whether this process should list the computer's sessions now; the reply is the upload's id, or `None`
    /// when another crok here did it lately.
    BeginCatalog {
        reply: oneshot::Sender<Option<String>>,
    },
    /// Every session on disk, for the upload `BeginCatalog` started.
    Catalog {
        sync_id: String,
        entries: Vec<CatalogEntry>,
        reply: oneshot::Sender<CatalogOutcome>,
    },
    /// What changed on disk since this process's last upload or update: new or changed sessions and the ids of deleted
    /// ones. Only the process holding the computer's catalog (its last upload's `sync_id`) sends it.
    CatalogUpdate {
        sync_id: String,
        entries: Vec<CatalogEntry>,
        removed: Vec<String>,
        reply: oneshot::Sender<CatalogOutcome>,
    },
    /// A transcript read from disk for a session no crok runs, then the `history` command that asked for it completes.
    PushHistory {
        session_doc_id: String,
        command_id: String,
        events: Vec<EventInput>,
        preview: Option<(EventKind, String)>,
    },
    /// The session's permission request waiting for an answer, or none.
    SetPending {
        session_id: String,
        pending: Option<PendingInteraction>,
    },
    /// The crok session opened for a claimed `create` command replaces the relay row's `pending:` id; the reply is the
    /// relay's error message when it refused.
    BindSession {
        session_doc_id: String,
        session_id: String,
        reply: oneshot::Sender<Result<(), String>>,
    },
    /// The models this process can run (the relay keeps the computer's latest list).
    SetModels {
        models: Vec<ModelOption>,
    },
    /// A mirrored session's slash commands.
    SetCommands {
        session_id: String,
        commands: Vec<SlashCommand>,
    },
    /// Any viewer function (`sessions:get`, `commands:sendPrompt`, …), answered on `reply`.
    Call {
        kind: CallKind,
        path: String,
        args: Value,
        reply: oneshot::Sender<CallResult>,
    },
    /// Keeps a query's value coming as [`FromRelay::Query`] with this `id` until [`ToRelay::Unsubscribe`].
    Subscribe {
        id: u64,
        path: String,
        args: Value,
    },
    Unsubscribe {
        id: u64,
    },
}

/// The session whose items [`ToRelay::PatchEvents`] updates: a mirrored one (by crok's id) or any of this computer's
/// (by the relay's id, as a `history` command names it).
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PatchTarget {
    Session(String),
    Doc(String),
}

/// Items for a relay that does not take attachments yet (it would refuse the whole write).
fn without_attachments(mut events: Vec<EventInput>) -> Vec<EventInput> {
    for event in &mut events {
        event.attachments = None;
    }
    events
}

/// How claiming a command ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClaimOutcome {
    /// This process runs it.
    Claimed,
    /// The relay gave it to another crok, or it is no longer waiting.
    Taken,
    /// The claim did not get through or the relay failed it: the command may still be waiting.
    Failed,
}

fn claim_outcome(result: &anyhow::Result<FunctionResult>) -> ClaimOutcome {
    match result {
        Ok(FunctionResult::Value(convex::Value::Boolean(true))) => ClaimOutcome::Claimed,
        Ok(FunctionResult::Value(_)) => ClaimOutcome::Taken,
        _ => ClaimOutcome::Failed,
    }
}

/// How a catalog upload or update ended.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CatalogOutcome {
    /// The relay took all of it.
    Done,
    /// The relay refused it: another crok on this computer holds the catalog now (`EXPIRED`), or the relay does not take
    /// updates. This process sends no more updates until its next upload.
    Refused,
    /// It did not get through (the connection): the same changes go again next time.
    Failed,
}

fn catalog_outcome(result: &anyhow::Result<FunctionResult>) -> CatalogOutcome {
    match result {
        Ok(FunctionResult::Value(_)) => CatalogOutcome::Done,
        Ok(_) => CatalogOutcome::Refused,
        Err(_) => CatalogOutcome::Failed,
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum LinkState {
    Connecting,
    Connected,
}

#[derive(Debug)]
pub enum FromRelay {
    State(LinkState),
    /// A session's mirror exists; `created` or an empty transcript (`event_seq == 0`) means it needs its history.
    Registered {
        session_id: String,
        created: bool,
        event_seq: f64,
    },
    Inbox(Inbox),
    /// A write of the session's fields failed: the relay may lack any of them (a turn's end among them).
    FieldsLost {
        session_id: String,
    },
    /// A write of the session's transcript failed: the relay lacks items, or their latest state.
    EventsLost {
        session_id: String,
    },
    /// A subscribed query's current value.
    Query {
        id: u64,
        result: CallResult,
    },
    /// The device was signed out from another device; the credentials file is gone.
    SignedOut,
}

/// A running link. Dropping it closes the connection (the host is marked offline).
pub struct Link {
    tx: mpsc::UnboundedSender<ToRelay>,
    stop: Option<oneshot::Sender<()>>,
    done: Option<oneshot::Receiver<()>>,
}

impl Link {
    /// Starts the link thread. What the relay says comes back on the returned receiver.
    pub fn spawn(
        config: LinkConfig,
    ) -> std::io::Result<(Link, mpsc::UnboundedReceiver<FromRelay>)> {
        let (tx, to_relay) = mpsc::unbounded_channel();
        let (from_relay, rx) = mpsc::unbounded_channel();
        let (stop, stopped) = oneshot::channel();
        let (done_tx, done) = oneshot::channel();
        std::thread::Builder::new()
            .name("crok-remote-link".into())
            .spawn(move || {
                match tokio::runtime::Builder::new_current_thread()
                    .enable_all()
                    .build()
                {
                    Ok(runtime) => runtime.block_on(run(config, to_relay, from_relay, stopped)),
                    Err(error) => tracing::warn!(%error, "remote link: no runtime"),
                }
                let _ = done_tx.send(());
            })?;
        Ok((
            Link {
                tx,
                stop: Some(stop),
                done: Some(done),
            },
            rx,
        ))
    }

    pub fn send(&self, message: ToRelay) {
        let _ = self.tx.send(message);
    }

    /// A sender for the same link, for callers that outlive a borrow of it (it stops working when the link stops).
    pub fn sender(&self) -> mpsc::UnboundedSender<ToRelay> {
        self.tx.clone()
    }

    /// Closes the link; the returned receiver completes once the relay was told this host is offline (or gave up).
    pub fn stop(mut self) -> oneshot::Receiver<()> {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
        self.done.take().unwrap_or_else(|| oneshot::channel().1)
    }
}

impl Drop for Link {
    fn drop(&mut self) {
        if let Some(stop) = self.stop.take() {
            let _ = stop.send(());
        }
    }
}

/// Plain JSON → Convex arguments. `null`s are dropped: an optional field must be absent, not null.
pub fn to_args(value: Value) -> BTreeMap<String, convex::Value> {
    fn strip(value: Value) -> Value {
        match value {
            Value::Object(map) => Value::Object(
                map.into_iter()
                    .filter(|(_, v)| !v.is_null())
                    .map(|(k, v)| (k, strip(v)))
                    .collect(),
            ),
            Value::Array(items) => Value::Array(items.into_iter().map(strip).collect()),
            other => other,
        }
    }
    let Value::Object(map) = strip(value) else {
        return BTreeMap::new();
    };
    map.into_iter()
        .filter_map(|(key, value)| convex::Value::try_from(value).ok().map(|v| (key, v)))
        .collect()
}

/// Plain JSON → Convex arguments, nulls kept: viewer functions take explicit nulls (a first page's `cursor`).
pub fn to_args_with_nulls(value: Value) -> BTreeMap<String, convex::Value> {
    let Value::Object(map) = value else {
        return BTreeMap::new();
    };
    map.into_iter()
        .filter_map(|(key, value)| convex::Value::try_from(value).ok().map(|v| (key, v)))
        .collect()
}

/// The error code a relay function threw (`REVOKED`, `NOT_FOUND`, …), if any.
fn error_code(result: &FunctionResult) -> Option<String> {
    match result {
        FunctionResult::ConvexError(error) => error
            .data
            .clone()
            .export()
            .get("code")
            .and_then(Value::as_str)
            .map(str::to_owned),
        _ => None,
    }
}

fn describe(result: &FunctionResult) -> String {
    match result {
        FunctionResult::Value(_) => String::new(),
        FunctionResult::ErrorMessage(message) => message.clone(),
        FunctionResult::ConvexError(error) => error.message.clone(),
    }
}

/// A function's result as plain JSON, or the relay's `{code, message}` error.
fn call_result(result: anyhow::Result<FunctionResult>) -> CallResult {
    match result {
        Ok(FunctionResult::Value(value)) => Ok(value.export()),
        Ok(FunctionResult::ConvexError(error)) => {
            let data = error.data.clone().export();
            Err(ApiError::Function {
                code: data.get("code").and_then(Value::as_str).map(str::to_owned),
                message: data
                    .get("message")
                    .and_then(Value::as_str)
                    .map(str::to_owned)
                    .unwrap_or_else(|| error.message.clone()),
            })
        }
        Ok(FunctionResult::ErrorMessage(message)) => Err(ApiError::Function {
            code: None,
            message,
        }),
        Err(error) => Err(ApiError::Transport(error.to_string())),
    }
}

type BoxFuture<T> = Pin<Box<dyn std::future::Future<Output = T> + Send>>;

/// Asks the relay for a new access token (`deviceAuth:refresh`).
type Refresh = Box<dyn Fn() -> BoxFuture<Result<AccessToken, ApiError>> + Send + Sync>;

/// The current access token, refreshed through the HTTP API when it is near its end or the client asks.
struct Tokens {
    refresh: Refresh,
    current: Mutex<Option<(String, f64)>>,
    revoked: AtomicBool,
}

impl Tokens {
    fn new(api: Api, refresh_token: String) -> Tokens {
        Tokens::with_refresh(Box::new(move || {
            let api = api.clone();
            let refresh_token = refresh_token.clone();
            Box::pin(async move { api.refresh(&refresh_token).await })
        }))
    }

    fn with_refresh(refresh: Refresh) -> Tokens {
        Tokens {
            refresh,
            current: Mutex::new(None),
            revoked: AtomicBool::new(false),
        }
    }

    /// The token this process has, while it is good for longer than `margin_ms`.
    fn cached(&self, margin_ms: f64) -> Option<String> {
        let guard = self.current.lock().ok()?;
        let (token, expires_at) = guard.as_ref()?;
        (*expires_at - crate::types::now_ms() > margin_ms).then(|| token.clone())
    }

    /// A token for the connection. When the relay cannot be asked for a new one, the one this process has serves
    /// until it expires; without one, the refresh is tried again after each of `retries`. A device that was signed
    /// out (`REVOKED`) gets none.
    async fn get(&self, force: bool, retries: &[Duration]) -> Result<String, ApiError> {
        if !force && let Some(token) = self.cached(REFRESH_MARGIN_MS) {
            return Ok(token);
        }
        let mut retries = retries.iter();
        loop {
            let error = match (self.refresh)().await {
                Ok(fresh) => {
                    if let Ok(mut guard) = self.current.lock() {
                        *guard = Some((fresh.access_token.clone(), fresh.access_token_expires_at));
                    }
                    return Ok(fresh.access_token);
                }
                Err(error) => error,
            };
            if error.is_revoked() {
                self.revoked.store(true, Ordering::SeqCst);
                return Err(error);
            }
            if let Some(token) = self.cached(0.0) {
                return Ok(token);
            }
            match retries.next() {
                Some(wait) => tokio::time::sleep(*wait).await,
                None => return Err(error),
            }
        }
    }
}

/// The connection's source of tokens: the client asks it at once and again each time it reconnects.
fn auth_callback(tokens: Arc<Tokens>) -> AuthTokenFetcher {
    Box::new(move |force: bool| {
        let tokens = tokens.clone();
        Box::pin(async move {
            Ok(match tokens.get(force, &REFRESH_RETRIES).await {
                Ok(token) => AuthenticationToken::User(token),
                Err(_) => AuthenticationToken::None,
            })
        }) as BoxFuture<anyhow::Result<AuthenticationToken>>
    })
}

/// What a refused `bridge:connect` calls for.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ConnectFailure {
    /// The device was signed out: its credentials are no good any more.
    SignedOut,
    /// The relay does not know the device on this connection (it came up without a token): give it one again.
    Reauthenticate,
    Retry,
}

/// `code` is the relay's error code, `revoked` whether a token refresh was answered `REVOKED`. Only a sign-out the relay
/// states costs the device its credentials: `UNAUTHENTICATED` says the connection has no token, not that the device
/// lost its link.
fn connect_failure(code: Option<&str>, revoked: bool) -> ConnectFailure {
    match code {
        _ if revoked => ConnectFailure::SignedOut,
        Some("REVOKED") => ConnectFailure::SignedOut,
        Some("UNAUTHENTICATED") => ConnectFailure::Reauthenticate,
        _ => ConnectFailure::Retry,
    }
}

/// Whether the relay answers this connection as the device, and when the connection was last given its token again.
#[derive(Default)]
struct AuthWatch {
    lost: bool,
    last_reauth: Option<std::time::Instant>,
}

impl AuthWatch {
    /// The relay answered `UNAUTHENTICATED`. Returns whether to give the connection its token again now.
    fn refused(&mut self, now: std::time::Instant) -> bool {
        self.lost = true;
        if self
            .last_reauth
            .is_some_and(|at| now.duration_since(at) < REAUTH_EVERY)
        {
            return false;
        }
        self.last_reauth = Some(now);
        true
    }

    /// The relay answered as it does a signed-in device. Returns whether that is news.
    fn accepted(&mut self) -> bool {
        std::mem::take(&mut self.lost)
    }
}

/// What the agent side is told about the link: connected only while the socket is up and the relay knows the device
/// on it.
fn link_state(online: bool, auth_lost: bool) -> LinkState {
    if online && !auth_lost {
        LinkState::Connected
    } else {
        LinkState::Connecting
    }
}

/// Keeps the socket's latest state (`true`: connected). The client drops a state its queue has no room for, and
/// nothing else would read the queue while the link waits on a call (connecting can take many tries): read late, the
/// queue could end on a state long past.
fn follow_socket(mut states: mpsc::Receiver<WebSocketState>) -> tokio::sync::watch::Receiver<bool> {
    let (latest, socket) = tokio::sync::watch::channel(false);
    tokio::spawn(async move {
        while let Some(state) = states.recv().await {
            if latest
                .send(matches!(state, WebSocketState::Connected))
                .is_err()
            {
                break;
            }
        }
    });
    socket
}

/// Whether a viewer call goes to the client now. A mutation handed over while the connection is down would wait there
/// and run whenever it is back, long after its caller gave up on it (a prompt sent twice once the caller tried again).
fn sendable(kind: CallKind, online: bool) -> bool {
    online || kind == CallKind::Query
}

/// Whether the next heartbeat goes out: not while the one before it is still out (the connection is down), or each of
/// them would run once it is back.
fn beat_due(last: Option<&tokio::task::JoinHandle<()>>) -> bool {
    last.is_none_or(tokio::task::JoinHandle::is_finished)
}

/// Whether a failed transcript write left the relay short of items it would take: not one it refuses the same way
/// every time (`INVALID`), one for a session this host no longer runs (`NOT_FOUND`), or one after a sign-out.
fn events_lost(result: &anyhow::Result<FunctionResult>) -> bool {
    match result {
        Ok(FunctionResult::Value(_)) => false,
        Ok(other) => !matches!(
            error_code(other).as_deref(),
            Some("INVALID" | "NOT_FOUND" | "REVOKED")
        ),
        Err(_) => true,
    }
}

/// Whether the relay refused a command's answer for what is in it (larger than a document may be, or a shape it does
/// not take) rather than for who sent it.
fn answer_refused(result: &anyhow::Result<FunctionResult>) -> bool {
    match result {
        Ok(FunctionResult::ErrorMessage(_)) => true,
        Ok(other) => error_code(other).as_deref() == Some("INVALID"),
        Err(_) => false,
    }
}

/// The calls a transcript write takes. One that replaces the transcript goes even with nothing to add: its first call
/// is what clears the old one.
fn chunks_for(events: &[EventInput], replace: bool) -> Vec<&[EventInput]> {
    if events.is_empty() && replace {
        vec![&[]]
    } else {
        events.chunks(MAX_EVENTS_PER_CALL).collect()
    }
}

async fn run(
    config: LinkConfig,
    mut to_relay: mpsc::UnboundedReceiver<ToRelay>,
    from_relay: mpsc::UnboundedSender<FromRelay>,
    mut stopped: oneshot::Receiver<()>,
) {
    xai_grok_extra_ca::ensure_default_crypto_provider();
    let server = config.credentials.server.clone();
    let api = match Api::new(&server) {
        Ok(api) => api,
        Err(error) => {
            tracing::warn!(%error, "remote link: bad relay URL");
            return;
        }
    };
    let tokens = Arc::new(Tokens::new(api, config.credentials.refresh_token.clone()));
    let signed_out = |from_relay: &mpsc::UnboundedSender<FromRelay>| {
        let _ = credentials::remove();
        let _ = from_relay.send(FromRelay::SignedOut);
    };

    // A first token before connecting: no point opening a socket for a device that was signed out.
    let mut backoff = Duration::from_secs(1);
    loop {
        match tokens.get(true, &[]).await {
            Ok(_) => break,
            Err(error) if error.is_revoked() => return signed_out(&from_relay),
            Err(error) => {
                tracing::debug!(%error, "remote link: cannot get a token yet");
                let _ = from_relay.send(FromRelay::State(LinkState::Connecting));
                tokio::select! {
                    _ = tokio::time::sleep(backoff) => {}
                    _ = &mut stopped => return,
                }
                backoff = (backoff * 2).min(Duration::from_secs(60));
            }
        }
    }

    let (state_tx, state_rx) = mpsc::channel(8);
    let mut socket = follow_socket(state_rx);
    let client_id = format!("crok-{}-{}", config.app.as_str(), config.app_version);
    let mut client: ConvexClient = match ConvexClientBuilder::new(&server)
        .with_client_id(&client_id)
        .with_on_state_change(state_tx)
        .build()
        .await
    {
        Ok(client) => client,
        Err(error) => {
            tracing::warn!(%error, "remote link: cannot open the relay connection");
            return;
        }
    };
    client
        .set_auth_callback(Some(auth_callback(tokens.clone())))
        .await;

    let instance_id = uuid::Uuid::new_v4().to_string();
    let connect_args = json!({
        "instanceId": instance_id,
        "app": config.app.as_str(),
        "appVersion": config.app_version,
        "pid": f64::from(std::process::id()),
        "canAdopt": config.can_adopt,
        // Command types this process handles beyond the first relay's; `setup`: a `create` command's model and
        // thinking level are applied before its first prompt (the relay gives such a session only to a crok that does);
        // `catalog`: holding the computer's catalog, it sends what changes on disk between uploads.
        "features": ["create", "config", "git", "setup", "catalog", "attachments"],
    });
    // The relay says what it takes beyond the first relay's (`attachments`: transcript items with photos and files).
    let (host_id, takes_files) = loop {
        match client
            .mutation("bridge:connect", to_args(connect_args.clone()))
            .await
        {
            Ok(FunctionResult::Value(value)) => {
                let value = value.export();
                if let Some(id) = value.get("hostId").and_then(Value::as_str) {
                    let takes_files = value
                        .get("features")
                        .and_then(Value::as_array)
                        .is_some_and(|features| features.iter().any(|f| f == "attachments"));
                    break (id.to_string(), takes_files);
                }
            }
            Ok(other) => {
                let revoked = tokens.revoked.load(Ordering::SeqCst);
                match connect_failure(error_code(&other).as_deref(), revoked) {
                    ConnectFailure::SignedOut => return signed_out(&from_relay),
                    ConnectFailure::Reauthenticate => {
                        client
                            .set_auth_callback(Some(auth_callback(tokens.clone())))
                            .await;
                    }
                    ConnectFailure::Retry => {}
                }
                tracing::warn!(error = %describe(&other), "remote link: connect failed");
            }
            Err(error) => tracing::warn!(%error, "remote link: connect failed"),
        }
        tokio::select! {
            _ = tokio::time::sleep(Duration::from_secs(5)) => {}
            _ = &mut stopped => return,
        }
    };
    let _ = from_relay.send(FromRelay::State(LinkState::Connected));

    let mut inbox = match client
        .subscribe("bridge:inbox", to_args(json!({ "hostId": host_id })))
        .await
    {
        Ok(subscription) => subscription,
        Err(error) => {
            tracing::warn!(%error, "remote link: cannot subscribe to the inbox");
            return;
        }
    };

    // Whether the relay answered a call as the device's (`false`: `UNAUTHENTICATED`), from the inbox, the heartbeats
    // and the writes.
    let (auth_tx, mut auth_rx) = mpsc::unbounded_channel::<bool>();
    let mut auth = AuthWatch::default();
    // `bridge:connect` was answered; what the socket did since is the first thing the loop below hears.
    let mut online = true;
    // Writes run on their own task, in order, so a slow mutation never holds up the inbox.
    let (work_tx, work_rx) = mpsc::unbounded_channel::<ToRelay>();
    let writer = tokio::spawn(write_loop(
        client.clone(),
        host_id.clone(),
        takes_files,
        work_rx,
        from_relay.clone(),
        tokens.clone(),
        auth_tx.clone(),
    ));
    let mut heartbeat = tokio::time::interval(HEARTBEAT);
    heartbeat.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Delay);
    heartbeat.tick().await;
    let mut beat: Option<tokio::task::JoinHandle<()>> = None;
    // Queries this process watches as a viewer (other computers' sessions), each on its own task.
    let mut watches: HashMap<u64, tokio::task::JoinHandle<()>> = HashMap::new();

    loop {
        if tokens.revoked.load(Ordering::SeqCst) {
            writer.abort();
            watches.values().for_each(|task| task.abort());
            beat.iter().for_each(|task| task.abort());
            return signed_out(&from_relay);
        }
        tokio::select! {
            _ = &mut stopped => break,
            message = to_relay.recv() => match message {
                Some(ToRelay::Call { kind, path, args, reply }) => {
                    if !sendable(kind, online) {
                        let _ = reply.send(Err(ApiError::Transport(
                            "not connected to the relay".into(),
                        )));
                        continue;
                    }
                    let mut client = client.clone();
                    tokio::spawn(async move {
                        let args = to_args_with_nulls(args);
                        let result = match kind {
                            CallKind::Query => client.query(&path, args).await,
                            CallKind::Mutation => client.mutation(&path, args).await,
                        };
                        let _ = reply.send(call_result(result));
                    });
                }
                Some(ToRelay::Subscribe { id, path, args }) => {
                    let mut client = client.clone();
                    let from_relay = from_relay.clone();
                    let task = tokio::spawn(async move {
                        let mut subscription = match client.subscribe(&path, to_args_with_nulls(args)).await {
                            Ok(subscription) => subscription,
                            Err(error) => {
                                let result = Err(ApiError::Transport(error.to_string()));
                                let _ = from_relay.send(FromRelay::Query { id, result });
                                return;
                            }
                        };
                        while let Some(result) = subscription.next().await {
                            let result = call_result(Ok(result));
                            if from_relay.send(FromRelay::Query { id, result }).is_err() {
                                break;
                            }
                        }
                    });
                    if let Some(old) = watches.insert(id, task) {
                        old.abort();
                    }
                }
                Some(ToRelay::Unsubscribe { id }) => {
                    if let Some(task) = watches.remove(&id) {
                        task.abort();
                    }
                }
                Some(message) => { let _ = work_tx.send(message); }
                None => break,
            },
            Ok(()) = socket.changed() => {
                online = *socket.borrow_and_update();
                let _ = from_relay.send(FromRelay::State(link_state(online, auth.lost)));
            }
            Some(accepted) = auth_rx.recv() => {
                if accepted {
                    if auth.accepted() {
                        let _ = from_relay.send(FromRelay::State(link_state(online, auth.lost)));
                    }
                } else {
                    // The connection came back while no token could be had, and the client asks for one only when it
                    // reconnects: until it is given one again, every call would be refused while the socket is up.
                    let again = auth.refused(std::time::Instant::now());
                    let _ = from_relay.send(FromRelay::State(link_state(online, auth.lost)));
                    if again {
                        client
                            .set_auth_callback(Some(auth_callback(tokens.clone())))
                            .await;
                    }
                }
            }
            result = inbox.next() => match result {
                Some(FunctionResult::Value(value)) => {
                    if auth.accepted() {
                        let _ = from_relay.send(FromRelay::State(link_state(online, auth.lost)));
                    }
                    match serde_json::from_value::<Inbox>(value.export()) {
                        Ok(parsed) => { let _ = from_relay.send(FromRelay::Inbox(parsed)); }
                        Err(error) => tracing::warn!(%error, "remote link: unexpected inbox"),
                    }
                }
                Some(other) => {
                    match error_code(&other).as_deref() {
                        Some("REVOKED") => {
                            writer.abort();
                            watches.values().for_each(|task| task.abort());
                            beat.iter().for_each(|task| task.abort());
                            return signed_out(&from_relay);
                        }
                        Some("UNAUTHENTICATED") => {
                            let _ = auth_tx.send(false);
                        }
                        _ => {}
                    }
                    tracing::debug!(error = %describe(&other), "remote link: inbox error");
                }
                None => break,
            },
            _ = heartbeat.tick() => {
                if !beat_due(beat.as_ref()) {
                    continue;
                }
                let mut client = client.clone();
                let args = to_args(json!({ "hostId": host_id }));
                let tokens = tokens.clone();
                let auth_tx = auth_tx.clone();
                beat = Some(tokio::spawn(async move {
                    let Ok(result) = client.mutation("bridge:heartbeat", args).await else {
                        return;
                    };
                    match error_code(&result).as_deref() {
                        Some("REVOKED") => tokens.revoked.store(true, Ordering::SeqCst),
                        Some("UNAUTHENTICATED") => {
                            let _ = auth_tx.send(false);
                        }
                        Some(_) => {}
                        None => {
                            if matches!(result, FunctionResult::Value(_)) {
                                let _ = auth_tx.send(true);
                            }
                        }
                    }
                }));
            }
        }
    }
    writer.abort();
    watches.values().for_each(|task| task.abort());
    beat.iter().for_each(|task| task.abort());
    // A clean exit marks the host and its sessions offline at once instead of after the 90 s heartbeat timeout.
    let _ = tokio::time::timeout(
        Duration::from_secs(3),
        client.mutation("bridge:disconnect", to_args(json!({ "hostId": host_id }))),
    )
    .await;
}

async fn write_loop(
    mut client: ConvexClient,
    host_id: String,
    takes_files: bool,
    mut work: mpsc::UnboundedReceiver<ToRelay>,
    from_relay: mpsc::UnboundedSender<FromRelay>,
    tokens: Arc<Tokens>,
    auth: mpsc::UnboundedSender<bool>,
) {
    let mut doc_ids: HashMap<String, String> = HashMap::new();
    // Writes wait here while the previous one is out. Each takes a round trip, so a far relay can answer slower than a
    // busy turn changes; what piles up meanwhile is folded, and the newest state is never more than a few writes away.
    let mut backlog: VecDeque<ToRelay> = VecDeque::new();
    loop {
        if backlog.is_empty() {
            match work.recv().await {
                Some(message) => backlog.push_back(message),
                None => break,
            }
        }
        while let Ok(message) = work.try_recv() {
            backlog.push_back(message);
        }
        fold_backlog(&mut backlog, &doc_ids);
        let Some(message) = backlog.pop_front() else {
            continue;
        };
        let fields_of = match &message {
            ToRelay::UpsertSession { session_id, .. } => Some(session_id.clone()),
            _ => None,
        };
        let events_of = match &message {
            ToRelay::PushEvents { session_id, .. } => Some(session_id.clone()),
            _ => None,
        };
        let result = match message {
            ToRelay::UpsertSession { session_id, fields } => {
                let args = json!({ "hostId": host_id, "sessionId": session_id, "fields": fields });
                let result = client.mutation("bridge:upsertSession", to_args(args)).await;
                if let Ok(FunctionResult::Value(value)) = &result {
                    let value = value.clone().export();
                    if let Some(doc) = value.get("sessionDocId").and_then(Value::as_str) {
                        doc_ids.insert(session_id.clone(), doc.to_string());
                        let _ = from_relay.send(FromRelay::Registered {
                            session_id,
                            created: value
                                .get("created")
                                .and_then(Value::as_bool)
                                .unwrap_or(false),
                            event_seq: value.get("eventSeq").and_then(Value::as_f64).unwrap_or(0.0),
                        });
                    }
                }
                result
            }
            ToRelay::SetBranch { session_id, branch } => {
                let args = json!({ "hostId": host_id, "sessionId": session_id, "branch": branch });
                client.mutation("bridge:setBranch", to_args(args)).await
            }
            ToRelay::PushEvents {
                session_id,
                events,
                replace,
            } => {
                let Some(doc) = doc_ids.get(&session_id).cloned() else {
                    tracing::debug!(%session_id, "remote link: events for an unregistered session");
                    continue;
                };
                let events = if takes_files {
                    events
                } else {
                    without_attachments(events)
                };
                let mut last = Ok(FunctionResult::Value(convex::Value::Null));
                for (index, chunk) in chunks_for(&events, replace).into_iter().enumerate() {
                    let args = json!({
                        "hostId": host_id,
                        "sessionDocId": doc,
                        "replace": replace && index == 0,
                        "events": chunk,
                    });
                    last = client.mutation("bridge:pushEvents", to_args(args)).await;
                    if !matches!(last, Ok(FunctionResult::Value(_))) {
                        break;
                    }
                }
                last
            }
            ToRelay::PatchEvents { target, events } => {
                let doc = match target {
                    PatchTarget::Doc(doc) => Some(doc),
                    PatchTarget::Session(session_id) => doc_ids.get(&session_id).cloned(),
                };
                let Some(doc) = doc.filter(|_| takes_files) else {
                    continue;
                };
                let mut last = Ok(FunctionResult::Value(convex::Value::Null));
                for chunk in events.chunks(MAX_EVENTS_PER_CALL) {
                    let args = json!({
                        "hostId": host_id,
                        "sessionDocId": doc,
                        "onlyExisting": true,
                        "events": chunk,
                    });
                    last = client.mutation("bridge:pushEvents", to_args(args)).await;
                    if !matches!(last, Ok(FunctionResult::Value(_))) {
                        break;
                    }
                }
                last
            }
            ToRelay::CloseSession { session_id } => {
                let args = json!({ "hostId": host_id, "sessionId": session_id });
                client.mutation("bridge:closeSession", to_args(args)).await
            }
            ToRelay::Claim { command_id, reply } => {
                let args = json!({ "hostId": host_id, "commandId": command_id });
                let result = client.mutation("bridge:claimCommand", to_args(args)).await;
                let _ = reply.send(claim_outcome(&result));
                result
            }
            ToRelay::Complete {
                command_id,
                outcome,
                result,
                error,
            } => {
                let has_answer = result.is_some();
                let args = json!({
                    "hostId": host_id,
                    "commandId": command_id,
                    "status": outcome,
                    "result": result,
                    "error": error,
                });
                let completed = client
                    .mutation("bridge:completeCommand", to_args(args))
                    .await;
                if has_answer && answer_refused(&completed) {
                    // The command would stay "delivered" for good and its sender wait for nothing: it fails instead.
                    let error = completed.as_ref().map(describe).unwrap_or_default();
                    tracing::warn!(%command_id, %error, "remote link: the relay refused a command's answer");
                    let args = json!({
                        "hostId": host_id,
                        "commandId": command_id,
                        "status": CommandOutcome::Failed,
                        "error": ANSWER_REFUSED,
                    });
                    client
                        .mutation("bridge:completeCommand", to_args(args))
                        .await
                } else {
                    completed
                }
            }
            ToRelay::BeginCatalog { reply } => {
                let args = json!({ "hostId": host_id });
                let result = client.mutation("bridge:beginCatalog", to_args(args)).await;
                let sync_id = match &result {
                    Ok(FunctionResult::Value(value)) => value
                        .clone()
                        .export()
                        .get("syncId")
                        .and_then(Value::as_str)
                        .map(str::to_owned),
                    _ => None,
                };
                let _ = reply.send(sync_id);
                result
            }
            ToRelay::Catalog {
                sync_id,
                entries,
                reply,
            } => {
                let result = upload_catalog(&mut client, &host_id, &sync_id, &entries).await;
                let _ = reply.send(catalog_outcome(&result));
                result
            }
            ToRelay::CatalogUpdate {
                sync_id,
                entries,
                removed,
                reply,
            } => {
                let result =
                    update_catalog(&mut client, &host_id, &sync_id, &entries, &removed).await;
                let _ = reply.send(catalog_outcome(&result));
                result
            }
            ToRelay::PushHistory {
                session_doc_id,
                command_id,
                events,
                preview,
            } => {
                let events = if takes_files {
                    events
                } else {
                    without_attachments(events)
                };
                let pushed =
                    push_history(&mut client, &host_id, &session_doc_id, &events, preview).await;
                let (status, error) = match &pushed {
                    Ok(FunctionResult::Value(_)) => ("done", None),
                    Ok(other) => ("failed", Some(describe(other))),
                    Err(error) => ("failed", Some(error.to_string())),
                };
                let args = json!({
                    "hostId": host_id,
                    "commandId": command_id,
                    "status": status,
                    "error": error,
                });
                let completed = client
                    .mutation("bridge:completeCommand", to_args(args))
                    .await;
                if matches!(pushed, Ok(FunctionResult::Value(_))) {
                    completed
                } else {
                    pushed
                }
            }
            ToRelay::SetPending {
                session_id,
                pending,
            } => {
                let args =
                    json!({ "hostId": host_id, "sessionId": session_id, "pending": pending });
                client.mutation("bridge:setPending", to_args(args)).await
            }
            ToRelay::BindSession {
                session_doc_id,
                session_id,
                reply,
            } => {
                let args = json!({
                    "hostId": host_id,
                    "sessionDocId": session_doc_id,
                    "sessionId": session_id,
                });
                let result = client.mutation("bridge:bindSession", to_args(args)).await;
                let outcome = match &result {
                    Ok(FunctionResult::Value(_)) => {
                        doc_ids.insert(session_id, session_doc_id);
                        Ok(())
                    }
                    Ok(other) => Err(describe(other)),
                    Err(error) => Err(error.to_string()),
                };
                let _ = reply.send(outcome);
                result
            }
            ToRelay::SetModels { models } => {
                let args = json!({ "hostId": host_id, "models": models });
                client.mutation("bridge:setModels", to_args(args)).await
            }
            ToRelay::SetCommands {
                session_id,
                commands,
            } => {
                let args =
                    json!({ "hostId": host_id, "sessionId": session_id, "commands": commands });
                client.mutation("bridge:setCommands", to_args(args)).await
            }
            // Handled by the run loop, beside the writes.
            ToRelay::Call { .. } | ToRelay::Subscribe { .. } | ToRelay::Unsubscribe { .. } => {
                continue;
            }
        };
        if let Some(session_id) = fields_of
            && !matches!(result, Ok(FunctionResult::Value(_)))
        {
            let _ = from_relay.send(FromRelay::FieldsLost { session_id });
        }
        if let Some(session_id) = events_of
            && events_lost(&result)
        {
            let _ = from_relay.send(FromRelay::EventsLost { session_id });
        }
        match result {
            Ok(FunctionResult::Value(_)) => {}
            Ok(other) => {
                let code = error_code(&other);
                if code.as_deref() == Some("REVOKED") {
                    tokens.revoked.store(true, Ordering::SeqCst);
                }
                if code.as_deref() == Some("UNAUTHENTICATED") {
                    let _ = auth.send(false);
                }
                // A write the relay refuses as invalid (a limit, a shape it does not take) fails the same way every
                // time: say so where it can be found.
                if code.as_deref() == Some("INVALID") {
                    tracing::warn!(error = %describe(&other), "remote link: the relay refused a write");
                } else {
                    tracing::debug!(error = %describe(&other), "remote link: write failed");
                }
            }
            Err(error) => tracing::debug!(%error, "remote link: write failed"),
        }
    }
}

/// Folds the writes waiting in `backlog`. Between two writes that must keep their place (claims, completions, closes, a
/// replaced transcript, …), each session's field updates become one upsert with the latest value of every field, and its
/// transcript items one push with each item once, in its latest state. They go where the session's first upsert and
/// first push were. A session the relay has given no row yet (not in `registered`) keeps its writes as they are: its
/// first upsert creates the row.
fn fold_backlog(backlog: &mut VecDeque<ToRelay>, registered: &HashMap<String, String>) {
    if backlog.len() < 2 {
        return;
    }
    let mut folded: VecDeque<ToRelay> = VecDeque::with_capacity(backlog.len());
    // Where each session's upsert and push went since the last write that keeps its place.
    let mut upserts: HashMap<String, usize> = HashMap::new();
    let mut pushes: HashMap<String, usize> = HashMap::new();
    for message in backlog.drain(..) {
        match message {
            ToRelay::UpsertSession { session_id, fields }
                if registered.contains_key(&session_id) =>
            {
                let at = upserts.get(&session_id).copied();
                if let Some(ToRelay::UpsertSession {
                    fields: earlier, ..
                }) = at.and_then(|at| folded.get_mut(at))
                {
                    earlier.merge(*fields);
                } else {
                    upserts.insert(session_id.clone(), folded.len());
                    folded.push_back(ToRelay::UpsertSession { session_id, fields });
                }
            }
            ToRelay::PushEvents {
                session_id,
                events,
                replace: false,
            } if registered.contains_key(&session_id) => {
                let at = pushes.get(&session_id).copied();
                if let Some(ToRelay::PushEvents {
                    events: earlier, ..
                }) = at.and_then(|at| folded.get_mut(at))
                {
                    merge_events(earlier, events);
                } else {
                    pushes.insert(session_id.clone(), folded.len());
                    folded.push_back(ToRelay::PushEvents {
                        session_id,
                        events,
                        replace: false,
                    });
                }
            }
            other => {
                upserts.clear();
                pushes.clear();
                folded.push_back(other);
            }
        }
    }
    *backlog = folded;
}

/// Adds `later` to `events`: an item already there (same key) takes its later state where it is, new ones go last.
fn merge_events(events: &mut Vec<EventInput>, later: Vec<EventInput>) {
    let mut at: HashMap<String, usize> = events
        .iter()
        .enumerate()
        .map(|(index, event)| (event.key.clone(), index))
        .collect();
    for event in later {
        match at.get(&event.key).and_then(|index| events.get_mut(*index)) {
            Some(existing) => *existing = event,
            None => {
                at.insert(event.key.clone(), events.len());
                events.push(event);
            }
        }
    }
}

/// Uploads the catalog in batches, then ends it with every id listed (the relay drops offline sessions missing from it).
/// Stops at the first failure: an upload another process took over answers `EXPIRED`.
async fn upload_catalog(
    client: &mut ConvexClient,
    host_id: &str,
    sync_id: &str,
    entries: &[CatalogEntry],
) -> anyhow::Result<FunctionResult> {
    for chunk in entries.chunks(MAX_CATALOG_PER_CALL) {
        let args = json!({ "hostId": host_id, "syncId": sync_id, "sessions": chunk });
        let result = client
            .mutation("bridge:catalogBatch", to_args(args))
            .await?;
        if !matches!(result, FunctionResult::Value(_)) {
            return Ok(result);
        }
    }
    let ids: Vec<&str> = entries.iter().map(|e| e.session_id.as_str()).collect();
    let args = json!({ "hostId": host_id, "syncId": sync_id, "sessionIds": ids });
    client.mutation("bridge:finishCatalog", to_args(args)).await
}

/// Sends what changed on disk since the last upload or update, in as many calls as it takes. Stops at the first
/// failure: one that another process took the catalog from answers `EXPIRED`.
async fn update_catalog(
    client: &mut ConvexClient,
    host_id: &str,
    sync_id: &str,
    entries: &[CatalogEntry],
    removed: &[String],
) -> anyhow::Result<FunctionResult> {
    let entry_chunks: Vec<&[CatalogEntry]> = entries.chunks(MAX_CATALOG_PER_CALL).collect();
    let removed_chunks: Vec<&[String]> = removed.chunks(MAX_CATALOG_REMOVED_PER_CALL).collect();
    let mut result = FunctionResult::Value(convex::Value::Null);
    for index in 0..entry_chunks.len().max(removed_chunks.len()) {
        let args = json!({
            "hostId": host_id,
            "syncId": sync_id,
            "sessions": entry_chunks.get(index).copied().unwrap_or_default(),
            "removed": removed_chunks.get(index).copied().unwrap_or_default(),
        });
        result = client
            .mutation("bridge:catalogUpdate", to_args(args))
            .await?;
        if !matches!(result, FunctionResult::Value(_)) {
            break;
        }
    }
    Ok(result)
}

/// Replaces a session's transcript on the relay; the first call clears the old one even when there is nothing to add,
/// and the last sets the list's preview.
async fn push_history(
    client: &mut ConvexClient,
    host_id: &str,
    session_doc_id: &str,
    events: &[EventInput],
    preview: Option<(EventKind, String)>,
) -> anyhow::Result<FunctionResult> {
    let chunks = chunks_for(events, true);
    let last = chunks.len().saturating_sub(1);
    let mut result = FunctionResult::Value(convex::Value::Null);
    for (index, chunk) in chunks.into_iter().enumerate() {
        let (preview_kind, preview_text) = match (&preview, index == last) {
            (Some((kind, text)), true) => (Some(*kind), Some(text.clone())),
            _ => (None, None),
        };
        let args = json!({
            "hostId": host_id,
            "sessionDocId": session_doc_id,
            "replace": index == 0,
            "events": chunk,
            "preview": preview_text,
            "previewKind": preview_kind,
        });
        result = client.mutation("bridge:pushEvents", to_args(args)).await?;
        if !matches!(result, FunctionResult::Value(_)) {
            break;
        }
    }
    Ok(result)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_drop_nulls_and_keep_floats() {
        let args =
            to_args(json!({"a": null, "b": 1.5, "c": {"d": null, "e": "x"}, "f": [1.0, null]}));
        assert!(!args.contains_key("a"));
        assert_eq!(args.get("b"), Some(&convex::Value::Float64(1.5)));
        let c = args.get("c").unwrap().clone().export();
        assert_eq!(c, json!({"e": "x"}));
        assert!(args.contains_key("f"));
    }

    #[test]
    fn viewer_args_keep_nulls() {
        let args =
            to_args_with_nulls(json!({"paginationOpts": {"numItems": 40.0, "cursor": null}}));
        let opts = args.get("paginationOpts").unwrap().clone().export();
        assert_eq!(opts, json!({"numItems": 40.0, "cursor": null}));
    }

    fn unreachable() -> ApiError {
        ApiError::Transport("cannot reach the relay".into())
    }

    fn access(token: &str, good_for_ms: f64) -> AccessToken {
        AccessToken {
            device_id: "device".into(),
            access_token: token.into(),
            access_token_expires_at: crate::types::now_ms() + good_for_ms,
        }
    }

    /// Tokens whose refresh answers with `answers` in turn, then as an unreachable relay, and the count of its calls.
    fn tokens(
        answers: Vec<Result<AccessToken, ApiError>>,
    ) -> (Tokens, Arc<std::sync::atomic::AtomicUsize>) {
        let calls = Arc::new(std::sync::atomic::AtomicUsize::new(0));
        let counted = calls.clone();
        let answers = Mutex::new(VecDeque::from(answers));
        let tokens = Tokens::with_refresh(Box::new(move || {
            counted.fetch_add(1, Ordering::SeqCst);
            let answer = answers
                .lock()
                .unwrap()
                .pop_front()
                .unwrap_or_else(|| Err(unreachable()));
            Box::pin(async move { answer })
        }));
        (tokens, calls)
    }

    const SOON: [Duration; 3] = [Duration::from_millis(1); 3];

    #[tokio::test]
    async fn a_token_that_is_still_good_serves_while_the_relay_cannot_be_asked() {
        let (tokens, calls) = tokens(vec![Ok(access("first", 60_000.0))]);
        assert_eq!(tokens.get(true, &[]).await.unwrap(), "first");
        // A reconnect asks for a new one (`force`); so does a token this near its end.
        assert_eq!(tokens.get(true, &[]).await.unwrap(), "first");
        assert_eq!(tokens.get(false, &[]).await.unwrap(), "first");
        assert_eq!(calls.load(Ordering::SeqCst), 3);
        assert!(!tokens.revoked.load(Ordering::SeqCst));
    }

    #[tokio::test]
    async fn without_a_good_token_the_refresh_is_tried_again() {
        let (tokens, calls) = tokens(vec![
            Err(unreachable()),
            Err(unreachable()),
            Ok(access("fresh", 3_600_000.0)),
        ]);
        assert_eq!(tokens.get(true, &SOON).await.unwrap(), "fresh");
        assert_eq!(calls.load(Ordering::SeqCst), 3);
    }

    #[tokio::test]
    async fn an_expired_token_is_not_handed_out() {
        let (tokens, calls) = tokens(vec![Ok(access("old", -1_000.0))]);
        assert_eq!(tokens.get(true, &[]).await.unwrap(), "old");
        let failure = tokens.get(true, &SOON).await.unwrap_err();
        assert!(!failure.is_revoked());
        // The first try and one after each wait.
        assert_eq!(calls.load(Ordering::SeqCst), 1 + 1 + SOON.len());
    }

    #[tokio::test]
    async fn a_signed_out_device_gets_no_token_and_no_second_try() {
        let revoked = ApiError::Function {
            code: Some("REVOKED".into()),
            message: "This device was signed out.".into(),
        };
        let (tokens, calls) = tokens(vec![Ok(access("first", 3_600_000.0)), Err(revoked)]);
        assert_eq!(tokens.get(true, &[]).await.unwrap(), "first");
        assert!(tokens.get(true, &SOON).await.unwrap_err().is_revoked());
        assert!(tokens.revoked.load(Ordering::SeqCst));
        assert_eq!(calls.load(Ordering::SeqCst), 2);
    }

    #[test]
    fn only_a_sign_out_the_relay_states_costs_the_device_its_credentials() {
        use ConnectFailure::{Reauthenticate, Retry, SignedOut};
        assert_eq!(connect_failure(Some("REVOKED"), false), SignedOut);
        assert_eq!(
            connect_failure(Some("UNAUTHENTICATED"), false),
            Reauthenticate
        );
        // The connection has no token because the refresh was answered `REVOKED`.
        assert_eq!(connect_failure(Some("UNAUTHENTICATED"), true), SignedOut);
        assert_eq!(connect_failure(Some("INVALID"), false), Retry);
        assert_eq!(connect_failure(None, false), Retry);
    }

    #[test]
    fn a_connection_without_its_token_is_not_connected_and_gets_it_again_at_a_pace() {
        let start = std::time::Instant::now();
        let mut auth = AuthWatch::default();
        assert_eq!(link_state(true, auth.lost), LinkState::Connected);
        assert!(auth.refused(start));
        assert_eq!(link_state(true, auth.lost), LinkState::Connecting);
        // Every write is refused meanwhile: one new token is enough for them all.
        assert!(!auth.refused(start + Duration::from_secs(1)));
        assert!(auth.refused(start + REAUTH_EVERY));
        assert!(auth.accepted());
        assert!(!auth.accepted());
        assert_eq!(link_state(true, auth.lost), LinkState::Connected);
        assert_eq!(link_state(false, auth.lost), LinkState::Connecting);
    }

    #[test]
    fn a_mutation_is_not_left_waiting_for_the_connection() {
        assert!(sendable(CallKind::Mutation, true));
        assert!(!sendable(CallKind::Mutation, false));
        // A query changes nothing however late it runs.
        assert!(sendable(CallKind::Query, false));
    }

    #[tokio::test]
    async fn the_sockets_latest_state_is_kept_however_many_came_before() {
        // The size of the queue the client is given: without a reader it holds 8 states and drops the rest.
        let (states, queue) = mpsc::channel(8);
        let mut socket = follow_socket(queue);
        for _ in 0..20 {
            let _ = states.try_send(WebSocketState::Connecting);
            tokio::task::yield_now().await;
        }
        assert!(states.try_send(WebSocketState::Connected).is_ok());
        let online =
            tokio::time::timeout(Duration::from_secs(5), socket.wait_for(|online| *online))
                .await
                .expect("the state arrives")
                .map(|online| *online);
        assert_eq!(online.ok(), Some(true));
    }

    #[tokio::test]
    async fn a_heartbeat_waits_for_the_one_before_it() {
        assert!(beat_due(None));
        let (answer, answered) = oneshot::channel::<()>();
        let out = tokio::spawn(async move {
            let _ = answered.await;
        });
        tokio::task::yield_now().await;
        assert!(!beat_due(Some(&out)));
        drop(answer);
        while !out.is_finished() {
            tokio::task::yield_now().await;
        }
        assert!(beat_due(Some(&out)));
    }

    /// An error a relay function threw with `code`.
    fn refusal(code: &str) -> anyhow::Result<FunctionResult> {
        let data = convex::Value::try_from(json!({ "code": code, "message": "No." })).unwrap();
        Ok(FunctionResult::ConvexError(convex::ConvexError {
            message: "No.".into(),
            data,
        }))
    }

    fn value(value: Value) -> anyhow::Result<FunctionResult> {
        Ok(FunctionResult::Value(
            convex::Value::try_from(value).unwrap(),
        ))
    }

    fn server_error() -> anyhow::Result<FunctionResult> {
        Ok(FunctionResult::ErrorMessage("Server Error".into()))
    }

    #[test]
    fn a_claim_that_failed_is_told_from_a_command_another_crok_took() {
        assert_eq!(claim_outcome(&value(json!(true))), ClaimOutcome::Claimed);
        assert_eq!(claim_outcome(&value(json!(false))), ClaimOutcome::Taken);
        assert_eq!(
            claim_outcome(&refusal("UNAUTHENTICATED")),
            ClaimOutcome::Failed
        );
        assert_eq!(claim_outcome(&server_error()), ClaimOutcome::Failed);
        assert_eq!(
            claim_outcome(&Err(anyhow::anyhow!("closed"))),
            ClaimOutcome::Failed
        );
    }

    #[test]
    fn a_lost_transcript_write_is_reported_unless_sending_it_again_cannot_help() {
        assert!(!events_lost(&value(json!(null))));
        assert!(events_lost(&refusal("UNAUTHENTICATED")));
        assert!(events_lost(&server_error()));
        assert!(events_lost(&Err(anyhow::anyhow!("closed"))));
        assert!(!events_lost(&refusal("INVALID")));
        assert!(!events_lost(&refusal("NOT_FOUND")));
        assert!(!events_lost(&refusal("REVOKED")));
    }

    #[test]
    fn an_answer_the_relay_cannot_store_is_told_from_a_host_it_does_not_take() {
        // Over the size of a document: the relay's own failure, with no code.
        assert!(answer_refused(&server_error()));
        assert!(answer_refused(&refusal("INVALID")));
        assert!(!answer_refused(&value(json!(null))));
        assert!(!answer_refused(&refusal("UNAUTHENTICATED")));
        assert!(!answer_refused(&refusal("NOT_FOUND")));
        assert!(!answer_refused(&Err(anyhow::anyhow!("closed"))));
    }

    #[test]
    fn replacing_a_transcript_with_nothing_still_takes_a_call() {
        assert_eq!(chunks_for(&[], true).len(), 1);
        assert!(chunks_for(&[], false).is_empty());
        let events: Vec<EventInput> = (0..MAX_EVENTS_PER_CALL + 1)
            .map(|index| event(&format!("k{index}"), "x"))
            .collect();
        let sizes: Vec<usize> = chunks_for(&events, true)
            .iter()
            .map(|chunk| chunk.len())
            .collect();
        assert_eq!(sizes, [MAX_EVENTS_PER_CALL, 1]);
    }

    fn event(key: &str, text: &str) -> EventInput {
        EventInput {
            key: key.into(),
            kind: EventKind::Assistant,
            text: text.into(),
            title: None,
            tool_kind: None,
            status: None,
            origin: None,
            command_id: None,
            from_label: None,
            attachments: None,
            at: 1.0,
        }
    }

    fn upsert(
        session: &str,
        status: Option<crate::types::SessionStatus>,
        preview: Option<&str>,
    ) -> ToRelay {
        ToRelay::UpsertSession {
            session_id: session.into(),
            fields: Box::new(SessionFields {
                status,
                preview: preview.map(str::to_owned),
                ..SessionFields::default()
            }),
        }
    }

    fn push(session: &str, events: Vec<EventInput>) -> ToRelay {
        ToRelay::PushEvents {
            session_id: session.into(),
            events,
            replace: false,
        }
    }

    fn registered(sessions: &[&str]) -> HashMap<String, String> {
        sessions
            .iter()
            .map(|s| (s.to_string(), format!("doc-{s}")))
            .collect()
    }

    /// What a folded backlog holds, in order: `U s status preview`, `P s key=text…`, or another write's name.
    fn shape(backlog: &VecDeque<ToRelay>) -> Vec<String> {
        backlog
            .iter()
            .map(|message| match message {
                ToRelay::UpsertSession { session_id, fields } => format!(
                    "U {session_id} {:?} {}",
                    fields.status,
                    fields.preview.as_deref().unwrap_or("-")
                ),
                ToRelay::PushEvents {
                    session_id,
                    events,
                    replace,
                } => format!(
                    "P{} {session_id} {}",
                    if *replace { "!" } else { "" },
                    events
                        .iter()
                        .map(|e| format!("{}={}", e.key, e.text))
                        .collect::<Vec<_>>()
                        .join(",")
                ),
                ToRelay::Complete { command_id, .. } => format!("C {command_id}"),
                other => format!("{other:?}"),
            })
            .collect()
    }

    #[test]
    fn a_busy_sessions_backlog_folds_into_one_push_and_one_upsert_with_the_latest_state() {
        use crate::types::SessionStatus::{Idle, Running};
        let mut backlog: VecDeque<ToRelay> = VecDeque::from(vec![
            push("s", vec![event("a", "He")]),
            upsert("s", Some(Running), None),
            push("s", vec![event("a", "Hello"), event("b", "ls")]),
            push("t", vec![event("x", "other")]),
            upsert("s", None, Some("Hello")),
            push("s", vec![event("b", "ls -la"), event("c", "Done")]),
            upsert("s", Some(Idle), Some("Done")),
        ]);
        fold_backlog(&mut backlog, &registered(&["s", "t"]));
        assert_eq!(
            shape(&backlog),
            [
                "P s a=Hello,b=ls -la,c=Done",
                "U s Some(Idle) Done",
                "P t x=other",
            ]
        );
    }

    #[test]
    fn writes_that_keep_their_place_are_never_crossed() {
        use crate::types::SessionStatus::{Idle, Running};
        let mut backlog: VecDeque<ToRelay> = VecDeque::from(vec![
            upsert("s", Some(Running), None),
            push("s", vec![event("a", "Hi")]),
            ToRelay::Complete {
                command_id: "c1".into(),
                outcome: CommandOutcome::Done,
                result: None,
                error: None,
            },
            push("s", vec![event("a", "Hi there")]),
            upsert("s", Some(Idle), None),
            ToRelay::PushEvents {
                session_id: "s".into(),
                events: vec![event("z", "history")],
                replace: true,
            },
            push("s", vec![event("b", "new")]),
        ]);
        fold_backlog(&mut backlog, &registered(&["s"]));
        assert_eq!(
            shape(&backlog),
            [
                "U s Some(Running) -",
                "P s a=Hi",
                "C c1",
                "P s a=Hi there",
                "U s Some(Idle) -",
                "P! s z=history",
                "P s b=new",
            ]
        );
    }

    #[test]
    fn a_session_without_a_row_keeps_its_writes() {
        use crate::types::SessionStatus::{Idle, Running};
        let mut backlog: VecDeque<ToRelay> = VecDeque::from(vec![
            upsert("new", Some(Running), None),
            upsert("new", Some(Idle), None),
        ]);
        fold_backlog(&mut backlog, &registered(&[]));
        assert_eq!(
            shape(&backlog),
            ["U new Some(Running) -", "U new Some(Idle) -"]
        );
    }

    /// Relay answers become plain JSON or the relay's `{code, message}`; a dropped connection is a transport
    /// failure (retried), never a function error.
    #[test]
    fn call_results_keep_the_relays_code_and_message() {
        assert_eq!(
            call_result(value(json!({"a": 1.0}))).unwrap(),
            json!({"a": 1.0})
        );
        let error = call_result(refusal("OFFLINE")).unwrap_err();
        assert_eq!(error.code(), Some("OFFLINE"));
        assert_eq!(error.to_string(), "No.");
        let error = call_result(server_error()).unwrap_err();
        assert!(matches!(error, ApiError::Function { code: None, .. }));
        assert_eq!(error.to_string(), "Server Error");
        let error = call_result(Err(anyhow::anyhow!("socket closed"))).unwrap_err();
        assert!(matches!(error, ApiError::Transport(_)));
        assert_eq!(error.to_string(), "socket closed");

        // An error whose data carries no message falls back to the error's own.
        let data = convex::Value::try_from(json!({ "code": "INVALID" })).unwrap();
        let bare = Ok(FunctionResult::ConvexError(convex::ConvexError {
            message: "Uncaught ConvexError".into(),
            data,
        }));
        let error = call_result(bare).unwrap_err();
        assert_eq!(error.code(), Some("INVALID"));
        assert_eq!(error.to_string(), "Uncaught ConvexError");
    }

    #[test]
    fn error_codes_and_descriptions() {
        let Ok(refused) = refusal("REVOKED") else {
            unreachable!()
        };
        assert_eq!(error_code(&refused).as_deref(), Some("REVOKED"));
        assert_eq!(describe(&refused), "No.");
        let Ok(failed) = server_error() else {
            unreachable!()
        };
        assert_eq!(error_code(&failed), None);
        assert_eq!(describe(&failed), "Server Error");
        let Ok(fine) = value(json!(1.0)) else {
            unreachable!()
        };
        assert_eq!(error_code(&fine), None);
        assert_eq!(describe(&fine), "");
    }

    #[test]
    fn catalog_uploads_are_done_refused_or_failed() {
        assert_eq!(catalog_outcome(&value(json!(null))), CatalogOutcome::Done);
        assert_eq!(
            catalog_outcome(&refusal("EXPIRED")),
            CatalogOutcome::Refused
        );
        assert_eq!(catalog_outcome(&server_error()), CatalogOutcome::Refused);
        assert_eq!(
            catalog_outcome(&Err(anyhow::anyhow!("closed"))),
            CatalogOutcome::Failed
        );
    }

    /// A relay that does not take attachments gets the items without them rather than refusing the whole write.
    #[test]
    fn attachments_are_left_out_for_an_older_relay() {
        let mut with = event("k", "look");
        with.attachments = Some(vec![crate::types::Attachment {
            storage_id: Some("st".into()),
            thumb_id: None,
            name: "a.png".into(),
            mime_type: "image/png".into(),
            size: 1.0,
            kind: crate::types::AttachmentKind::Image,
            width: None,
            height: None,
            url: None,
            thumb_url: None,
        }]);
        let stripped = without_attachments(vec![with.clone(), event("j", "plain")]);
        assert!(stripped.iter().all(|event| event.attachments.is_none()));
        assert_eq!(stripped[0].text, "look");
        assert_eq!(stripped.len(), 2);
    }

    #[test]
    fn merged_events_keep_their_first_place_and_take_their_latest_state() {
        let mut events = vec![event("a", "1"), event("b", "1")];
        merge_events(
            &mut events,
            vec![event("c", "1"), event("a", "2"), event("c", "2")],
        );
        let shape: Vec<String> = events
            .iter()
            .map(|e| format!("{}={}", e.key, e.text))
            .collect();
        assert_eq!(shape, ["a=2", "b=1", "c=2"]);
    }

    #[test]
    fn arguments_must_be_an_object() {
        assert!(to_args(json!([1, 2])).is_empty());
        assert!(to_args(json!("x")).is_empty());
        assert!(to_args_with_nulls(json!(null)).is_empty());
        // Nested nulls in arrays of objects are dropped too.
        let args = to_args(json!({"list": [{"a": null, "b": true}]}));
        assert_eq!(
            args.get("list").unwrap().clone().export(),
            json!([{"b": true}])
        );
    }

    #[test]
    fn a_backlog_of_one_or_of_unregistered_sessions_is_left_alone() {
        use crate::types::SessionStatus::Idle;
        let mut one: VecDeque<ToRelay> = VecDeque::from(vec![upsert("s", Some(Idle), None)]);
        fold_backlog(&mut one, &registered(&["s"]));
        assert_eq!(shape(&one), ["U s Some(Idle) -"]);

        let mut pushes: VecDeque<ToRelay> = VecDeque::from(vec![
            push("new", vec![event("a", "1")]),
            push("new", vec![event("a", "2")]),
        ]);
        fold_backlog(&mut pushes, &registered(&["other"]));
        assert_eq!(shape(&pushes), ["P new a=1", "P new a=2"]);
    }

    /// A cached token serves only while it is good for longer than the margin asked for.
    #[tokio::test]
    async fn a_cached_token_is_used_until_near_its_end() {
        let (tokens, calls) = tokens(vec![Ok(access("fresh", 60.0 * 60.0 * 1000.0))]);
        assert_eq!(tokens.cached(0.0), None);
        assert_eq!(tokens.get(false, &[]).await.unwrap(), "fresh");
        assert_eq!(tokens.cached(REFRESH_MARGIN_MS).as_deref(), Some("fresh"));
        // Not forced and still good: no second refresh.
        assert_eq!(tokens.get(false, &[]).await.unwrap(), "fresh");
        assert_eq!(calls.load(Ordering::SeqCst), 1);
        assert_eq!(tokens.cached(2.0 * 60.0 * 60.0 * 1000.0), None);
    }
}
