//! HTTP/JSON-RPC 2.0/REST/SSE client for Google's Agent2Agent (A2A) protocol v0.3.0.

use std::collections::BTreeMap;
use std::pin::Pin;
use std::sync::Arc;
use std::time::Duration;

use dashmap::DashMap;
use eventsource_stream::Eventsource;
use futures::Stream;
use futures_util::StreamExt;
use reqwest::header::{ACCEPT, AUTHORIZATION, CONTENT_TYPE, HeaderMap, HeaderName, HeaderValue};
use serde_json::Value;
use url::Url;

use super::types::{
    A2aError, AgentCard, JsonRpcRequest, JsonRpcResponse, LEGACY_AGENT_CARD_PATH,
    MessageSendParams, SendMessageResult, StreamEvent, Task, TaskIdParams, TaskQueryParams,
    TransportProtocol, WELL_KNOWN_AGENT_CARD_PATH,
};
use crate::a2ui::{A2UI_A2A_EXTENSION_URI, a2ui_renderer_capabilities};

/// Authentication configuration for connecting to a remote A2A server.
#[derive(Debug, Clone, Default)]
pub struct A2aAuth {
    /// Bearer token sent as `Authorization: Bearer <token>`.
    pub bearer_token: Option<String>,
    /// Extra HTTP headers (e.g. `X-API-Key`).
    pub headers: BTreeMap<String, String>,
}

impl A2aAuth {
    pub fn bearer(token: impl Into<String>) -> Self {
        Self {
            bearer_token: Some(token.into()),
            headers: BTreeMap::new(),
        }
    }

    fn apply_headers(&self, map: &mut HeaderMap) {
        if let Some(token) = &self.bearer_token
            && !token.trim().is_empty()
            && let Ok(val) = HeaderValue::from_str(&format!("Bearer {}", token.trim()))
        {
            map.insert(AUTHORIZATION, val);
        }
        for (k, v) in &self.headers {
            if let (Ok(name), Ok(val)) = (
                HeaderName::from_bytes(k.as_bytes()),
                HeaderValue::from_str(v),
            ) {
                map.insert(name, val);
            }
        }
    }
}

/// Configuration for [`A2aClient`].
#[derive(Debug, Clone)]
pub struct A2aClientConfig {
    pub timeout: Duration,
    pub advertise_a2ui: bool,
}

impl Default for A2aClientConfig {
    fn default() -> Self {
        Self {
            timeout: Duration::from_secs(120),
            advertise_a2ui: true,
        }
    }
}

/// Async client capable of discovering remote A2A servers and executing tasks over
/// JSON-RPC 2.0, HTTP+JSON REST, and Server-Sent Events (SSE).
#[derive(Debug, Clone)]
pub struct A2aClient {
    http: reqwest::Client,
    config: A2aClientConfig,
    card_cache: Arc<DashMap<String, AgentCard>>,
}

impl A2aClient {
    pub fn new(config: A2aClientConfig) -> Result<Self, A2aError> {
        let http = reqwest::Client::builder()
            .timeout(config.timeout)
            .user_agent("crok-a2a/0.3.0")
            .build()?;
        Ok(Self {
            http,
            config,
            card_cache: Arc::new(DashMap::new()),
        })
    }

    pub fn with_default_config() -> Result<Self, A2aError> {
        Self::new(A2aClientConfig::default())
    }

    /// Discover a remote agent's [`AgentCard`] via `/.well-known/agent-card.json`
    /// (falling back to legacy `/.well-known/agent.json`, or fetching the exact URL if
    /// it already ends with `.json`).
    pub async fn discover_agent_card(
        &self,
        base_url: &str,
        auth: Option<&A2aAuth>,
    ) -> Result<AgentCard, A2aError> {
        let normalized = base_url.trim().trim_end_matches('/').to_string();
        if let Some(cached) = self.card_cache.get(&normalized) {
            return Ok(cached.clone());
        }

        let parsed = Url::parse(&normalized)
            .map_err(|e| A2aError::InvalidUrl(base_url.to_string(), e.to_string()))?;

        let candidates = if parsed.path().ends_with(".json") {
            vec![normalized.clone()]
        } else {
            vec![
                format!("{normalized}{WELL_KNOWN_AGENT_CARD_PATH}"),
                format!("{normalized}{LEGACY_AGENT_CARD_PATH}"),
            ]
        };

        let mut last_err = None;
        for candidate in candidates {
            let mut headers = HeaderMap::new();
            headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
            if let Some(auth) = auth {
                auth.apply_headers(&mut headers);
            }
            match self.http.get(&candidate).headers(headers).send().await {
                Ok(resp) if resp.status().is_success() => {
                    let card: AgentCard = resp.json().await?;
                    self.card_cache.insert(normalized.clone(), card.clone());
                    return Ok(card);
                }
                Ok(resp) => {
                    let status = resp.status().as_u16();
                    let body = resp.text().await.unwrap_or_default();
                    last_err = Some(A2aError::HttpStatus { status, body });
                }
                Err(err) => {
                    last_err = Some(A2aError::Http(err));
                }
            }
        }

        Err(last_err.unwrap_or_else(|| A2aError::Server("failed to discover agent card".into())))
    }

