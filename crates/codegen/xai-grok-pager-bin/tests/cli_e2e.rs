//! End-to-end checks of crok's command line: version/help/usage errors, which home and which
//! variables win, `crok remote` against a stand-in relay, `crok login`/`logout` with keys on stdin,
//! and `crok upgrade --check` against a stand-in release server. Every run is offline: a sandbox
//! proxy refuses anything that would leave loopback, and most tests assert it saw nothing.
//! Runs on macOS, Linux and Windows; only the unix file-mode checks are unix-only.

mod common;

#[cfg(unix)]
use std::os::unix::fs::PermissionsExt as _;
use std::sync::Arc;
use std::sync::atomic::{AtomicUsize, Ordering};

use common::*;
use serde_json::{Value, json};

// ── version, help, usage errors ───────────────────────────────────────────────

/// `--version`, `-V`, `-v` and `version` all print `crok <VERSION> (<commit>)` on stdout and exit 0;
/// the flags write nothing into the crok home.
#[test]
fn version_flags_print_crok_release() {
    let sandbox = Sandbox::new();
    let release = release_version();
    let check = |args: &[&str]| {
        let run = sandbox.run(args);
        run.assert_success();
        let line = run.stdout.trim();
        assert!(
            line.starts_with(&format!("crok {release} (")),
            "{args:?} printed {line:?}, expected `crok {release} (<commit>)`"
        );
        assert!(run.stderr.trim().is_empty(), "{args:?}: {}", run.describe());
    };
    for args in [&["--version"][..], &["-V"], &["-v"]] {
        check(args);
    }
    let written = walk_files(&sandbox.crok_home);
    assert!(
        written.is_empty(),
        "the version flags must not write into CROK_HOME: {written:?}"
    );
    // The subcommand runs the normal start-up, which unpacks the user guide and nothing else.
    check(&["version"]);
    let docs = sandbox.crok_home.join("docs");
    let other: Vec<_> = walk_files(&sandbox.crok_home)
        .into_iter()
        .filter(|path| !path.starts_with(&docs))
        .collect();
    assert!(other.is_empty(), "`crok version` wrote {other:?}");
    sandbox.assert_offline();
}

/// `crok version --json` reports the fork's release, the upstream version it is built on, and the
/// remote-control sign-in file this build reads.
#[test]
fn version_json_reports_release_and_remote_file() {
    let sandbox = Sandbox::new();
    let run = sandbox.run(&["version", "--json"]);
    run.assert_success();
    let json = run.stdout_json();
    let release = release_version();
    assert_eq!(json["release"], release.as_str(), "{json}");
    assert!(
        json["currentVersion"]
            .as_str()
            .is_some_and(|v| v.starts_with(&release)),
        "{json}"
    );
    assert!(json["upstreamVersion"].is_string(), "{json}");
    let credentials = json["remote"]["credentials"].as_str().unwrap_or_default();
    assert!(
        credentials.starts_with("credentials") && credentials.ends_with(".json"),
        "{json}"
    );
    assert!(json["remote"]["url"].is_string(), "{json}");
    sandbox.assert_offline();
}

/// `--help` is branded crok and lists the fork's own commands next to the inherited ones.
#[test]
fn help_lists_crok_commands() {
    let sandbox = Sandbox::new();
    let run = sandbox.run(&["--help"]);
    run.assert_success();
    let help = &run.stdout;
    assert!(help.contains("Usage: crok"), "{help}");
    for command in [
        "agent", "trace", "remote", "upgrade", "login", "logout", "sessions", "version",
    ] {
        assert!(
            help.lines()
                .any(|l| l.trim_start().starts_with(&format!("{command} "))),
            "`{command}` missing from --help:\n{help}"
        );
    }
    for line in help.lines() {
        assert!(
            !line.contains("Usage: grok") && !line.contains("~/.grok"),
            "upstream branding leaked into --help: {line}"
        );
    }
    // Subcommand help works the same way.
    let remote = sandbox.run(&["remote", "--help"]);
    remote.assert_success();
    for action in ["login", "logout", "status"] {
        assert!(remote.stdout.contains(action), "{}", remote.describe());
    }
}

