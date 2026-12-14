use super::*;
use wiremock::matchers::{body_json, body_string_contains, method, path};
use wiremock::{Mock, MockServer, ResponseTemplate};

#[test]
fn oauth_urls_include_pkce_and_protected_callback() {
    for provider in [ModelProvider::OpenRouter, ModelProvider::OpenAiCodex] {
        let redirect = Url::parse("http://localhost:1455/auth/callback").unwrap();
        let flow = AuthorizationFlow::new(provider, redirect).unwrap();
        let params: std::collections::HashMap<_, _> = flow.authorize_url.query_pairs().collect();
        assert_eq!(
            params.get("code_challenge_method").map(|s| s.as_ref()),
            Some("S256")
        );
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(flow.verifier.as_bytes()));
        assert_eq!(
            params.get("code_challenge").map(|s| s.as_ref()),
            Some(challenge.as_str())
        );
        assert!(flow.verifier.len() >= 43);
        if provider == ModelProvider::OpenRouter {
            let callback = Url::parse(params.get("callback_url").unwrap()).unwrap();
            assert!(
                callback
                    .query_pairs()
                    .any(|(key, value)| key == "state" && value == flow.state)
            );
        } else {
            assert_eq!(
                params.get("state").map(|s| s.as_ref()),
                Some(flow.state.as_str())
            );
            assert_eq!(
                params.get("client_id").map(|s| s.as_ref()),
                Some(CODEX_CLIENT_ID)
            );
        }
    }
}

#[test]
fn callback_rejects_forgery_missing_and_duplicate_parameters() {
    let expected = Url::parse("http://localhost:1455/auth/callback").unwrap();
    for input in [
        "http://localhost:1455/auth/callback?code=secret",
        "http://localhost:1455/auth/callback?code=secret&state=wrong",
        "http://localhost:1455/auth/callback?code=secret&state=expected&state=expected",
        "http://localhost:1455/auth/callback?code=one&code=two&state=expected",
        "http://localhost:1455/other?code=secret&state=expected",
        "http://attacker.test:1455/auth/callback?code=secret&state=expected",
        "http://localhost:1456/auth/callback?code=secret&state=expected",
        "http://localhost:1455/auth/callback?state=expected",
        "http://localhost:1455/auth/callback?state=expected&code=",
        "http://localhost:1455/auth/callback?state=expected&code=secret#fragment",
    ] {
        let error =
            validate_callback(&expected, "expected", &Url::parse(input).unwrap()).unwrap_err();
        assert!(!error.to_string().contains("secret"));
    }
    let valid =
        Url::parse("http://localhost:1455/auth/callback?state=expected&code=valid-code").unwrap();
    assert_eq!(
        validate_callback(&expected, "expected", &valid).unwrap(),
        "valid-code"
    );
}

#[tokio::test]
async fn invalid_callback_does_not_consume_login() {
    let (tx, mut rx) = oneshot::channel();
    let state = CallbackState {
        redirect_url: Url::parse("http://localhost:1455/auth/callback").unwrap(),
        expected_state: "expected".to_owned(),
        result: Arc::new(Mutex::new(Some(tx))),
    };
    let wrong = callback(
        State(state.clone()),
        "/auth/callback?state=wrong&code=secret".parse().unwrap(),
    )
    .await;
    assert_eq!(wrong.status(), StatusCode::BAD_REQUEST);
    assert!(matches!(
        rx.try_recv(),
        Err(oneshot::error::TryRecvError::Empty)
    ));
    let correct = callback(
        State(state.clone()),
        "/auth/callback?state=expected&code=valid-code"
            .parse()
            .unwrap(),
    )
    .await;
    assert_eq!(correct.status(), StatusCode::OK);
    assert_eq!(rx.await.unwrap().unwrap(), "valid-code");
    let reused = callback(
        State(state),
        "/auth/callback?state=expected&code=valid-code"
            .parse()
            .unwrap(),
    )
    .await;
    assert_eq!(reused.status(), StatusCode::CONFLICT);
}

#[tokio::test]
async fn denial_requires_state_and_stops_login_without_echoing_details() {
    let (tx, rx) = oneshot::channel();
    let state = CallbackState {
        redirect_url: Url::parse("http://localhost:1455/auth/callback").unwrap(),
        expected_state: "expected".to_owned(),
        result: Arc::new(Mutex::new(Some(tx))),
    };
    let response = callback(
        State(state),
        "/auth/callback?state=expected&error=denied&error_description=secret"
            .parse()
            .unwrap(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::BAD_REQUEST);
    let error = rx.await.unwrap().unwrap_err();
    assert!(!error.to_string().contains("secret"));
}

#[tokio::test]
async fn openrouter_exchange_uses_pkce_and_returns_api_key() {
    let server = MockServer::start().await;
    Mock::given(method("POST"))
        .and(body_json(serde_json::json!({
            "code": "code", "code_verifier": "verifier", "code_challenge_method": "S256"
        })))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(serde_json::json!({"key": "openrouter-key"})),
        )
        .expect(1)
        .mount(&server)
        .await;
    let credential = exchange_openrouter("code", "verifier", &server.uri())
        .await
        .unwrap();
    assert_eq!(credential.access_token(), "openrouter-key");
    assert!(credential.expires_at().is_none());
}

