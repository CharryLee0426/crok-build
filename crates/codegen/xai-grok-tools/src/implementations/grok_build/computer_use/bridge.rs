//! Authenticated loopback bridge between `crok` (Rust harness/TUI) and `Crok Desktop.app`
//! (native Swift ScreenCaptureKit + Accessibility + Skydive Companion Overlay + ConfirmPill).
//!
//! Security model (inspired by Freefall's owner-token protocol):
//! - Listens strictly on loopback `127.0.0.1`.
//! - Authenticates with a per-launch random hex token (`CROK_COMPUTER_BRIDGE_TOKEN` env var or
//!   `$CROK_HOME/computer-bridge.json` written mode 0600 by Crok Desktop).
//! - Newline-delimited JSON-RPC 2.0 frames over TCP; never exposes secrets on the wire or in logs.

use std::net::SocketAddr;
use std::path::PathBuf;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tokio::io::{AsyncBufReadExt as _, AsyncWriteExt as _, BufReader};
use tokio::net::TcpStream;

use super::commands::ComputerCommand;
use super::config::ComputerParams;
use super::elements::ElementInfo;

pub const BRIDGE_URL_ENV: &str = "CROK_COMPUTER_BRIDGE_URL";
pub const BRIDGE_TOKEN_ENV: &str = "CROK_COMPUTER_BRIDGE_TOKEN";

/// Discovery file written by Crok Desktop (mode `0600`) when its companion bridge is active.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeDiscovery {
    pub url: String,
    pub token: String,
    pub pid: u32,
}

impl BridgeDiscovery {
    pub fn default_path() -> PathBuf {
        crate::util::grok_home::grok_home().join("computer-bridge.json")
    }

    /// Resolve bridge target from environment first (direct child of Crok Desktop), then
    /// fallback to `$CROK_HOME/computer-bridge.json` if its owner PID is still alive.
    pub fn discover(explicit_url: Option<&str>) -> Option<Self> {
        if let (Ok(url), Ok(token)) = (
            std::env::var(BRIDGE_URL_ENV),
            std::env::var(BRIDGE_TOKEN_ENV),
        ) && !url.trim().is_empty()
            && !token.trim().is_empty()
        {
            return Some(Self {
                url: explicit_url.unwrap_or(url.trim()).to_owned(),
                token: token.trim().to_owned(),
                pid: 0,
            });
        }
        let raw = std::fs::read_to_string(Self::default_path()).ok()?;
        let parsed: Self = serde_json::from_str(&raw).ok()?;
        if parsed.url.trim().is_empty() || parsed.token.trim().is_empty() {
            return None;
        }
        #[cfg(unix)]
        if parsed.pid > 0 {
            let alive = i32::try_from(parsed.pid).is_ok_and(|pid| {
                matches!(
                    nix::sys::signal::kill(nix::unistd::Pid::from_raw(pid), None),
                    Ok(()) | Err(nix::errno::Errno::EPERM)
                )
            });
            if !alive {
                return None;
            }
        }
        Some(Self {
            url: explicit_url.unwrap_or(&parsed.url).to_owned(),
            ..parsed
        })
    }

    /// Parse loopback socket address; refuses non-loopback hosts so screen frames never leave localhost.
    pub fn loopback_addr(&self) -> Result<SocketAddr, String> {
        let stripped = self
            .url
            .trim()
            .strip_prefix("tcp://")
            .or_else(|| self.url.trim().strip_prefix("http://"))
            .unwrap_or(self.url.trim());
        let addr: SocketAddr = stripped
            .parse()
            .map_err(|e| format!("invalid computer bridge address '{}': {e}", self.url))?;
        if !addr.ip().is_loopback() {
            return Err(format!(
                "refusing non-loopback computer bridge address {}",
                addr.ip()
            ));
        }
        Ok(addr)
    }
}