/// An unknown flag, a missing required argument and a bad enum value are usage errors: exit 2,
/// the problem and a hint on stderr, nothing on stdout.
#[test]
fn usage_errors_exit_2_with_message() {
    let sandbox = Sandbox::new();
    // Clap prints a usage line for unknown and missing arguments, and a list of the allowed
    // values (no usage line) for a bad value.
    let cases: [(&[&str], &str, &str); 4] = [
        (
            &["--bogus-flag"],
            "unexpected argument '--bogus-flag'",
            "Usage: crok",
        ),
        (&["trace"], "required", "Usage: crok"),
        (
            &["--permission-mode", "sometimes", "-p", "hi"],
            "invalid value 'sometimes'",
            "possible values: default, acceptEdits",
        ),
        (
            &["login", "nosuchprovider"],
            "invalid value 'nosuchprovider'",
            "--help",
        ),
    ];
    for (args, problem, hint) in cases {
        let run = sandbox.run(args);
        assert_eq!(run.code, Some(2), "{args:?}:\n{}", run.describe());
        assert!(
            run.stderr.contains(problem),
            "{args:?}:\n{}",
            run.describe()
        );
        assert!(run.stderr.contains(hint), "{args:?}:\n{}", run.describe());
        assert!(run.stdout.is_empty(), "{args:?}:\n{}", run.describe());
    }
    sandbox.assert_offline();
}

/// `crok completions bash` prints a completion script for the `crok` command.
#[test]
fn completions_are_for_crok() {
    let sandbox = Sandbox::new();
    let run = sandbox.run(&["completions", "bash"]);
    run.assert_success();
    assert!(run.stdout.contains("_crok"), "{}", tail(&run.stdout, 600));
    assert!(
        run.stdout.contains("complete"),
        "{}",
        tail(&run.stdout, 600)
    );
}

// ── which home, which variable ────────────────────────────────────────────────

/// `CROK_HOME` wins over `GROK_HOME`: the config is read from, and the session written to, the
/// crok home only.
#[test]
fn crok_home_wins_over_grok_home() {
    let model = MockModel::echo();
    let mut sandbox = Sandbox::with_model(&model);
    let grok_home = sandbox.root().join("grok-home");
    std::fs::create_dir_all(&grok_home).unwrap();
    // A config there would send the prompt to a port nothing listens on.
    std::fs::write(
        grok_home.join("config.toml"),
        model_config("http://127.0.0.1:9/v1", ""),
    )
    .unwrap();
    sandbox.set_env("GROK_HOME", &grok_home);

    let run = sandbox.run(&["-p", "which home", "--output-format", "json"]);
    run.assert_success();
    let session = run.stdout_json()["sessionId"].as_str().unwrap().to_owned();
    assert!(
        sandbox.session_dir(&session).is_some(),
        "session missing from CROK_HOME"
    );
    assert!(
        !grok_home.join("sessions").exists(),
        "GROK_HOME must be ignored when CROK_HOME is set"
    );
    assert_eq!(model.agent_calls(), 1);
    sandbox.assert_offline();
}

/// Without `CROK_HOME`, `GROK_HOME` still names the home; with neither, the home is `~/.crok`
/// (never the official grok's `~/.grok`).
#[test]
fn grok_home_fallback_then_dot_crok_default() {
    let model = MockModel::echo();
    let mut sandbox = Sandbox::new();
    sandbox.remove_env("CROK_HOME");

    let grok_home = sandbox.root().join("grok-home");
    std::fs::create_dir_all(&grok_home).unwrap();
    std::fs::write(
        grok_home.join("config.toml"),
        model_config(&model.base_url(), ""),
    )
    .unwrap();
    sandbox.set_env("GROK_HOME", &grok_home);
    let run = sandbox.run(&["-p", "grok home", "--output-format", "json"]);
    run.assert_success();
    let session = run.stdout_json()["sessionId"].as_str().unwrap().to_owned();
    assert!(
        find_dir(&grok_home.join("sessions"), &session),
        "GROK_HOME should hold the session when CROK_HOME is unset"
    );

    sandbox.remove_env("GROK_HOME");
    let dot_crok = sandbox.home.join(".crok");
    std::fs::create_dir_all(&dot_crok).unwrap();
    std::fs::write(
        dot_crok.join("config.toml"),
        model_config(&model.base_url(), ""),
    )
    .unwrap();
    let run = sandbox.run(&["-p", "default home", "--output-format", "json"]);
    run.assert_success();
    let session = run.stdout_json()["sessionId"].as_str().unwrap().to_owned();
    assert!(
        find_dir(&dot_crok.join("sessions"), &session),
        "~/.crok should hold the session"
    );
    assert!(
        !sandbox.home.join(".grok").exists(),
        "crok must never create ~/.grok"
    );
    assert_eq!(model.agent_calls(), 2);
    sandbox.assert_offline();
}

