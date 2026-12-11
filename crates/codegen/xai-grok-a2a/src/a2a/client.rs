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