/// Snapshot returned by `observe` over the bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeObserveResult {
    /// Base64-encoded JPEG or PNG frame (already password-manager & secure-field masked).
    #[serde(default)]
    pub image_base64: Option<String>,
    #[serde(default = "default_jpeg_mime")]
    pub mime_type: String,
    pub width: u32,
    pub height: u32,
    pub seq: u64,
    pub ts: f64,
    #[serde(default)]
    pub changed_rect: Option<[i64; 4]>,
    #[serde(default)]
    pub cursor: Option<[i64; 2]>,
    #[serde(default)]
    pub frontmost_app: Option<String>,
    #[serde(default)]
    pub table_id: Option<String>,
    #[serde(default)]
    pub elements: Vec<ElementInfo>,
    #[serde(default)]
    pub elements_truncated: bool,
    #[serde(default)]
    pub held_modifiers: Vec<String>,
    #[serde(default)]
    pub focused_secure: bool,
    /// Non-empty when SecureFieldMask held the frame (fail-closed privacy protection).
    #[serde(default)]
    pub hold_reason: Option<String>,
    #[serde(default)]
    pub mode: Option<String>,
    #[serde(default)]
    pub capture_mode: Option<String>,
    #[serde(default)]
    pub target_app: Option<String>,
}

fn default_jpeg_mime() -> String {
    "image/jpeg".to_owned()
}

/// Execution outcome returned by `execute` over the bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeExecuteResult {
    pub ok: bool,
    pub via: String,
    pub message: String,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub image_base64: Option<String>,
    #[serde(default)]
    pub mime_type: Option<String>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub observation_ms: f64,
    #[serde(default)]
    pub dispatch_ms: f64,
    #[serde(default)]
    pub app_response_ms: f64,
}

/// Interactive confirmation pill answer from Crok Desktop.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeConfirmResult {
    pub approved: bool,
    pub source: String,
}

/// Diagnostic snapshot returned by `doctor` over the bridge.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeDoctorResult {
    pub screen_recording: bool,
    pub accessibility: bool,
    pub input_monitoring: bool,
    pub microphone: bool,
    pub capture_active: bool,
    pub mode: String,
    pub capture_mode: String,
    #[serde(default)]
    pub target_app: Option<String>,
    #[serde(default)]
    pub displays: Vec<String>,
}

/// Outcome of `wait_change` over the bridge: wakes immediately when ScreenCaptureKit delivers a
/// changed frame (plus settle debounce) instead of sleeping blindly.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BridgeWaitChangeResult {
    pub changed: bool,
    pub seq: u64,
    #[serde(default)]
    pub waited_ms: f64,
}

struct PooledConn {
    reader: BufReader<tokio::net::tcp::OwnedReadHalf>,
    writer: tokio::net::tcp::OwnedWriteHalf,
}

/// Authenticated persistent client to Crok Desktop's loopback companion bridge.
/// Reuses one `TCP_NODELAY` loopback socket across consecutive RPCs with transparent reconnect.
#[derive(Clone)]
pub struct ComputerBridgeClient {
    discovery: BridgeDiscovery,
    pool: std::sync::Arc<tokio::sync::Mutex<Option<PooledConn>>>,
    next_id: std::sync::Arc<std::sync::atomic::AtomicU64>,
}

impl std::fmt::Debug for ComputerBridgeClient {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_struct("ComputerBridgeClient")
            .field("url", &self.discovery.url)
            .finish()
    }
}

impl ComputerBridgeClient {
    pub fn from_discovery(discovery: BridgeDiscovery) -> Self {
        Self {
            discovery,
            pool: std::sync::Arc::new(tokio::sync::Mutex::new(None)),
            next_id: std::sync::Arc::new(std::sync::atomic::AtomicU64::new(1)),
        }
    }

    pub fn discover(explicit_url: Option<&str>) -> Option<Self> {
        BridgeDiscovery::discover(explicit_url).map(Self::from_discovery)
    }

    pub fn url(&self) -> &str {
        &self.discovery.url
    }

    async fn connect(&self) -> Result<PooledConn, String> {
        let addr = self.discovery.loopback_addr()?;
        let stream = tokio::time::timeout(Duration::from_secs(3), TcpStream::connect(addr))
            .await
            .map_err(|_| "timed out connecting to Crok Desktop companion bridge".to_owned())?
            .map_err(|e| format!("could not connect to Crok Desktop companion bridge: {e}"))?;
        let _ = stream.set_nodelay(true);
        let (read_half, write_half) = stream.into_split();
        Ok(PooledConn {
            reader: BufReader::new(read_half),
            writer: write_half,
        })
    }