/// Model selection precedence through the environment: `GROK_DEFAULT_MODEL` beats the config's
/// default, `CROK_DEFAULT_MODEL` beats `GROK_DEFAULT_MODEL` (the binary copies every `CROK_*` onto
/// its `GROK_*` name), and `--model` beats both.
#[test]
fn crok_env_overrides_grok_env_and_cli_overrides_env() {
    let model_a = MockModel::start(|_| ModelTurn::text("from model A"));
    let model_b = MockModel::start(|_| ModelTurn::text("from model B"));
    let mut sandbox = Sandbox::new();
    sandbox.write_config(&format!(
        r#"[models]
default = "model-a"

[model.model-a]
model = "{MOCK_MODEL_ID}"
base_url = "{a}"
api_key = "key-a"
api_backend = "chat_completions"

[model.model-b]
model = "{MOCK_MODEL_ID}"
base_url = "{b}"
api_key = "key-b"
api_backend = "chat_completions"

[features]
agent_observability = false
"#,
        a = model_a.base_url(),
        b = model_b.base_url(),
    ));

    let reply = |sandbox: &Sandbox, args: &[&str]| {
        let mut all = vec!["-p", "which model"];
        all.extend_from_slice(args);
        let run = sandbox.run(&all);
        run.assert_success();
        run.stdout.trim().to_owned()
    };

    assert_eq!(reply(&sandbox, &[]), "from model A", "config default");
    sandbox.set_env("GROK_DEFAULT_MODEL", "model-b");
    assert_eq!(
        reply(&sandbox, &[]),
        "from model B",
        "GROK_ env over config"
    );
    sandbox.set_env("GROK_DEFAULT_MODEL", "model-a");
    sandbox.set_env("CROK_DEFAULT_MODEL", "model-b");
    assert_eq!(reply(&sandbox, &[]), "from model B", "CROK_ over GROK_");
    assert_eq!(
        reply(&sandbox, &["--model", "model-a"]),
        "from model A",
        "--model over the environment"
    );
    // Each model's own key went only to its own endpoint.
    for (model, key) in [(&model_a, "key-a"), (&model_b, "key-b")] {
        for request in model.http().requests_to("/v1/chat/completions") {
            assert_eq!(
                request.header("authorization"),
                Some(format!("Bearer {key}").as_str())
            );
        }
    }
    sandbox.assert_offline();
}

// ── crok remote ───────────────────────────────────────────────────────────────

/// A stand-in for the remote-control relay's Convex HTTP API: device sign-in that approves at once,
/// token refresh, and logout. `revoked` makes refresh answer that the device was signed out.
struct MockRelay {
    http: MockHttp,
}

