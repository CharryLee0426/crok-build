//! Photos and files sent with prompts: downloading what another device
//! uploaded for a prompt, uploading the images of a prompt typed here, and the folder their files are saved in.

use std::path::PathBuf;
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};

use anyhow::{Context, anyhow, bail};
use futures::StreamExt;
use serde_json::{Value, json};
use tokio::sync::{mpsc, oneshot};

use crate::api::ApiError;
use crate::link::{CallKind, ToRelay};

/// What the relay takes per file.
pub const MAX_FILE_BYTES: usize = 20 * 1024 * 1024;
/// How long an upload waits to be told where to go, and how often it asks while the link is not connected.
const UPLOAD_URL_WAIT: Duration = Duration::from_secs(30);
const UPLOAD_URL_RETRY: Duration = Duration::from_secs(1);
/// Saved files are kept this long (a session may read them again on a later turn).
const KEEP: Duration = Duration::from_secs(30 * 24 * 60 * 60);

fn http() -> anyhow::Result<&'static reqwest::Client> {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    if let Some(client) = CLIENT.get() {
        return Ok(client);
    }
    let client = xai_grok_extra_ca::build_reqwest_client(|builder| {
        builder
            .timeout(Duration::from_secs(120))
            .connect_timeout(Duration::from_secs(10))
    })?;
    Ok(CLIENT.get_or_init(|| client))
}

/// Downloads an attachment from the relay's storage URL, refusing anything over `max` bytes.
pub async fn download(url: &str, max: usize) -> anyhow::Result<Vec<u8>> {
    let response = http()?.get(url).send().await?.error_for_status()?;
    if response
        .content_length()
        .is_some_and(|length| length > max as u64)
    {
        bail!("it is larger than {} MB", max / (1024 * 1024));
    }
    let mut bytes = Vec::new();
    let mut body = response.bytes_stream();
    while let Some(chunk) = body.next().await {
        let chunk = chunk?;
        if bytes.len() + chunk.len() > max {
            bail!("it is larger than {} MB", max / (1024 * 1024));
        }
        bytes.extend_from_slice(&chunk);
    }
    Ok(bytes)
}

/// Asks the relay where to upload a file (`files:uploadUrl`), for at most `wait`. The link leaves no mutation waiting
/// for the connection, and this one only names a place: while it does not get through it is asked again every
/// `retry`, so that an upload still outlasts a short loss of the connection.
async fn upload_url(
    link: &mpsc::UnboundedSender<ToRelay>,
    retry: Duration,
    wait: Duration,
) -> anyhow::Result<String> {
    let asking = async {
        loop {
            let (reply, answer) = oneshot::channel();
            link.send(ToRelay::Call {
                kind: CallKind::Mutation,
                path: "files:uploadUrl".into(),
                args: json!({}),
                reply,
            })
            .map_err(|_| anyhow!("the relay connection closed"))?;
            match answer.await.context("the relay connection closed")? {
                Err(ApiError::Transport(_)) => tokio::time::sleep(retry).await,
                answer => return answer.map_err(|error| anyhow!("{error}")),
            }
        }
    };
    let target = tokio::time::timeout(wait, asking)
        .await
        .context("the relay did not answer")??;
    target
        .get("url")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .context("the relay gave no upload URL")
}

/// Uploads bytes to the relay's file storage (`files:uploadUrl`, then a `POST`) and returns the storage id, which a
/// transcript item names to claim it for its session.
pub async fn upload(
    link: &mpsc::UnboundedSender<ToRelay>,
    bytes: Vec<u8>,
    content_type: &str,
) -> anyhow::Result<String> {
    let target = upload_url(link, UPLOAD_URL_RETRY, UPLOAD_URL_WAIT).await?;
    let answer: Value = http()?
        .post(target)
        .header(reqwest::header::CONTENT_TYPE, content_type)
        .body(bytes)
        .send()
        .await?
        .error_for_status()?
        .json()
        .await?;
    answer
        .get("storageId")
        .and_then(Value::as_str)
        .map(str::to_owned)
        .context("the upload answered no storage id")
}