    async fn send_once<T: for<'de> Deserialize<'de>>(
        conn: &mut PooledConn,
        payload: &[u8],
        id: u64,
        method: &str,
        timeout: Duration,
    ) -> Result<T, (bool, String)> {
        let res = tokio::time::timeout(timeout, async {
            conn.writer
                .write_all(payload)
                .await
                .map_err(|e| (true, format!("bridge write failed: {e}")))?;
            conn.writer
                .flush()
                .await
                .map_err(|e| (true, format!("bridge flush failed: {e}")))?;

            let mut line = String::new();
            let bytes = conn
                .reader
                .read_line(&mut line)
                .await
                .map_err(|e| (true, format!("bridge read failed: {e}")))?;
            if bytes == 0 {
                return Err((
                    true,
                    "Crok Desktop companion bridge closed the connection".to_owned(),
                ));
            }
            let envelope: serde_json::Value = serde_json::from_str(&line)
                .map_err(|e| (true, format!("invalid JSON from companion bridge: {e}")))?;
            if envelope.get("id").and_then(|v| v.as_u64()) != Some(id) {
                return Err((true, "mismatched companion bridge response id".to_owned()));
            }
            if let Some(err) = envelope.get("error") {
                let msg = err
                    .get("message")
                    .and_then(|v| v.as_str())
                    .unwrap_or("companion bridge error");
                return Err((false, msg.to_owned()));
            }
            let result = envelope
                .get("result")
                .cloned()
                .ok_or_else(|| (false, "companion bridge response missing result".to_owned()))?;
            serde_json::from_value(result).map_err(|e| {
                (
                    false,
                    format!("unexpected bridge payload for {method}: {e}"),
                )
            })
        })
        .await;
        match res {
            Ok(inner) => inner,
            Err(_) => Err((
                true,
                format!("Crok Desktop companion bridge timed out on {method}"),
            )),
        }
    }

    async fn call<T: for<'de> Deserialize<'de>>(
        &self,
        method: &str,
        params: serde_json::Value,
        timeout: Duration,
    ) -> Result<T, String> {
        let id = self
            .next_id
            .fetch_add(1, std::sync::atomic::Ordering::Relaxed);
        let request = serde_json::json!({
            "jsonrpc": "2.0",
            "id": id,
            "token": self.discovery.token,
            "method": method,
            "params": params,
        });
        let mut payload =
            serde_json::to_vec(&request).map_err(|e| format!("encode bridge request: {e}"))?;
        payload.push(b'\n');

        let mut guard = self.pool.lock().await;
        // An interrupted RPC can leave a late reply on the socket. Only put the
        // connection back after reading a matching response, never on cancellation.
        let cached = guard.take();
        let can_retry = cached.is_some() && matches!(method, "observe" | "wait_change" | "doctor");
        let mut conn = match cached {
            Some(conn) => conn,
            None => self.connect().await?,
        };
        let mut result = Self::send_once(&mut conn, &payload, id, method, timeout).await;
        if can_retry && matches!(result, Err((true, _))) {
            conn = self.connect().await?;
            result = Self::send_once(&mut conn, &payload, id, method, timeout).await;
        }
        if !matches!(result, Err((true, _))) {
            *guard = Some(conn);
        }
        result.map_err(|(_, msg)| msg)
    }

    pub async fn observe(
        &self,
        include_elements: bool,
        region: Option<[f64; 4]>,
    ) -> Result<BridgeObserveResult, String> {
        self.call(
            "observe",
            serde_json::json!({
                "include_elements": include_elements,
                "region": region,
            }),
            Duration::from_secs(12),
        )
        .await
    }