impl MockRelay {
    fn start(revoked: bool) -> Self {
        let polls = Arc::new(AtomicUsize::new(0));
        let http = MockHttp::start(move |request| {
            if request.method != "POST" || request.path() != "/api/mutation" {
                return HttpReply::not_found();
            }
            let body = request.json().unwrap_or_default();
            let success =
                |value: Value| HttpReply::json(json!({"status": "success", "value": value}));
            match body["path"].as_str().unwrap_or_default() {
                "deviceAuth:start" => success(json!({
                    "deviceCode": "device-code-e2e",
                    "userCode": "BCDF-GHJK",
                    "verificationUrl": "http://127.0.0.1/link",
                    "verificationUrlComplete": "http://127.0.0.1/link?code=BCDF-GHJK",
                    "expiresAt": 4_102_444_800_000.0_f64,
                    "interval": 1.0,
                })),
                "deviceAuth:poll" => {
                    // Pending once, then approved, the way a person approves a moment later.
                    if polls.fetch_add(1, Ordering::SeqCst) == 0 {
                        success(json!({"status": "pending"}))
                    } else {
                        success(json!({
                            "status": "approved",
                            "deviceId": "device-e2e",
                            "refreshToken": "refresh-token-e2e",
                            "accessToken": "access-token-e2e",
                            "accessTokenExpiresAt": 4_102_444_800_000.0_f64,
                            "user": {"name": "E2E Tester", "email": "e2e@crok.invalid"},
                        }))
                    }
                }
                "deviceAuth:refresh" if revoked => HttpReply::json(json!({
                    "status": "error",
                    "errorMessage": "Uncaught ConvexError",
                    "errorData": {"code": "REVOKED", "message": "This device was signed out."},
                })),
                "deviceAuth:refresh" => success(json!({
                    "deviceId": "device-e2e",
                    "accessToken": "access-token-2",
                    "accessTokenExpiresAt": 4_102_444_800_000.0_f64,
                })),
                "deviceAuth:logout" => success(Value::Null),
                _ => {
                    HttpReply::json(json!({"status": "error", "errorMessage": "unknown function"}))
                }
            }
        });
        Self { http }
    }

    fn functions(&self) -> Vec<String> {
        self.http
            .requests()
            .iter()
            .filter_map(|r| r.json()?["path"].as_str().map(str::to_owned))
            .collect()
    }
}

fn credentials_file(sandbox: &Sandbox) -> std::path::PathBuf {
    let version = sandbox.run(&["version", "--json"]);
    version.assert_success();
    let name = version.stdout_json()["remote"]["credentials"]
        .as_str()
        .unwrap()
        .to_owned();
    sandbox.crok_home.join("remote").join(name)
}

/// Not signed in, `crok remote status` says so (text and `--json`) without contacting any relay.
#[test]
fn remote_status_signed_out_is_offline() {
    let relay = MockRelay::start(false);
    let mut sandbox = Sandbox::new();
    sandbox.set_env("CROK_REMOTE_URL", relay.http.url());

    let run = sandbox.run(&["remote", "status"]);
    run.assert_success();
    assert!(
        run.stdout.contains("Remote control: not signed in"),
        "{}",
        run.describe()
    );
    assert!(
        run.stdout.contains("crok remote login"),
        "{}",
        run.describe()
    );

    let run = sandbox.run(&["remote", "status", "--json"]);
    run.assert_success();
    let status = run.stdout_json();
    assert_eq!(status["event"], "status");
    assert_eq!(status["signedIn"], false);
    assert_eq!(
        status["server"],
        relay.http.url().as_str(),
        "CROK_REMOTE_URL names the relay"
    );

    let run = sandbox.run(&["remote", "logout"]);
    run.assert_success();
    assert!(run.stdout.contains("not signed in"), "{}", run.describe());

    assert!(
        relay.http.requests().is_empty(),
        "a signed-out status/logout must not contact the relay: {:?}",
        relay.functions()
    );
    sandbox.assert_offline();
}