/// Where a prompt's files from other devices are saved: `$CROK_HOME/remote/attachments/<session>/<command>/`.
pub fn attachments_dir(session_id: &str, command_id: &str) -> PathBuf {
    crate::credentials::dir()
        .join("attachments")
        .join(safe_name(session_id))
        .join(safe_name(command_id))
}

/// A file name that is safe on disk and in an `@path` mention: no folders, no control characters, no whitespace.
pub fn safe_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_whitespace() {
                '_'
            } else if c.is_control() || matches!(c, ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '-'
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim_matches('.').to_string();
    if clean.is_empty() {
        return "file".into();
    }
    let mut cut = clean;
    while cut.len() > 120 {
        // Keep the extension: drop characters before it.
        let at = cut
            .rfind('.')
            .filter(|&i| cut.len() - i <= 16)
            .unwrap_or(cut.len());
        let Some((index, _)) = cut
            .get(..at)
            .and_then(|head| head.char_indices().next_back())
        else {
            break;
        };
        cut.remove(index);
    }
    cut
}

/// Deletes saved attachment folders not touched for 30 days (at most once per process start).
pub fn prune_saved() {
    let root = crate::credentials::dir().join("attachments");
    let Ok(sessions) = std::fs::read_dir(&root) else {
        return;
    };
    let now = SystemTime::now();
    for session in sessions.flatten() {
        let Ok(commands) = std::fs::read_dir(session.path()) else {
            continue;
        };
        let mut left = 0;
        for command in commands.flatten() {
            let old = command
                .metadata()
                .and_then(|m| m.modified())
                .ok()
                .and_then(|time| now.duration_since(time).ok())
                .is_some_and(|age| age > KEEP);
            if old {
                let _ = std::fs::remove_dir_all(command.path());
            } else {
                left += 1;
            }
        }
        if left == 0 {
            let _ = std::fs::remove_dir(session.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A link that answers `files:uploadUrl` with each of `answers` in turn, and counts how often it was asked.
    fn link_answering(
        answers: Vec<Result<Value, ApiError>>,
    ) -> (
        mpsc::UnboundedSender<ToRelay>,
        tokio::task::JoinHandle<usize>,
    ) {
        let (link, mut sent) = mpsc::unbounded_channel();
        let relay = tokio::spawn(async move {
            let mut asked = 0;
            for answer in answers {
                let Some(ToRelay::Call { path, reply, .. }) = sent.recv().await else {
                    break;
                };
                assert_eq!(path, "files:uploadUrl");
                asked += 1;
                let _ = reply.send(answer);
            }
            asked
        });
        (link, relay)
    }

    #[tokio::test]
    async fn an_upload_asks_again_where_to_go_while_the_link_is_not_connected() {
        let offline = || Err(ApiError::Transport("not connected to the relay".into()));
        let (link, relay) = link_answering(vec![
            offline(),
            offline(),
            Ok(json!({ "url": "https://relay.example/upload" })),
        ]);
        let url = upload_url(&link, Duration::from_millis(1), Duration::from_secs(5))
            .await
            .expect("a URL");
        assert_eq!(url, "https://relay.example/upload");
        assert_eq!(relay.await.expect("the relay"), 3);
    }

    #[tokio::test]
    async fn an_upload_the_relay_refuses_is_not_asked_for_again() {
        let (link, relay) = link_answering(vec![
            Err(ApiError::Function {
                code: Some("FORBIDDEN".into()),
                message: "no".into(),
            }),
            Ok(json!({ "url": "https://relay.example/upload" })),
        ]);
        assert!(
            upload_url(&link, Duration::from_millis(1), Duration::from_secs(5))
                .await
                .is_err()
        );
        drop(link);
        assert_eq!(relay.await.expect("the relay"), 1);
    }

    #[tokio::test]
    async fn an_upload_gives_up_when_the_link_stays_away() {
        let (link, mut sent) = mpsc::unbounded_channel();
        tokio::spawn(async move {
            while let Some(ToRelay::Call { reply, .. }) = sent.recv().await {
                let _ = reply.send(Err(ApiError::Transport("not connected".into())));
            }
        });
        let error = upload_url(&link, Duration::from_millis(1), Duration::from_millis(30))
            .await
            .expect_err("no URL");
        assert_eq!(error.to_string(), "the relay did not answer");
    }

    #[test]
    fn safe_names_have_no_folders_or_spaces_and_keep_the_extension() {
        assert_eq!(safe_name("../../etc/passwd"), "passwd");
        assert_eq!(safe_name("My Report (final).pdf"), "My_Report_(final).pdf");
        assert_eq!(safe_name("C:\\Users\\x\\a b.txt"), "a_b.txt");
        assert_eq!(safe_name(".."), "file");
        assert_eq!(safe_name("what?.md"), "what-.md");
        let long = format!("{}.tar.gz", "a".repeat(200));
        let cut = safe_name(&long);
        assert_eq!(cut.len(), 120);
        assert!(cut.ends_with(".gz"));
        assert_eq!(safe_name("名前 です.png"), "名前_です.png");
    }

    #[test]
    fn safe_names_replace_control_characters_and_trim_dots() {
        assert_eq!(safe_name("a\tb\nc.txt"), "a_b_c.txt");
        assert_eq!(safe_name("bell\u{7}.txt"), "bell-.txt");
        assert_eq!(safe_name(".hidden"), "hidden");
        assert_eq!(safe_name("name."), "name");
        assert_eq!(safe_name(""), "file");
        assert_eq!(safe_name("dir/"), "file");
        assert_eq!(safe_name("<a|b>*.md"), "-a-b--.md");
    }

    /// Long names are cut to 120 bytes at a character boundary; an extension of up to 16 bytes is kept.
    #[test]
    fn long_names_are_cut_keeping_short_extensions_and_whole_characters() {
        let plain = safe_name(&"b".repeat(300));
        assert_eq!(plain, "b".repeat(120));
        let long_extension = format!("{}.{}", "c".repeat(100), "e".repeat(40));
        let cut = safe_name(&long_extension);
        assert_eq!(cut.len(), 120);
        assert!(cut.starts_with(&"c".repeat(100)), "{cut}");
        let wide = safe_name(&format!("{}.png", "名".repeat(100)));
        assert!(wide.len() <= 120, "{}", wide.len());
        assert!(wide.ends_with(".png"));
        assert!(wide.chars().all(|c| c == '名' || ".png".contains(c)));
    }

    #[tokio::test]
    async fn an_answer_without_a_url_is_an_error() {
        let (link, relay) = link_answering(vec![Ok(json!({ "uploadUrl": "wrong key" }))]);
        let error = upload_url(&link, Duration::from_millis(1), Duration::from_secs(5))
            .await
            .expect_err("no URL");
        assert_eq!(error.to_string(), "the relay gave no upload URL");
        assert_eq!(relay.await.expect("the relay"), 1);
    }

    /// A link that has stopped (its receiver is gone, or it drops the question) fails the upload at once.
    #[tokio::test]
    async fn a_stopped_link_fails_the_upload_at_once() {
        let (link, sent) = mpsc::unbounded_channel::<ToRelay>();
        drop(sent);
        let error = upload_url(&link, Duration::from_millis(1), Duration::from_secs(5))
            .await
            .expect_err("closed");
        assert_eq!(error.to_string(), "the relay connection closed");

        let (link, mut sent) = mpsc::unbounded_channel::<ToRelay>();
        tokio::spawn(async move {
            // Takes the question and drops its reply.
            let _ = sent.recv().await;
        });
        let error = upload_url(&link, Duration::from_millis(1), Duration::from_secs(5))
            .await
            .expect_err("dropped");
        assert_eq!(error.to_string(), "the relay connection closed");
    }
}
