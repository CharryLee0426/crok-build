//! Google Agent2Agent (A2A) protocol v0.3.0 implementation: types, HTTP/JSON-RPC/REST/SSE
//! client, and Axum-based A2A server.

pub mod client;
pub mod server;
pub mod types;

pub use client::{A2aAuth, A2aClient, A2aClientConfig};
pub use server::{
    A2aServerConfig, A2aServerHandle, A2aTaskExecutor, TaskExecutionContext, TaskStore, a2a_router,
};
pub use types::*;