/// The whole remote-control sign-in against a stand-in relay: `login --no-browser --json` shows the
/// code, waits for approval and saves private credentials; `status` checks the link with the relay;
/// `login` again refuses without `--force`; `logout` unlinks on the relay and removes the file.
#[test]
fn remote_login_status_logout_round_trip() {
    let relay = MockRelay::start(false);
    let sandbox = Sandbox::new();
    let credentials = credentials_file(&sandbox);

    let login = sandbox.run(&[
        "remote",
        "login",
        "--server",
        &relay.http.url(),
        "--name",
        "e2e-box",
        "--no-browser",
        "--json",
    ]);
    login.assert_success();
    let events = login.stdout_json_lines();
    let code = events
        .iter()
        .find(|e| e["event"] == "code")
        .expect("code event");
    assert_eq!(code["userCode"], "BCDF-GHJK");
    assert_eq!(code["deviceName"], "e2e-box");
    let signed_in = events
        .iter()
        .find(|e| e["event"] == "signed_in")
        .expect("signed_in event");
    assert_eq!(signed_in["account"]["name"], "E2E Tester");
    assert_eq!(signed_in["deviceId"], "device-e2e");

    let saved: Value = serde_json::from_slice(&std::fs::read(&credentials).unwrap()).unwrap();
    assert_eq!(saved["refreshToken"], "refresh-token-e2e");
    assert_eq!(saved["server"], relay.http.url().as_str());
    #[cfg(unix)]
    {
        let mode = std::fs::metadata(&credentials)
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(mode, 0o600, "the relay sign-in must be private to the user");
    }
    let start = relay
        .http
        .requests()
        .into_iter()
        .find(|r| r.json().is_some_and(|b| b["path"] == "deviceAuth:start"))
        .expect("deviceAuth:start");
    let client = start.json().unwrap()["args"]["client"]
        .as_str()
        .unwrap()
        .to_owned();
    assert!(
        client.starts_with("crok "),
        "the relay sees which crok signs in: {client}"
    );

    let status = sandbox.run(&["remote", "status", "--json"]);
    status.assert_success();
    let status = status.stdout_json();
    assert_eq!(status["signedIn"], true, "{status}");
    assert_eq!(status["reachable"], true, "{status}");
    assert_eq!(status["deviceName"], "e2e-box", "{status}");
    let text = sandbox.run(&["remote", "status"]);
    assert!(
        text.stdout.contains("Remote control: signed in")
            && text.stdout.contains("E2E Tester (e2e@crok.invalid)"),
        "{}",
        text.describe()
    );

    let again = sandbox.run(&[
        "remote",
        "login",
        "--server",
        &relay.http.url(),
        "--no-browser",
    ]);
    assert_eq!(again.code, Some(1), "{}", again.describe());
    assert!(
        again.stderr.contains("Already signed in"),
        "{}",
        again.describe()
    );

    let logout = sandbox.run(&["remote", "logout", "--json"]);
    logout.assert_success();
    let event = logout.stdout_json();
    assert_eq!(event["event"], "signed_out");
    assert_eq!(event["wasSignedIn"], true);
    assert_eq!(event["unlinked"], true);
    assert!(!credentials.exists(), "logout must remove the credentials");

    let functions = relay.functions();
    for expected in [
        "deviceAuth:start",
        "deviceAuth:poll",
        "deviceAuth:refresh",
        "deviceAuth:logout",
    ] {
        assert!(functions.iter().any(|f| f == expected), "{functions:?}");
    }
    sandbox.assert_offline();
}

/// When the relay says the device was signed out from elsewhere, `status` reports it and drops the
/// stale credentials; an unreachable relay keeps them and says it could not check.
#[test]
fn remote_status_handles_revoked_and_unreachable_relays() {
    let relay = MockRelay::start(true);
    let sandbox = Sandbox::new();
    let credentials = credentials_file(&sandbox);
    let write_credentials = |server: &str| {
        std::fs::create_dir_all(credentials.parent().unwrap()).unwrap();
        std::fs::write(
            &credentials,
            json!({
                "server": server,
                "deviceId": "device-e2e",
                "refreshToken": "refresh-token-e2e",
                "deviceName": "e2e-box",
                "account": {"name": "E2E Tester"},
                "linkedAt": 1_700_000_000_000_i64,
            })
            .to_string(),
        )
        .unwrap();
    };

    write_credentials(&relay.http.url());
    let run = sandbox.run(&["remote", "status", "--json"]);
    run.assert_success();
    let status = run.stdout_json();
    assert_eq!(status["revoked"], true, "{status}");
    assert_eq!(status["signedIn"], false, "{status}");
    assert!(!credentials.exists(), "revoked credentials must be removed");

    // A relay that refuses connections: still signed in, just not reachable.
    let dead = MockHttp::start(|_| HttpReply::Hangup);
    let dead_url = dead.url();
    drop(dead);
    write_credentials(&dead_url);
    let run = sandbox.run(&["remote", "status", "--json"]);
    run.assert_success();
    let status = run.stdout_json();
    assert_eq!(status["signedIn"], true, "{status}");
    assert_eq!(status["reachable"], false, "{status}");
    assert!(
        credentials.exists(),
        "an unreachable relay must not sign the computer out"
    );
    sandbox.assert_offline();
}

