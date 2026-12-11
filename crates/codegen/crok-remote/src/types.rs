//! The relay's wire shapes (`relay/convex/schema.ts`, `relay/convex/bridge.ts`), as the computer sends and reads them.

use serde::{Deserialize, Serialize};

/// Which crok front end runs this process.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum HostApp {
    Tui,
    Desktop,
    Cli,
}

impl HostApp {
    pub fn as_str(self) -> &'static str {
        match self {
            HostApp::Tui => "tui",
            HostApp::Desktop => "desktop",
            HostApp::Cli => "cli",
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SessionStatus {
    Idle,
    Running,
    /// The agent asked a question or a permission on the computer.
    Waiting,
    Error,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum EventKind {
    User,
    Assistant,
    Thought,
    Tool,
    System,
    Error,
    A2ui,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct PlanEntry {
    pub content: String,
    pub status: String,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionUsage {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub input_tokens: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_tokens: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cached_tokens: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reasoning_tokens: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cost_usd: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_tokens: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub context_window: Option<f64>,
    /// Output tokens per second, averaged over the session as the harness measured it.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub output_tokens_per_second: Option<f64>,
}

/// Fields of a mirrored session. Only the ones set are sent, and the relay writes only those that changed.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SessionFields {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub cwd: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_branch: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<SessionStatus>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_kind: Option<EventKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plan: Option<Vec<PlanEntry>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub usage: Option<SessionUsage>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_at: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub last_activity_at: Option<f64>,
    /// The project the session is grouped under: a crok worktree's source workspace, else the git root, else the cwd.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub project_path: Option<String>,
}

impl SessionFields {
    pub fn is_empty(&self) -> bool {
        *self == SessionFields::default()
    }

    /// The fields of `next` that differ from `self`, for sending only what changed.
    pub fn changes_to(&self, next: &SessionFields) -> SessionFields {
        fn diff<T: Clone + PartialEq>(old: &Option<T>, new: &Option<T>) -> Option<T> {
            match new {
                Some(value) if old.as_ref() != Some(value) => Some(value.clone()),
                _ => None,
            }
        }
        SessionFields {
            title: diff(&self.title, &next.title),
            cwd: diff(&self.cwd, &next.cwd),
            model: diff(&self.model, &next.model),
            effort: diff(&self.effort, &next.effort),
            git_branch: diff(&self.git_branch, &next.git_branch),
            status: diff(&self.status, &next.status),
            preview: diff(&self.preview, &next.preview),
            preview_kind: diff(&self.preview_kind, &next.preview_kind),
            plan: diff(&self.plan, &next.plan),
            usage: diff(&self.usage, &next.usage),
            created_at: diff(&self.created_at, &next.created_at),
            last_activity_at: diff(&self.last_activity_at, &next.last_activity_at),
            project_path: diff(&self.project_path, &next.project_path),
        }
    }

    /// Takes every field `other` sets.
    pub fn merge(&mut self, other: SessionFields) {
        macro_rules! take {
            ($($field:ident),*) => { $( if other.$field.is_some() { self.$field = other.$field; } )* };
        }
        take!(
            title,
            cwd,
            model,
            effort,
            git_branch,
            status,
            preview,
            preview_kind,
            plan,
            usage,
            created_at,
            last_activity_at,
            project_path
        );
    }
}

/// One session found on this computer's disk, for the relay's list of every session (`bridge:catalogBatch`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogEntry {
    pub session_id: String,
    pub title: String,
    pub cwd: String,
    pub project_path: String,
    /// Unix milliseconds.
    pub created_at: f64,
    /// Unix milliseconds.
    pub last_activity_at: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub effort: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub git_branch: Option<String>,
    /// What the last turn did, for the list until the transcript is there.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview: Option<String>,
}

/// Whether an attachment is an image models read (PNG, JPEG, GIF, WebP) or any other file.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum AttachmentKind {
    Image,
    File,
}

/// A photo or file sent with a prompt. `storage_id` names the upload in the
/// relay's file storage; a file only on this computer (attached here) has none and is shown by name. The inbox adds
/// the download `url` (and `thumb_url`), which never go back to the relay.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Attachment {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub storage_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumb_id: Option<String>,
    pub name: String,
    pub mime_type: String,
    pub size: f64,
    pub kind: AttachmentKind,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub height: Option<f64>,
    #[serde(default, skip_serializing)]
    pub url: Option<String>,
    #[serde(default, skip_serializing)]
    pub thumb_url: Option<String>,
}

/// One transcript item. The relay updates an existing item with the same `key` in place.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EventInput {
    pub key: String,
    pub kind: EventKind,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tool_kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub status: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub origin: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub from_label: Option<String>,
    /// A prompt's photos and files, in order.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub attachments: Option<Vec<Attachment>>,
    /// Unix milliseconds.
    pub at: f64,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandType {
    Prompt,
    Cancel,
    Info,
    /// Read a session no crok runs from disk, for a viewer who opened it.
    History,
    /// A choice (`text`) for the session's pending permission request (`interaction_id`).
    Answer,
    /// Open a new session in the folder `cwd` for a relay row whose id is still `pending:…`, then run `text` (if any) as
    /// its first prompt.
    Create,
    /// Set the session's model or thinking level (`config_id`, value in `text`).
    Config,
    /// Read the session's repository for a front end on another computer: `text` is the JSON request.
    Git,
    /// A user interaction on an A2UI surface (`text` is the JSON action payload).
    #[serde(rename = "a2ui_action")]
    A2uiAction,
    /// A command type from a newer relay: left alone.
    #[serde(other)]
    Unknown,
}

/// A command from a phone, the web or another computer, as `bridge:inbox` lists it.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxCommand {
    #[serde(rename = "_id")]
    pub id: String,
    pub session_doc_id: String,
    pub session_id: String,
    /// The session's folder (where its transcript is stored).
    #[serde(default)]
    pub cwd: Option<String>,
    #[serde(rename = "type")]
    pub kind: CommandType,
    #[serde(default)]
    pub text: Option<String>,
    /// For [`CommandType::Answer`]: the pending request it answers.
    #[serde(default)]
    pub interaction_id: Option<String>,
    /// For [`CommandType::Config`]: `model` or `reasoning_effort`.
    #[serde(default)]
    pub config_id: Option<String>,
    /// For [`CommandType::Create`]: the model and thinking level chosen for the new session, applied before its
    /// first prompt. `effort` is an option id, or the level itself (`high`).
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub effort: Option<String>,
    /// A prompt for a session nobody runs: whoever claims it opens the session first.
    #[serde(default)]
    pub adopt: bool,
    pub from_label: String,
    /// `web` for a browser, `phone` (or `computer`) for a linked device.
    #[serde(default)]
    pub from_kind: Option<String>,
    /// For a prompt or `create`: its photos and files, with their download URLs.
    #[serde(default)]
    pub attachments: Vec<Attachment>,
    pub created_at: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboxView {
    pub session_doc_id: String,
    pub session_id: String,
    pub until: f64,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Inbox {
    pub commands: Vec<InboxCommand>,
    pub views: Vec<InboxView>,
    /// The sessions the relay has this process running (`None` from a relay that does not say).
    #[serde(default)]
    pub hosted: Option<Vec<String>>,
    /// No crok keeps this computer's catalog current (the one that did is gone): the first to ask lists the sessions.
    #[serde(default)]
    pub catalog_wanted: bool,
    pub server_time: f64,
}

/// One choice of a permission request (`allow_once`, `allow_always`, `reject_once`, `reject_always`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingOption {
    pub option_id: String,
    pub name: String,
    pub kind: String,
}

/// One choice of a pending question; an answer names it by its label.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingQuestionOption {
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// One question of a pending `question` request: one pick, or several when `multi_select`.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingQuestion {
    pub question: String,
    pub multi_select: bool,
    pub options: Vec<PendingQuestionOption>,
}

