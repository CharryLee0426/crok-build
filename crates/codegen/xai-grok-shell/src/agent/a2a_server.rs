//! Google A2A (Agent2Agent v0.3.0) HTTP Server runner backed by Crok.
//!
//! Exposes `/.well-known/agent-card.json`, JSON-RPC 2.0 (`message/send`, `message/stream`,
//! `tasks/get`, `tasks/cancel`, `tasks/resubscribe`), and REST `/v1/*` endpoints so external
//! Google A2A agents and orchestrators can collaborate with this Crok instance as a teammate.

use std::collections::BTreeMap;
use std::path::PathBuf;
use std::sync::Arc;

use async_trait::async_trait;
use xai_grok_a2a::a2a::{
    A2aError, A2aServerConfig, A2aServerHandle, A2aTaskExecutor, Artifact, Message, Part,
    TaskExecutionContext, TaskState,
};

/// Options for running the standalone `crok a2a serve` server.
#[derive(Debug, Clone)]
pub struct A2aServeOptions {
    pub bind_addr: String,
    pub public_url: Option<String>,
    pub agent_name: Option<String>,
    pub agent_description: Option<String>,
    pub auth_token: Option<String>,
    pub cwd: PathBuf,
    pub model: Option<String>,
}

/// Executor that delegates incoming A2A tasks to headless `crok agent` turns in `cwd`,
/// forwarding text artifacts and status updates cleanly over the A2A protocol.
pub struct SubprocessCrokA2aExecutor {
    pub crok_binary: PathBuf,
    pub cwd: PathBuf,
    pub model: Option<String>,
}

#[async_trait]
impl A2aTaskExecutor for SubprocessCrokA2aExecutor {
    async fn execute(&self, message: Message, ctx: TaskExecutionContext) -> Result<(), A2aError> {
        let prompt = message.text_content();
        if prompt.trim().is_empty() {
            ctx.update_status(
                TaskState::Failed,
                Some(Message::agent_text("Empty A2A prompt message")),
                true,
            );
            return Ok(());
        }

        let mut cmd = tokio::process::Command::new(&self.crok_binary);
        cmd.current_dir(&self.cwd);
        cmd.arg("agent").arg("-p").arg(&prompt);
        if let Some(model) = &self.model {
            cmd.arg("--model").arg(model);
        }
        cmd.env("CROK_REMOTE_BRIDGE", "0");

        let output = cmd
            .output()
            .await
            .map_err(|e| A2aError::Server(format!("failed to spawn crok agent: {e}")))?;

        if ctx.is_canceled() {
            return Ok(());
        }

        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();

        if !output.status.success() {
            let err_msg = if !stderr.is_empty() {
                stderr
            } else if !stdout.is_empty() {
                stdout
            } else {
                format!("crok agent exited with status {}", output.status)
            };
            ctx.update_status(TaskState::Failed, Some(Message::agent_text(err_msg)), true);
            return Ok(());
        }

        let reply = if stdout.is_empty() {
            "(completed with no text output)".to_string()
        } else {
            stdout
        };

        ctx.add_artifact(
            Artifact {
                artifact_id: uuid::Uuid::now_v7().to_string(),
                name: Some("response".to_string()),
                description: Some("Crok agent response".to_string()),
                parts: vec![Part::text(reply.clone())],
                metadata: BTreeMap::new(),
                extensions: Vec::new(),
            },
            None,
            Some(true),
        );
        ctx.update_status(TaskState::Completed, Some(Message::agent_text(reply)), true);
        Ok(())
    }
}

/// Start a standalone Google A2A v0.3.0 HTTP server exposing this Crok instance.
pub async fn start_a2a_server(options: A2aServeOptions) -> Result<A2aServerHandle, A2aError> {
    let mut cfg = A2aServerConfig::default();
    cfg.bind_addr = options.bind_addr;
    cfg.public_url = options.public_url;
    if let Some(name) = options.agent_name {
        cfg.agent_name = name;
    }
    if let Some(desc) = options.agent_description {
        cfg.agent_description = desc;
    }
    cfg.auth_token = options.auth_token;

    let crok_binary = std::env::current_exe()
        .map_err(|e| A2aError::Server(format!("cannot locate current executable: {e}")))?;
    let executor = Arc::new(SubprocessCrokA2aExecutor {
        crok_binary,
        cwd: options.cwd,
        model: options.model,
    });
    A2aServerHandle::start(cfg, executor).await
}

#[cfg(test)]
#[path = "a2a_server_tests.rs"]
mod tests;