// ── crok login / logout ───────────────────────────────────────────────────────

/// Key sign-in paths that never need the network fail early and save nothing: an empty piped key,
/// no terminal to type into, an Anthropic admin key, and `--with-api-key` for a browser-only provider.
#[test]
fn login_rejects_bad_keys_without_network() {
    let sandbox = Sandbox::new();
    let cases: [(&[&str], Option<&[u8]>, &str); 4] = [
        (
            &["login", "deepseek", "--with-api-key"],
            Some(b""),
            "No DeepSeek API key was given",
        ),
        (
            &["login", "deepseek"],
            None,
            "printenv DEEPSEEK_API_KEY | crok login deepseek --with-api-key",
        ),
        (
            &["login", "anthropic", "--with-api-key"],
            Some(b"sk-ant-admin01-e2e"),
            "Admin API key",
        ),
        (
            &["login", "openai-codex", "--with-api-key"],
            Some(b"anything"),
            "--with-api-key is for providers that sign in with a key",
        ),
    ];
    for (args, stdin, needle) in cases {
        let run = match stdin {
            Some(input) => sandbox.run_with_stdin(args, input),
            None => sandbox.run(args),
        };
        assert_eq!(run.code, Some(1), "{args:?}:\n{}", run.describe());
        assert!(run.stderr.contains(needle), "{args:?}:\n{}", run.describe());
    }
    assert!(
        !sandbox.crok_home.join("provider-auth").exists()
            || walk_files(&sandbox.crok_home.join("provider-auth"))
                .iter()
                .all(|p| !p.to_string_lossy().ends_with(".json")),
        "a refused key must not be saved"
    );
    sandbox.assert_offline();
}

/// `printenv KEY | crok login deepseek --with-api-key` saves the key privately even when the key
/// check cannot reach DeepSeek (here the sandbox proxy refuses it), and the only host it tries is
/// DeepSeek's own. `crok logout deepseek` removes it again and points out a key still in the
/// environment.
#[test]
fn login_with_piped_key_then_logout() {
    let mut sandbox = Sandbox::new();
    let run = sandbox.run_with_stdin(
        &["login", "deepseek", "--with-api-key"],
        b"sk-e2e-deepseek-key\n",
    );
    run.assert_success();
    assert!(run.stderr.contains("saved as given"), "{}", run.describe());
    assert!(
        run.stdout.contains("Signed in to DeepSeek"),
        "{}",
        run.describe()
    );

    let stored = sandbox
        .crok_home
        .join("provider-auth")
        .join("deepseek.json");
    let text = std::fs::read_to_string(&stored).expect("deepseek credential saved");
    assert!(
        text.contains("sk-e2e-deepseek-key"),
        "the key, trimmed, is what is stored"
    );
    assert!(
        !text.contains("sk-e2e-deepseek-key\n"),
        "the piped newline is trimmed"
    );
    #[cfg(unix)]
    {
        let mode = std::fs::metadata(&stored).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600, "provider keys must be private to the user");
    }

    let hosts = sandbox.escaped_hosts();
    assert!(
        !hosts.is_empty(),
        "the key check should have been attempted"
    );
    assert!(
        hosts.iter().all(|h| h.starts_with("api.deepseek.com")),
        "the DeepSeek key may only be sent to DeepSeek: {hosts:?}"
    );

    sandbox.set_env("DEEPSEEK_API_KEY", "sk-from-env");
    let run = sandbox.run(&["logout", "deepseek"]);
    run.assert_success();
    assert!(
        run.stdout.contains("Provider credentials removed."),
        "{}",
        run.describe()
    );
    assert!(
        run.stdout.contains("DEEPSEEK_API_KEY"),
        "a key in the environment is still in use: {}",
        run.describe()
    );
    assert!(!stored.exists(), "logout must delete the stored key");
}

// ── crok upgrade --check ──────────────────────────────────────────────────────