/// A request waiting for an answer from any of the person's devices (`bridge:setPending`): a permission request, or
/// the agent's questions.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PendingInteraction {
    pub id: String,
    /// `permission` or `question`.
    pub kind: String,
    pub title: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tool_kind: Option<String>,
    pub options: Vec<PendingOption>,
    /// For `question`: what is asked.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub questions: Option<Vec<PendingQuestion>>,
    /// Unix milliseconds.
    pub at: f64,
}

/// One thinking level a model offers.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EffortOption {
    /// What `session/set_config_option` (`reasoning_effort`) takes.
    pub id: String,
    pub name: String,
    /// The level it stands for (`low`, `high`, …), as a session's effort is reported.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
}

/// A model this computer can run, with its thinking levels (`bridge:setModels`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelOption {
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    pub efforts: Vec<EffortOption>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub default_effort: Option<String>,
}

/// A slash command a session offers, without the leading `/` (`bridge:setCommands`).
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SlashCommand {
    pub name: String,
    pub description: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hint: Option<String>,
}

/// A command's outcome.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum CommandOutcome {
    Done,
    Failed,
}

pub fn now_ms() -> f64 {
    chrono::Utc::now().timestamp_millis() as f64
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn changes_hold_only_what_differs() {
        let old = SessionFields {
            title: Some("a".into()),
            status: Some(SessionStatus::Idle),
            ..Default::default()
        };
        let new = SessionFields {
            title: Some("a".into()),
            status: Some(SessionStatus::Running),
            cwd: Some("/x".into()),
            ..Default::default()
        };
        let changes = old.changes_to(&new);
        assert_eq!(changes.title, None);
        assert_eq!(changes.status, Some(SessionStatus::Running));
        assert_eq!(changes.cwd.as_deref(), Some("/x"));
    }

    #[test]
    fn fields_serialize_camel_case_without_nulls() {
        let fields = SessionFields {
            git_branch: Some("main".into()),
            preview_kind: Some(EventKind::Assistant),
            ..Default::default()
        };
        assert_eq!(
            serde_json::to_value(&fields).unwrap(),
            serde_json::json!({"gitBranch": "main", "previewKind": "assistant"})
        );
    }

    #[test]
    fn inbox_parses() {
        let inbox: Inbox = serde_json::from_value(serde_json::json!({
            "commands": [{"_id": "c1", "sessionDocId": "s1", "sessionId": "abc", "type": "prompt",
                          "text": "hi", "fromLabel": "iPhone", "createdAt": 1.0}],
            "views": [{"sessionDocId": "s1", "sessionId": "abc", "until": 5.0}],
            "serverTime": 2.0
        }))
        .unwrap();
        assert_eq!(inbox.commands[0].kind, CommandType::Prompt);
        assert_eq!(inbox.views[0].session_id, "abc");
    }
}