    /// Wait reactively until ScreenCaptureKit delivers a frame newer than `since_seq`
    /// (plus a brief `settle_ms` debounce), returning early instead of sleeping blindly.
    pub async fn wait_change(
        &self,
        since_seq: u64,
        timeout_ms: u64,
        settle_ms: u64,
    ) -> Result<BridgeWaitChangeResult, String> {
        self.call(
            "wait_change",
            serde_json::json!({
                "since_seq": since_seq,
                "timeout_ms": timeout_ms,
                "settle_ms": settle_ms,
            }),
            Duration::from_millis(timeout_ms.saturating_add(1500)),
        )
        .await
    }

    pub async fn execute(
        &self,
        command: &ComputerCommand,
        table_id: Option<&str>,
        confirmed: bool,
        params: &ComputerParams,
    ) -> Result<BridgeExecuteResult, String> {
        self.call(
            "execute",
            serde_json::json!({
                "line": command.to_wire_line(),
                "command": command,
                "table_id": table_id,
                "confirmed": confirmed,
                "mode": params.mode.as_str(),
                "capture_mode": params.capture_mode.as_str(),
                "target_app": params.target_app,
                "drive_consent": params.drive_consent,
            }),
            Duration::from_secs(65),
        )
        .await
    }

    pub async fn confirm(
        &self,
        summary: &str,
        countdown_secs: u32,
        point: Option<(i64, i64)>,
    ) -> Result<BridgeConfirmResult, String> {
        self.call(
            "confirm",
            serde_json::json!({
                "summary": summary,
                "countdown_secs": countdown_secs,
                "point": point.map(|(x, y)| [x, y]),
            }),
            Duration::from_secs(u64::from(countdown_secs) + 15),
        )
        .await
    }

    pub async fn set_status(
        &self,
        state: &str,
        detail: Option<&str>,
    ) -> Result<serde_json::Value, String> {
        self.call(
            "set_status",
            serde_json::json!({ "state": state, "detail": detail }),
            Duration::from_secs(3),
        )
        .await
    }

    pub async fn stop(&self, reason: &str) -> Result<serde_json::Value, String> {
        self.call(
            "stop",
            serde_json::json!({ "reason": reason }),
            Duration::from_secs(3),
        )
        .await
    }

    pub async fn configure(&self, params: &ComputerParams) -> Result<serde_json::Value, String> {
        self.call(
            "configure",
            serde_json::to_value(params).unwrap_or_default(),
            Duration::from_secs(3),
        )
        .await
    }