#[tokio::test]
async fn codex_exchange_uses_authorization_code_grant() {
    let server = MockServer::start().await;
    let token = format!(
        "e30.{}.signature",
        URL_SAFE_NO_PAD
            .encode(r#"{"https://api.openai.com/auth":{"chatgpt_account_id":"account"}}"#)
    );
    Mock::given(method("POST"))
        .and(body_string_contains("grant_type=authorization_code"))
        .and(body_string_contains(
            "redirect_uri=http%3A%2F%2Flocalhost%3A1455%2Fauth%2Fcallback",
        ))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({
            "access_token": token, "refresh_token": "refresh", "expires_in": 3600
        })))
        .expect(1)
        .mount(&server)
        .await;
    let flow = AuthorizationFlow::new(
        ModelProvider::OpenAiCodex,
        Url::parse(CODEX_REDIRECT_URI).unwrap(),
    )
    .unwrap();
    let credential = exchange_codex("code", &flow, &server.uri()).await.unwrap();
    assert_eq!(credential.account_id(), Some("account"));
    assert_eq!(credential.access_token(), token);
}

#[tokio::test]
async fn token_exchange_does_not_follow_redirects_with_secrets() {
    let server = MockServer::start().await;
    Mock::given(path("/redirect"))
        .respond_with(
            ResponseTemplate::new(307)
                .insert_header("location", format!("{}/capture", server.uri())),
        )
        .expect(1)
        .mount(&server)
        .await;
    Mock::given(path("/capture"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(serde_json::json!({"key": "unexpected-key"})),
        )
        .expect(0)
        .mount(&server)
        .await;
    let error = exchange_openrouter(
        "secret-code",
        "secret-verifier",
        &format!("{}/redirect", server.uri()),
    )
    .await
    .unwrap_err();
    assert!(!format!("{error:#}").contains("secret"));
}

fn token(claims: serde_json::Value) -> String {
    format!("e30.{}.sig", URL_SAFE_NO_PAD.encode(claims.to_string()))
}

fn account_claims(account: &str) -> serde_json::Value {
    serde_json::json!({"https://api.openai.com/auth": {"chatgpt_account_id": account}})
}

/// Key-only providers have no authorization page to build.
#[test]
fn key_only_providers_have_no_authorization_flow() {
    for provider in ModelProvider::ALL
        .into_iter()
        .filter(|p| !p.has_browser_sign_in())
    {
        let redirect = Url::parse("http://127.0.0.1:1/cb").unwrap();
        let Err(error) = AuthorizationFlow::new(provider, redirect) else {
            panic!("{provider} has no browser sign-in");
        };
        assert!(error.to_string().contains("paste an API key"), "{error}");
    }
}

/// The OpenRouter callback carries the state inside `callback_url`; the Codex flow asks for the
/// scopes a refresh needs and names this client as the originator.
#[test]
fn authorization_urls_carry_what_each_provider_needs() {
    let redirect = Url::parse("http://127.0.0.1:4321/oauth/callback/x").unwrap();
    let openrouter = AuthorizationFlow::new(ModelProvider::OpenRouter, redirect).unwrap();
    assert_eq!(openrouter.authorize_url.host_str(), Some("openrouter.ai"));
    assert_eq!(
        openrouter.redirect_url.query_pairs().count(),
        1,
        "only the state is added to the callback"
    );
    let codex = AuthorizationFlow::new(
        ModelProvider::OpenAiCodex,
        Url::parse(CODEX_REDIRECT_URI).unwrap(),
    )
    .unwrap();
    let params: std::collections::HashMap<_, _> = codex.authorize_url.query_pairs().collect();
    assert_eq!(params["response_type"], "code");
    assert!(
        params["scope"]
            .split(' ')
            .any(|scope| scope == "offline_access")
    );
    assert_eq!(params["redirect_uri"], CODEX_REDIRECT_URI);
    assert_eq!(params["originator"], "grok");
    // Two flows never share a verifier or a state.
    let again = AuthorizationFlow::new(
        ModelProvider::OpenAiCodex,
        Url::parse(CODEX_REDIRECT_URI).unwrap(),
    )
    .unwrap();
    assert_ne!(codex.verifier, again.verifier);
    assert_ne!(codex.state, again.state);
}

/// The account comes from the access token, else from the id token; a token response without
/// one, without a usable access token or lifetime, or (on first sign-in) without a refresh token
/// is refused.
#[test]
fn codex_token_responses_must_name_an_account_and_a_refresh_token() {
    let response = |access: String, refresh: Option<&str>, expires_in: u64, id: Option<String>| {
        TokenResponse {
            access_token: access,
            refresh_token: refresh.map(str::to_owned),
            expires_in,
            id_token: id,
        }
    };
    let from_access = credentials_from_token(
        response(token(account_claims("acct-a")), Some("r"), 60, None),
        None,
    )
    .unwrap();
    assert_eq!(from_access.account_id(), Some("acct-a"));
    assert!(from_access.expires_at().unwrap() >= now() + 59);

    let from_id = credentials_from_token(
        response(
            token(serde_json::json!({"sub": "x"})),
            Some("r"),
            60,
            Some(token(account_claims("acct-id"))),
        ),
        None,
    )
    .unwrap();
    assert_eq!(from_id.account_id(), Some("acct-id"));

    for (bad, why) in [
        (
            response(token(serde_json::json!({})), Some("r"), 60, None),
            "account",
        ),
        (response(String::new(), Some("r"), 60, None), "Invalid"),
        (
            response(token(account_claims("a")), Some("r"), 0, None),
            "Invalid",
        ),
        (
            response(token(account_claims("a")), Some(""), 60, None),
            "refresh token",
        ),
        (
            response(token(account_claims("a")), None, 60, None),
            "refresh token",
        ),
        (
            response(token(account_claims("a")), Some("r"), u64::MAX, None),
            "expiration",
        ),
    ] {
        let error = credentials_from_token(bad, None).unwrap_err();
        assert!(error.to_string().contains(why), "{why}: {error}");
    }
}

/// Account ids need a three-part token whose payload holds the claim as a non-empty string.
#[test]
fn account_ids_need_a_three_part_token_with_the_claim() {
    assert_eq!(
        account_id_from_token(&token(account_claims("acct"))).as_deref(),
        Some("acct")
    );
    for bad in [
        "only.two".to_owned(),
        format!("{}.extra", token(account_claims("acct"))),
        "a.!!!.c".to_owned(),
        token(account_claims("")),
        token(serde_json::json!({"https://api.openai.com/auth": {"chatgpt_account_id": 1}})),
        "plain".to_owned(),
    ] {
        assert_eq!(account_id_from_token(&bad), None, "{bad}");
    }
}

/// Token endpoint replies are bounded: an error status, an oversized body and invalid JSON are
/// each refused without echoing the body, which may hold secrets.
#[tokio::test]
async fn token_replies_are_bounded_and_never_echoed() {
    let server = MockServer::start().await;
    Mock::given(path("/status"))
        .respond_with(ResponseTemplate::new(500).set_body_string("secret-status-body"))
        .mount(&server)
        .await;
    Mock::given(path("/huge"))
        .respond_with(ResponseTemplate::new(200).set_body_string(format!(
            "{{\"key\":\"secret-{}\"}}",
            "x".repeat(1024 * 1024)
        )))
        .mount(&server)
        .await;
    Mock::given(path("/garbled"))
        .respond_with(ResponseTemplate::new(200).set_body_string("{\"key\": secret-garbled"))
        .mount(&server)
        .await;
    Mock::given(path("/missing"))
        .respond_with(
            ResponseTemplate::new(200).set_body_json(serde_json::json!({"note": "secret-note"})),
        )
        .mount(&server)
        .await;
    for (route, why) in [
        ("status", "HTTP 500"),
        ("huge", "too large"),
        ("garbled", "invalid JSON"),
        ("missing", "missing required fields"),
    ] {
        let error = exchange_openrouter("c", "v", &format!("{}/{route}", server.uri()))
            .await
            .unwrap_err();
        let text = format!("{error:#}");
        assert!(text.contains(why), "{route}: {text}");
        assert!(!text.contains("secret"), "{route}: {text}");
    }
    // An OpenRouter key from the exchange is checked like a pasted one.
    Mock::given(path("/blank"))
        .respond_with(ResponseTemplate::new(200).set_body_json(serde_json::json!({"key": "  "})))
        .mount(&server)
        .await;
    assert!(
        exchange_openrouter("c", "v", &format!("{}/blank", server.uri()))
            .await
            .is_err()
    );
}

/// A Codex refresh without a stored refresh token fails before any request.
#[tokio::test]
async fn refreshing_without_a_refresh_token_fails_locally() {
    let credential = ProviderCredential {
        provider: ModelProvider::OpenAiCodex,
        access_token: token(account_claims("acct")),
        refresh_token: None,
        expires_at: Some(0),
        account_id: Some("acct".to_owned()),
        issued_at: 0,
    };
    let error = refresh_codex(&credential, "http://127.0.0.1:1/never")
        .await
        .unwrap_err();
    assert!(error.to_string().contains("refresh token"), "{error}");
}

/// The callback page is never cached and is plain text.
#[tokio::test]
async fn the_callback_page_is_plain_text_and_not_cached() {
    let (tx, _rx) = oneshot::channel();
    let state = CallbackState {
        redirect_url: Url::parse("http://127.0.0.1:4321/oauth/callback/x").unwrap(),
        expected_state: "s".to_owned(),
        result: Arc::new(Mutex::new(Some(tx))),
    };
    let response = callback(
        State(state),
        "/oauth/callback/x?state=s&code=c".parse().unwrap(),
    )
    .await;
    assert_eq!(response.status(), StatusCode::OK);
    assert_eq!(response.headers()["cache-control"], "no-store");
    assert!(
        response.headers()["content-type"]
            .to_str()
            .unwrap()
            .starts_with("text/plain")
    );
}
