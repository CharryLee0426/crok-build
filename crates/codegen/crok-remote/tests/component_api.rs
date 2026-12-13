//! The relay client against a fake relay on 127.0.0.1: the sign-in functions over Convex's HTTP API, how every kind
//! of bad answer (an error status, a page instead of JSON, a wrong shape, nobody listening) is reported, the device
//! sign-in's polling until a code is approved, denied or expires, and a link whose device was signed out elsewhere.

mod common;

use std::time::{Duration, Instant};

use common::{FakeRelay, FakeServer, Home, Response, refused, success, unreachable_url};
use crok_remote::api::{AccessToken, Api, ApiError, LoginPoll, LoginStart};
use crok_remote::login::{self, LoginError, LoginRequest};
use serde_json::{Value, json};

fn api(relay: &FakeRelay) -> Api {
    // A trailing slash, as people paste it: normalized away.
    Api::new(&format!("{}/", relay.url())).unwrap()
}

#[tokio::test]
async fn a_sign_in_starts_with_the_computers_name_platform_and_client() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:start",
        vec![success(common::login_start("BCDF-GHJK", true))],
    );
    let api = api(&relay);
    assert_eq!(api.server(), relay.url());
    let start = api
        .start_login("Test Computer", "Ubuntu 24.04 LTS", "crok 9.9.9")
        .await
        .unwrap();
    assert_eq!(start.user_code, "BCDF-GHJK");
    assert_eq!(start.device_code, "device-code-BCDF-GHJK");
    assert_eq!(
        start.verification_url_complete.as_deref(),
        Some("https://crok.example/link?code=BCDF-GHJK")
    );
    assert_eq!(start.interval, 1.0);
    let calls = relay.calls();
    assert_eq!(calls.len(), 1);
    assert_eq!(calls[0].kind, "mutation");
    assert_eq!(calls[0].path, "deviceAuth:start");
    assert_eq!(calls[0].bearer, None);
    assert_eq!(
        calls[0].args,
        json!({ "kind": "computer", "name": "Test Computer", "platform": "Ubuntu 24.04 LTS", "client": "crok 9.9.9" })
    );
}

/// Each status the relay polls with, including one it may add later (treated as expired, so the person starts
/// over rather than waiting forever).
#[tokio::test]
async fn poll_answers_become_outcomes() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:poll",
        vec![
            success(json!({ "status": "pending" })),
            success(json!({ "status": "denied" })),
            success(json!({ "status": "expired" })),
            success(json!({ "status": "consumed" })),
            success(common::approved("dev-1", "crr_1")),
        ],
    );
    let api = api(&relay);
    assert!(matches!(api.poll_login("dc").await, Ok(LoginPoll::Pending)));
    assert!(matches!(api.poll_login("dc").await, Ok(LoginPoll::Denied)));
    assert!(matches!(api.poll_login("dc").await, Ok(LoginPoll::Expired)));
    assert!(matches!(api.poll_login("dc").await, Ok(LoginPoll::Expired)));
    let Ok(LoginPoll::Approved {
        device_id,
        refresh_token,
        access_token,
        access_token_expires_at,
        account,
    }) = api.poll_login("dc").await
    else {
        panic!("approved");
    };
    assert_eq!(device_id, "dev-1");
    assert_eq!(refresh_token, "crr_1");
    assert_eq!(access_token, "jwt-dev-1");
    assert!(access_token_expires_at > 0.0);
    assert_eq!(account.display(), "Ada Lovelace (ada@example.com)");
    assert_eq!(
        account.image_url.as_deref(),
        Some("https://img.example/ada.png")
    );
    assert!(
        relay
            .args_of("deviceAuth:poll")
            .iter()
            .all(|args| args == &json!({ "deviceCode": "dc" }))
    );
}

/// An approval without the tokens is a relay fault, not a sign-in; one without the account still signs in.
#[tokio::test]
async fn an_approval_must_carry_the_tokens() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:poll",
        vec![
            success(json!({ "status": "approved", "deviceId": "d" })),
            success(json!({ "status": "approved", "deviceId": "d", "refreshToken": "r", "accessToken": "a" })),
        ],
    );
    let api = api(&relay);
    let error = api.poll_login("dc").await.unwrap_err();
    assert!(matches!(error, ApiError::Transport(_)));
    assert_eq!(
        error.to_string(),
        "the relay approved the sign-in without a token"
    );
    let Ok(LoginPoll::Approved {
        account,
        access_token_expires_at,
        ..
    }) = api.poll_login("dc").await
    else {
        panic!("approved");
    };
    assert_eq!(account, Default::default());
    assert_eq!(access_token_expires_at, 0.0);
}