    pub async fn doctor(&self) -> Result<BridgeDoctorResult, String> {
        self.call("doctor", serde_json::json!({}), Duration::from_secs(5))
            .await
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tokio::net::TcpListener;

    #[test]
    fn refuses_non_loopback_bridge_addresses() {
        let remote = BridgeDiscovery {
            url: "tcp://192.168.1.50:9999".into(),
            token: "abc".into(),
            pid: 0,
        };
        assert!(remote.loopback_addr().is_err());

        let local = BridgeDiscovery {
            url: "tcp://127.0.0.1:9999".into(),
            token: "abc".into(),
            pid: 0,
        };
        assert_eq!(local.loopback_addr().unwrap().port(), 9999);
    }

    #[tokio::test]
    async fn loopback_bridge_roundtrip_authenticates_and_returns_doctor() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let token = "secret-owner-token".to_owned();
        let expected_token = token.clone();

        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (r, mut w) = stream.into_split();
            let mut reader = BufReader::new(r);
            let mut line = String::new();
            reader.read_line(&mut line).await.unwrap();
            let req: serde_json::Value = serde_json::from_str(&line).unwrap();
            assert_eq!(req["token"], expected_token);
            assert_eq!(req["method"], "doctor");
            let resp = serde_json::json!({
                "jsonrpc": "2.0",
                "id": 1,
                "result": {
                    "screen_recording": true,
                    "accessibility": true,
                    "input_monitoring": true,
                    "microphone": true,
                    "capture_active": true,
                    "mode": "background",
                    "capture_mode": "screen",
                    "target_app": null,
                    "displays": ["Display 1 (1440x900 @2x)"]
                }
            });
            let mut out = serde_json::to_vec(&resp).unwrap();
            out.push(b'\n');
            w.write_all(&out).await.unwrap();
        });

        let client = ComputerBridgeClient::from_discovery(BridgeDiscovery {
            url: format!("tcp://{addr}"),
            token,
            pid: 0,
        });
        let doc = client.doctor().await.unwrap();
        assert!(doc.screen_recording);
        assert!(doc.accessibility);
        assert_eq!(doc.mode, "background");
        server.await.unwrap();
    }

    #[tokio::test]
    async fn a_lost_reply_must_not_replay_an_action() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = ComputerBridgeClient::from_discovery(BridgeDiscovery {
            url: format!("tcp://{}", listener.local_addr().unwrap()),
            token: "test".into(),
            pid: 0,
        });
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (r, mut w) = stream.into_split();
            let mut lines = BufReader::new(r).lines();
            let _ = lines.next_line().await.unwrap().unwrap();
            w.write_all(b"{\"id\":1,\"result\":{}}\n").await.unwrap();
            let line = lines.next_line().await.unwrap().unwrap();
            assert!(line.contains("execute"));
            // Connection lost *after* receipt. A replay would be a second click.
            drop(w);
            drop(lines);
            tokio::time::timeout(Duration::from_millis(300), listener.accept())
                .await
                .is_err()
        });
        client.set_status("active", None).await.unwrap();
        let result = client
            .call::<serde_json::Value>("execute", serde_json::json!({}), Duration::from_secs(1))
            .await;
        assert!(result.is_err());
        assert!(server.await.unwrap());
    }

    #[tokio::test]
    async fn rejects_confirmation_for_a_different_request() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let client = ComputerBridgeClient::from_discovery(BridgeDiscovery {
            url: format!("tcp://{}", listener.local_addr().unwrap()),
            token: "test".into(),
            pid: 0,
        });
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (r, mut w) = stream.into_split();
            let mut request = String::new();
            BufReader::new(r).read_line(&mut request).await.unwrap();
            w.write_all(b"{\"id\":42,\"result\":{\"approved\":true,\"source\":\"click\"}}\n")
                .await
                .unwrap();
        });
        let err = client.confirm("Send", 1, None).await.unwrap_err();
        assert!(err.contains("mismatched"));
        server.await.unwrap();
    }

    #[tokio::test]
    async fn pooled_bridge_reuses_socket_and_handles_wait_change() {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let token = "reuse-token".to_owned();
        let expected_token = token.clone();

        // Accept exactly ONE TCP connection and serve two sequential RPCs on it.
        let server = tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            let (r, mut w) = stream.into_split();
            let mut reader = BufReader::new(r);

            for (expected_method, result_json) in [
                (
                    "doctor",
                    serde_json::json!({
                        "screen_recording": true,
                        "accessibility": true,
                        "input_monitoring": true,
                        "microphone": true,
                        "capture_active": true,
                        "mode": "background",
                        "capture_mode": "screen",
                        "target_app": null,
                        "displays": []
                    }),
                ),
                (
                    "wait_change",
                    serde_json::json!({
                        "changed": true,
                        "seq": 42,
                        "waited_ms": 18
                    }),
                ),
            ] {
                let mut line = String::new();
                let n = reader.read_line(&mut line).await.unwrap();
                assert!(
                    n > 0,
                    "expected persistent connection for {expected_method}"
                );
                let req: serde_json::Value = serde_json::from_str(&line).unwrap();
                assert_eq!(req["token"], expected_token);
                assert_eq!(req["method"], expected_method);
                let resp = serde_json::json!({
                    "jsonrpc": "2.0",
                    "id": req["id"],
                    "result": result_json,
                });
                let mut out = serde_json::to_vec(&resp).unwrap();
                out.push(b'\n');
                w.write_all(&out).await.unwrap();
            }
        });

        let client = ComputerBridgeClient::from_discovery(BridgeDiscovery {
            url: format!("tcp://{addr}"),
            token,
            pid: 0,
        });
        let doc = client.doctor().await.unwrap();
        assert!(doc.capture_active);
        let wait = client.wait_change(41, 400, 60).await.unwrap();
        assert!(wait.changed);
        assert_eq!(wait.seq, 42);
        assert!((wait.waited_ms - 18.0).abs() < 1e-6);
        server.await.unwrap();
    }
}