/// A stand-in for the fork's GitHub releases: `releases/latest` redirects to `tag`, and the
/// manifest and its signature are whatever the test serves (a forged pair here).
fn release_server(tag: &'static str) -> MockHttp {
    MockHttp::start(move |request| {
        let path = request.path();
        if path == "/owner/crok/releases/latest" {
            return HttpReply::Redirect {
                status: 302,
                location: format!("/owner/crok/releases/tag/{tag}"),
            };
        }
        if path.ends_with("/SHA256SUMS.txt") {
            return HttpReply::Text {
                status: 200,
                content_type: "text/plain",
                body: format!("{}  crok-forged.tar.gz\n", "0".repeat(64)),
            };
        }
        if path.ends_with(".sig") || path.contains("SHA256SUMS.txt.") {
            return HttpReply::Text {
                status: 200,
                content_type: "text/plain",
                body: "-----BEGIN SSH SIGNATURE-----\nZm9yZ2Vk\n-----END SSH SIGNATURE-----\n"
                    .into(),
            };
        }
        HttpReply::not_found()
    })
}

/// `crok upgrade --check` against a release server whose latest release is this build's: up to
/// date, nothing downloaded.
#[test]
fn upgrade_check_up_to_date() {
    let tag: &'static str = Box::leak(format!("v{}", release_version()).into_boxed_str());
    let releases = release_server(tag);
    let mut sandbox = Sandbox::new();
    sandbox.set_env(
        "CROK_UPGRADE_REPO_URL",
        format!("{}/owner/crok", releases.url()),
    );
    sandbox.set_env("CROK_UPGRADE_API_URL", "");

    let run = sandbox.run(&["upgrade", "--check", "--json"]);
    run.assert_success();
    let events = run.stdout_json_lines();
    let check = events
        .iter()
        .find(|e| e["event"] == "check")
        .expect("check event");
    assert_eq!(check["updateAvailable"], false, "{check}");
    assert_eq!(check["latest"], release_version().as_str(), "{check}");
    assert_eq!(check["current"], release_version().as_str(), "{check}");
    assert!(
        !sandbox.crok_home.join("updates").exists(),
        "--check must not download anything"
    );
    let text = sandbox.run(&["upgrade", "--check"]);
    text.assert_success();
    assert!(text.stdout.contains("is the latest"), "{}", text.describe());
    sandbox.assert_offline();
}

/// A newer release whose manifest is not signed by the fork's key is refused: `upgrade --check`
/// fails with a signature error instead of offering it.
#[test]
fn upgrade_check_refuses_unsigned_manifest() {
    let releases = release_server("v99.0.0");
    let mut sandbox = Sandbox::new();
    sandbox.set_env(
        "CROK_UPGRADE_REPO_URL",
        format!("{}/owner/crok", releases.url()),
    );
    sandbox.set_env("CROK_UPGRADE_API_URL", "");

    let run = sandbox.run(&["upgrade", "--check"]);
    assert_ne!(
        run.code,
        Some(0),
        "a forged manifest must not pass:\n{}",
        run.describe()
    );
    assert!(!run.timed_out, "{}", run.describe());
    let all = format!("{}{}", run.stdout, run.stderr).to_lowercase();
    assert!(
        all.contains("signature") || all.contains("signed") || all.contains("sig"),
        "the refusal should say the signature is the problem:\n{}",
        run.describe()
    );
    assert!(
        releases
            .requests()
            .iter()
            .any(|r| r.path().ends_with("/SHA256SUMS.txt")),
        "the manifest should have been fetched"
    );
    sandbox.assert_offline();
}

// ── helpers ───────────────────────────────────────────────────────────────────

fn walk_files(root: &std::path::Path) -> Vec<std::path::PathBuf> {
    let mut out = Vec::new();
    let Ok(entries) = std::fs::read_dir(root) else {
        return out;
    };
    for entry in entries.flatten() {
        let path = entry.path();
        if path.is_dir() {
            out.extend(walk_files(&path));
        } else {
            out.push(path);
        }
    }
    out
}

fn find_dir(root: &std::path::Path, name: &str) -> bool {
    let Ok(entries) = std::fs::read_dir(root) else {
        return false;
    };
    entries.flatten().any(|entry| {
        let path = entry.path();
        path.is_dir() && (entry.file_name() == name || find_dir(&path, name))
    })
}