#[tokio::test]
async fn tokens_are_refreshed_and_devices_signed_out() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:refresh",
        vec![success(common::access_token("dev-1"))],
    );
    relay.answer("deviceAuth:logout", vec![success(Value::Null)]);
    let api = api(&relay);
    let AccessToken {
        device_id,
        access_token,
        ..
    } = api.refresh("crr_1").await.unwrap();
    assert_eq!(
        (device_id.as_str(), access_token.as_str()),
        ("dev-1", "jwt-dev-1")
    );
    api.logout("crr_1").await.unwrap();
    assert_eq!(relay.paths(), ["deviceAuth:refresh", "deviceAuth:logout"]);
    assert_eq!(
        relay.args_of("deviceAuth:logout"),
        [json!({ "refreshToken": "crr_1" })]
    );
}

/// `REVOKED` (signed out from another device) is told apart from every other refusal: only it costs the computer
/// its credentials.
#[tokio::test]
async fn a_revoked_device_is_told_apart_from_other_refusals() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:refresh",
        vec![
            refused("REVOKED", "This device was signed out."),
            refused("OFFLINE", "The relay is restarting."),
        ],
    );
    let api = api(&relay);
    let revoked = api.refresh("crr_1").await.unwrap_err();
    assert!(revoked.is_revoked());
    assert_eq!(revoked.to_string(), "This device was signed out.");
    let offline = api.refresh("crr_1").await.unwrap_err();
    assert_eq!(offline.code(), Some("OFFLINE"));
    assert!(!offline.is_revoked());
}

/// One-off reads as the device carry its access token.
#[tokio::test]
async fn a_query_carries_the_device_token() {
    let relay = FakeRelay::start();
    relay.answer(
        "sessions:list",
        vec![success(
            json!([{ "sessionId": "s1" }, { "sessionId": "s2" }]),
        )],
    );
    let api = api(&relay);
    let sessions: Vec<Value> = api
        .query_as("sessions:list", json!({ "limit": 2.0 }), "jwt-dev-1")
        .await
        .unwrap();
    assert_eq!(sessions.len(), 2);
    let call = &relay.calls()[0];
    assert_eq!(call.kind, "query");
    assert_eq!(call.bearer.as_deref(), Some("jwt-dev-1"));
    assert_eq!(call.args, json!({ "limit": 2.0 }));
}

/// What a relay or something in front of it may answer instead of a Convex response, and what it becomes.
#[tokio::test]
async fn bad_answers_are_transport_failures_with_the_reason() {
    let server = FakeServer::start(|request| match request.path.as_str() {
        "/api/mutation" => {
            let body: Value = serde_json::from_slice(&request.body).unwrap();
            match body["path"].as_str().unwrap() {
                // Convex's own answer to a token it cannot verify.
                "unauthorized" => Response::json(
                    json!({ "code": "Unauthenticated", "message": "Could not verify OIDC token" }),
                )
                .with_status(401),
                "gateway" => Response::status(502).with_body("<html>Bad Gateway</html>"),
                "broken" => Response::bytes("{\"status\": \"succ"),
                "empty" => Response::status(500),
                "shape" => common::success(json!({ "userCode": 7 })),
                other => panic!("{other}"),
            }
        }
        _ => Response::status(404),
    });
    let api = Api::new(&server.base).unwrap();
    let call = |path: &'static str| {
        let api = api.clone();
        async move { api.mutation::<Value>(path, json!({})).await.unwrap_err() }
    };

    let error = call("unauthorized").await;
    assert!(matches!(error, ApiError::Transport(_)), "{error}");
    assert!(
        error.to_string().starts_with("unexpected relay response"),
        "{error}"
    );
    assert!(!error.is_revoked());

    for (path, status) in [("gateway", "502"), ("broken", "200"), ("empty", "500")] {
        let error = call(path).await;
        assert!(matches!(error, ApiError::Transport(_)), "{path}: {error}");
        let text = error.to_string();
        assert!(
            text.contains(&format!("the relay at {} answered {status}", server.base)),
            "{path}: {text}"
        );
        assert!(text.contains("without JSON"), "{path}: {text}");
    }

    let error = api
        .mutation::<LoginStart>("shape", json!({}))
        .await
        .unwrap_err();
    assert!(matches!(error, ApiError::Transport(_)));
    assert!(
        error.to_string().starts_with("shape: unexpected result"),
        "{error}"
    );
}