    /// Remove a cached [`AgentCard`] so subsequent discovery refreshes it.
    pub fn invalidate_card_cache(&self, base_url: &str) {
        let normalized = base_url.trim().trim_end_matches('/');
        self.card_cache.remove(normalized);
    }

    /// Select the preferred transport and endpoint URL from an [`AgentCard`].
    pub fn select_endpoint(card: &AgentCard) -> (String, TransportProtocol) {
        let preferred = card
            .preferred_transport
            .clone()
            .unwrap_or(TransportProtocol::JsonRpc);
        if matches!(
            preferred,
            TransportProtocol::JsonRpc | TransportProtocol::HttpJson
        ) {
            return (card.url.clone(), preferred);
        }
        for iface in &card.additional_interfaces {
            if matches!(
                iface.transport,
                TransportProtocol::JsonRpc | TransportProtocol::HttpJson
            ) {
                return (iface.url.clone(), iface.transport.clone());
            }
        }
        (card.url.clone(), TransportProtocol::JsonRpc)
    }

    /// Send a synchronous A2A message (`message/send` via JSON-RPC 2.0, or `POST /v1/message:send` via REST).
    pub async fn send_message(
        &self,
        endpoint: &str,
        transport: &TransportProtocol,
        mut params: MessageSendParams,
        auth: Option<&A2aAuth>,
    ) -> Result<SendMessageResult, A2aError> {
        if self.config.advertise_a2ui {
            params
                .message
                .metadata
                .entry("a2uiRendererCapabilities".to_string())
                .or_insert_with(a2ui_renderer_capabilities);
        }

        match transport {
            TransportProtocol::HttpJson => {
                let url = format!("{}/v1/message:send", endpoint.trim_end_matches('/'));
                let mut headers = self.base_headers(auth);
                headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
                let resp = self
                    .http
                    .post(&url)
                    .headers(headers)
                    .json(&params)
                    .send()
                    .await?;
                Self::parse_http_json(resp).await
            }
            _ => {
                let val = self
                    .rpc_call(
                        endpoint,
                        "message/send",
                        serde_json::to_value(&params)?,
                        auth,
                    )
                    .await?;
                Ok(serde_json::from_value(val)?)
            }
        }
    }

