//! Remote control: this computer's link to the crok relay (a Convex deployment, see `).
//!
//! - [`login`] signs the computer in with the device flow and [`credentials`] keeps the result in
//!   `$CROK_HOME/remote/credentials.json` (0600; `credentials-dev.json` in test builds, see `relay/environments`).
//! - [`link`] is the network side of a running crok process: it holds the WebSocket to the relay on its own thread,
//!   mirrors sessions there and hands commands from phones back to the agent.
//! - [`cli`] is `crok remote login | logout | status`.
//!
//! Remote sign-in is unrelated to model-provider sign-in (`crok login <provider>`): it only links this computer to the
//! person's relay account.

pub mod api;
pub mod cli;
pub mod credentials;
pub mod files;
pub mod link;
pub mod login;
pub mod qr;
pub mod settings;
pub mod types;

pub use credentials::Credentials;
pub use types::{
    Attachment, AttachmentKind, EventInput, EventKind, HostApp, InboxCommand, SessionFields,
    SessionStatus,
};

#[cfg(test)]
mod tests {
    /// The names re-exported at the crate root are the wire types themselves, and a front end's name is the same
    /// on the wire (`bridge:connect`'s `app`) as in `as_str`.
    #[test]
    fn root_names_are_the_wire_types() {
        for app in [
            super::HostApp::Tui,
            super::HostApp::Desktop,
            super::HostApp::Cli,
        ] {
            assert_eq!(serde_json::to_value(app).unwrap(), app.as_str());
            let parsed: crate::types::HostApp =
                serde_json::from_value(app.as_str().into()).unwrap();
            assert_eq!(parsed, app);
        }
        let status: super::SessionStatus = serde_json::from_value("waiting".into()).unwrap();
        assert_eq!(status, crate::types::SessionStatus::Waiting);
        let kind: super::EventKind = serde_json::from_value("a2ui".into()).unwrap();
        assert_eq!(kind, crate::types::EventKind::A2ui);
        let attachment: super::AttachmentKind = serde_json::from_value("image".into()).unwrap();
        assert_eq!(attachment, crate::types::AttachmentKind::Image);
        let fields = super::SessionFields::default();
        assert!(fields.is_empty());
        let credentials: Option<super::Credentials> = None;
        assert!(credentials.is_none());
    }
}