#[tokio::test]
async fn a_relay_nobody_runs_is_named() {
    let url = unreachable_url();
    let api = Api::new(&url).unwrap();
    let error = api.refresh("crr_1").await.unwrap_err();
    assert!(matches!(error, ApiError::Transport(_)));
    assert!(
        error
            .to_string()
            .starts_with(&format!("cannot reach the relay at {url}")),
        "{error}"
    );
}

/// A function the relay does not have (an older relay) is the relay's error, with its message.
#[tokio::test]
async fn an_unknown_function_is_the_relays_error() {
    let relay = FakeRelay::start();
    let error = api(&relay).logout("crr_1").await.unwrap_err();
    assert!(matches!(error, ApiError::Function { code: None, .. }));
    assert!(error.to_string().contains("deviceAuth:logout"), "{error}");
}

fn request(relay: &FakeRelay) -> LoginRequest {
    LoginRequest {
        server: relay.url(),
        device_name: "Test Computer".into(),
        platform: "Linux".into(),
        client: "crok 9.9.9".into(),
    }
}

/// A start the relay refuses (too many sign-ins, say) is an error with its reason.
#[tokio::test]
async fn a_refused_start_says_why() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:start",
        vec![refused(
            "RATE_LIMITED",
            "Too many sign-ins; try again in a minute.",
        )],
    );
    let error = login::begin(&api(&relay), &request(&relay))
        .await
        .unwrap_err();
    assert!(matches!(error, LoginError::Other(_)));
    assert_eq!(
        error.to_string(),
        "could not start the sign-in: Too many sign-ins; try again in a minute."
    );
}

/// The device flow: begin, then wait while the code is pending, polling no faster than the relay asks (and never
/// faster than once a second), until it is approved; the credentials are saved for the next process.
#[tokio::test]
async fn an_approved_code_signs_the_computer_in_and_saves_it() {
    let home = Home::take().await;
    let relay = FakeRelay::signing_in("BCDF-GHJK", "dev-1", "crr_1");
    let mut start = common::login_start("BCDF-GHJK", true);
    // Asking for a poll every 10 ms is not honoured.
    start["interval"] = json!(0.01);
    relay.answer("deviceAuth:start", vec![success(start)]);
    let api = api(&relay);
    let request = request(&relay);
    let start = login::begin(&api, &request).await.unwrap();
    let began = Instant::now();
    let before = chrono::Utc::now().timestamp_millis();
    let credentials = login::wait(&api, &request, &start).await.unwrap();
    assert!(
        began.elapsed() >= Duration::from_millis(1900),
        "{:?}",
        began.elapsed()
    );

    assert_eq!(credentials.server, relay.url());
    assert_eq!(credentials.device_id, "dev-1");
    assert_eq!(credentials.refresh_token, "crr_1");
    assert_eq!(credentials.device_name, "Test Computer");
    assert_eq!(
        credentials.account.email.as_deref(),
        Some("ada@example.com")
    );
    assert!(credentials.linked_at >= before);
    assert_eq!(home.saved(), Some(credentials.clone()));
    assert_eq!(crok_remote::credentials::load().unwrap(), Some(credentials));
    assert_eq!(
        relay.paths(),
        ["deviceAuth:start", "deviceAuth:poll", "deviceAuth:poll"]
    );
}

#[tokio::test]
async fn a_denied_or_expired_code_saves_nothing() {
    let home = Home::take().await;
    for (status, denied) in [("denied", true), ("expired", false)] {
        let relay = FakeRelay::start();
        relay.answer(
            "deviceAuth:poll",
            vec![success(json!({ "status": status }))],
        );
        let start: LoginStart =
            serde_json::from_value(common::login_start("BCDF-GHJK", true)).unwrap();
        let error = login::wait(&api(&relay), &request(&relay), &start)
            .await
            .unwrap_err();
        if denied {
            assert!(matches!(error, LoginError::Denied), "{error}");
        } else {
            assert!(matches!(error, LoginError::Expired), "{error}");
        }
        assert_eq!(home.saved(), None);
    }
}