    /// Stream an A2A message (`message/stream` via JSON-RPC 2.0 SSE).
    pub async fn stream_message(
        &self,
        endpoint: &str,
        mut params: MessageSendParams,
        auth: Option<&A2aAuth>,
    ) -> Result<Pin<Box<dyn Stream<Item = Result<StreamEvent, A2aError>> + Send>>, A2aError> {
        if self.config.advertise_a2ui {
            params
                .message
                .metadata
                .entry("a2uiRendererCapabilities".to_string())
                .or_insert_with(a2ui_renderer_capabilities);
        }

        let rpc_req = JsonRpcRequest::new(
            uuid::Uuid::new_v4().to_string(),
            "message/stream",
            Some(serde_json::to_value(&params)?),
        );

        let mut headers = self.base_headers(auth);
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));
        headers.insert(ACCEPT, HeaderValue::from_static("text/event-stream"));

        let resp = self
            .http
            .post(endpoint)
            .headers(headers)
            .json(&rpc_req)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(A2aError::HttpStatus { status, body });
        }

        // A server may answer with one JSON-RPC response instead of a stream (an error, such as
        // streaming not being supported, or a single result); read it rather than finding no events.
        let is_json = resp
            .headers()
            .get(CONTENT_TYPE)
            .and_then(|v| v.to_str().ok())
            .is_some_and(|v| v.trim_start().starts_with("application/json"));
        if is_json {
            let rpc_resp: JsonRpcResponse = resp.json().await?;
            if let Some(err) = rpc_resp.error {
                return Err(A2aError::Rpc {
                    code: err.code,
                    message: err.message,
                });
            }
            let events = rpc_resp
                .result
                .map(serde_json::from_value::<StreamEvent>)
                .transpose()?;
            return Ok(Box::pin(futures::stream::iter(events.into_iter().map(Ok))));
        }

        let byte_stream = resp.bytes_stream().eventsource();
        let stream = async_stream::try_stream! {
            futures_util::pin_mut!(byte_stream);
            while let Some(event) = byte_stream.next().await {
                let ev = event.map_err(|e| A2aError::Server(format!("SSE decode error: {e}")))?;
                let data = ev.data.trim();
                if data.is_empty() || data == "[DONE]" {
                    continue;
                }
                let rpc_resp: JsonRpcResponse = serde_json::from_str(data)?;
                if let Some(err) = rpc_resp.error {
                    Err(A2aError::Rpc {
                        code: err.code,
                        message: err.message,
                    })?;
                }
                if let Some(result) = rpc_resp.result {
                    let parsed: StreamEvent = serde_json::from_value(result)?;
                    yield parsed;
                }
            }
        };

        Ok(Box::pin(stream))
    }

    /// Retrieve current state of an A2A task (`tasks/get`).
    pub async fn get_task(
        &self,
        endpoint: &str,
        transport: &TransportProtocol,
        task_id: &str,
        history_length: Option<u32>,
        auth: Option<&A2aAuth>,
    ) -> Result<Task, A2aError> {
        match transport {
            TransportProtocol::HttpJson => {
                let mut url = format!("{}/v1/tasks/{task_id}", endpoint.trim_end_matches('/'));
                if let Some(len) = history_length {
                    url.push_str(&format!("?historyLength={len}"));
                }
                let headers = self.base_headers(auth);
                let resp = self.http.get(&url).headers(headers).send().await?;
                Self::parse_http_json(resp).await
            }
            _ => {
                let params = TaskQueryParams {
                    id: task_id.to_string(),
                    history_length,
                };
                let val = self
                    .rpc_call(endpoint, "tasks/get", serde_json::to_value(params)?, auth)
                    .await?;
                Ok(serde_json::from_value(val)?)
            }
        }
    }

    /// Request cancellation of an A2A task (`tasks/cancel`).
    pub async fn cancel_task(
        &self,
        endpoint: &str,
        transport: &TransportProtocol,
        task_id: &str,
        auth: Option<&A2aAuth>,
    ) -> Result<Task, A2aError> {
        match transport {
            TransportProtocol::HttpJson => {
                let url = format!(
                    "{}/v1/tasks/{task_id}:cancel",
                    endpoint.trim_end_matches('/')
                );
                let headers = self.base_headers(auth);
                let resp = self.http.post(&url).headers(headers).send().await?;
                Self::parse_http_json(resp).await
            }
            _ => {
                let params = TaskIdParams {
                    id: task_id.to_string(),
                };
                let val = self
                    .rpc_call(
                        endpoint,
                        "tasks/cancel",
                        serde_json::to_value(params)?,
                        auth,
                    )
                    .await?;
                Ok(serde_json::from_value(val)?)
            }
        }
    }

    fn base_headers(&self, auth: Option<&A2aAuth>) -> HeaderMap {
        let mut headers = HeaderMap::new();
        headers.insert(ACCEPT, HeaderValue::from_static("application/json"));
        if self.config.advertise_a2ui
            && let Ok(ext) = HeaderValue::from_str(A2UI_A2A_EXTENSION_URI)
        {
            headers.insert(HeaderName::from_static("x-a2a-extensions"), ext);
        }
        if let Some(auth) = auth {
            auth.apply_headers(&mut headers);
        }
        headers
    }

    async fn rpc_call(
        &self,
        endpoint: &str,
        method: &str,
        params: Value,
        auth: Option<&A2aAuth>,
    ) -> Result<Value, A2aError> {
        let req = JsonRpcRequest::new(uuid::Uuid::new_v4().to_string(), method, Some(params));
        let mut headers = self.base_headers(auth);
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

        let resp = self
            .http
            .post(endpoint)
            .headers(headers)
            .json(&req)
            .send()
            .await?;

        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(A2aError::HttpStatus { status, body });
        }

        let rpc_resp: JsonRpcResponse = resp.json().await?;
        if let Some(err) = rpc_resp.error {
            return Err(A2aError::Rpc {
                code: err.code,
                message: err.message,
            });
        }
        rpc_resp
            .result
            .ok_or_else(|| A2aError::Server("empty JSON-RPC result".into()))
    }

    async fn parse_http_json<T: serde::de::DeserializeOwned>(
        resp: reqwest::Response,
    ) -> Result<T, A2aError> {
        if !resp.status().is_success() {
            let status = resp.status().as_u16();
            let body = resp.text().await.unwrap_or_default();
            return Err(A2aError::HttpStatus { status, body });
        }
        Ok(resp.json().await?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::a2a::types::AgentInterface;

    fn card(preferred: Option<TransportProtocol>, extra: Vec<AgentInterface>) -> AgentCard {
        serde_json::from_value::<AgentCard>(serde_json::json!({
            "name": "n", "description": "d", "url": "http://127.0.0.1:1/a2a/v1", "version": "1"
        }))
        .map(|mut card| {
            card.preferred_transport = preferred;
            card.additional_interfaces = extra;
            card
        })
        .unwrap()
    }

    fn iface(url: &str, transport: TransportProtocol) -> AgentInterface {
        AgentInterface {
            url: url.into(),
            transport,
        }
    }

    /// A bearer token is trimmed into `Authorization: Bearer`, a blank token sends nothing, and
    /// extra headers that are not valid HTTP header names or values are skipped, not fatal.
    #[test]
    fn auth_headers_are_applied_and_invalid_ones_skipped() {
        let mut map = HeaderMap::new();
        let mut auth = A2aAuth::bearer("  tok-123  ");
        auth.headers.insert("X-API-Key".into(), "k".into());
        auth.headers.insert("bad header".into(), "v".into());
        auth.headers.insert("x-ok".into(), "line\nbreak".into());
        auth.apply_headers(&mut map);
        assert_eq!(map.get(AUTHORIZATION).unwrap(), "Bearer tok-123");
        assert_eq!(map.get("x-api-key").unwrap(), "k");
        assert_eq!(map.len(), 2, "{map:?}");

        let mut empty = HeaderMap::new();
        A2aAuth::bearer("   ").apply_headers(&mut empty);
        A2aAuth::default().apply_headers(&mut empty);
        assert!(empty.is_empty());
    }

    /// JSON-RPC and HTTP+JSON are spoken directly; a card preferring another transport is used
    /// through the first additional interface this client speaks, and otherwise its main URL
    /// is tried over JSON-RPC.
    #[test]
    fn endpoint_selection_follows_the_card() {
        assert_eq!(
            A2aClient::select_endpoint(&card(None, Vec::new())),
            (
                "http://127.0.0.1:1/a2a/v1".to_string(),
                TransportProtocol::JsonRpc
            )
        );
        assert_eq!(
            A2aClient::select_endpoint(&card(Some(TransportProtocol::HttpJson), Vec::new())).1,
            TransportProtocol::HttpJson
        );
        let grpc_first = card(
            Some(TransportProtocol::Grpc),
            vec![
                iface("http://h/grpc", TransportProtocol::Grpc),
                iface("http://h/rest", TransportProtocol::HttpJson),
                iface("http://h/rpc", TransportProtocol::JsonRpc),
            ],
        );
        assert_eq!(
            A2aClient::select_endpoint(&grpc_first),
            ("http://h/rest".to_string(), TransportProtocol::HttpJson)
        );
        let only_grpc = card(
            Some(TransportProtocol::Other("LOCAL-SUBAGENT".into())),
            vec![iface("http://h/grpc", TransportProtocol::Grpc)],
        );
        assert_eq!(
            A2aClient::select_endpoint(&only_grpc),
            (
                "http://127.0.0.1:1/a2a/v1".to_string(),
                TransportProtocol::JsonRpc
            )
        );
    }

    /// Every request advertises the A2UI extension (header) unless the client opts out, and
    /// always asks for JSON.
    #[test]
    fn base_headers_advertise_a2ui_only_when_configured() {
        let client = A2aClient::with_default_config().unwrap();
        let headers = client.base_headers(Some(&A2aAuth::bearer("t")));
        assert_eq!(headers.get(ACCEPT).unwrap(), "application/json");
        assert_eq!(
            headers.get("x-a2a-extensions").unwrap(),
            A2UI_A2A_EXTENSION_URI
        );
        assert_eq!(headers.get(AUTHORIZATION).unwrap(), "Bearer t");

        let quiet = A2aClient::new(A2aClientConfig {
            advertise_a2ui: false,
            ..A2aClientConfig::default()
        })
        .unwrap();
        let headers = quiet.base_headers(None);
        assert!(headers.get("x-a2a-extensions").is_none());
        assert!(headers.get(AUTHORIZATION).is_none());
    }

    #[test]
    fn default_config() {
        let config = A2aClientConfig::default();
        assert_eq!(config.timeout, Duration::from_secs(120));
        assert!(config.advertise_a2ui);
    }

    /// An unparseable base URL is reported as such before any request is made.
    #[tokio::test]
    async fn discovery_rejects_an_invalid_url() {
        let client = A2aClient::with_default_config().unwrap();
        let err = client
            .discover_agent_card("not a url", None)
            .await
            .unwrap_err();
        assert!(
            matches!(err, A2aError::InvalidUrl(ref raw, _) if raw == "not a url"),
            "{err}"
        );
    }
}