/// A code still pending when it runs out is given up on here too, whatever the relay keeps saying.
#[tokio::test]
async fn a_code_pending_past_its_expiry_is_expired() {
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:poll",
        vec![success(json!({ "status": "pending" }))],
    );
    let mut start: LoginStart =
        serde_json::from_value(common::login_start("BCDF-GHJK", true)).unwrap();
    start.expires_at = chrono::Utc::now().timestamp_millis() as f64 - 10_000.0;
    let error = login::wait(&api(&relay), &request(&relay), &start)
        .await
        .unwrap_err();
    assert!(matches!(error, LoginError::Expired));
    assert_eq!(relay.paths(), ["deviceAuth:poll"]);
}

/// A dropped connection or a gateway page while waiting is retried (the code stays good for minutes); an error
/// the relay itself states is not.
#[tokio::test]
async fn polling_rides_out_transport_failures_but_not_refusals() {
    let _home = Home::take().await;
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:poll",
        vec![
            Response::status(502).with_body("Bad Gateway"),
            success(common::approved("dev-2", "crr_2")),
        ],
    );
    let start: LoginStart = serde_json::from_value(common::login_start("BCDF-GHJK", true)).unwrap();
    let credentials = login::wait(&api(&relay), &request(&relay), &start)
        .await
        .unwrap();
    assert_eq!(credentials.device_id, "dev-2");

    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:poll",
        vec![refused("INVALID", "Unknown device code.")],
    );
    let error = login::wait(&api(&relay), &request(&relay), &start)
        .await
        .unwrap_err();
    assert!(matches!(error, LoginError::Other(_)));
    assert_eq!(error.to_string(), "Unknown device code.");
    assert_eq!(relay.paths(), ["deviceAuth:poll"]);
}

fn link_config(credentials: crok_remote::Credentials) -> crok_remote::link::LinkConfig {
    crok_remote::link::LinkConfig {
        credentials,
        app: crok_remote::HostApp::Cli,
        app_version: "9.9.9".into(),
        can_adopt: false,
    }
}

/// A running crok whose computer was signed out from the phone: the first token refresh is answered `REVOKED`,
/// so the link deletes the credentials and says so, without opening a connection.
#[tokio::test]
async fn a_link_for_a_device_signed_out_elsewhere_deletes_the_credentials() {
    let home = Home::take().await;
    let relay = FakeRelay::start();
    relay.answer(
        "deviceAuth:refresh",
        vec![refused("REVOKED", "This device was signed out.")],
    );
    let credentials = home.sign_in(&relay.url(), "dev-1", "crr_1");
    let (link, mut events) = crok_remote::link::Link::spawn(link_config(credentials)).unwrap();
    let event = tokio::time::timeout(Duration::from_secs(10), events.recv())
        .await
        .expect("the link answers")
        .expect("an event");
    assert!(
        matches!(event, crok_remote::link::FromRelay::SignedOut),
        "{event:?}"
    );
    assert_eq!(home.saved(), None);
    assert_eq!(
        relay.args_of("deviceAuth:refresh"),
        [json!({ "refreshToken": "crr_1" })]
    );
    tokio::time::timeout(Duration::from_secs(5), link.stop())
        .await
        .expect("the link thread ends")
        .ok();
}

/// A relay that cannot be reached keeps the link connecting (and the computer signed in) until it is stopped.
#[tokio::test]
async fn a_link_to_an_unreachable_relay_keeps_trying_until_stopped() {
    let home = Home::take().await;
    let credentials = home.sign_in(&unreachable_url(), "dev-1", "crr_1");
    let (link, mut events) =
        crok_remote::link::Link::spawn(link_config(credentials.clone())).unwrap();
    let event = tokio::time::timeout(Duration::from_secs(10), events.recv())
        .await
        .expect("the link answers")
        .expect("an event");
    assert!(
        matches!(
            event,
            crok_remote::link::FromRelay::State(crok_remote::link::LinkState::Connecting)
        ),
        "{event:?}"
    );
    tokio::time::timeout(Duration::from_secs(5), link.stop())
        .await
        .expect("stopping ends the link")
        .expect("the link said it stopped");
    assert_eq!(home.saved(), Some(credentials));
}
