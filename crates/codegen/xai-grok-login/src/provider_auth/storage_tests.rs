//! Provider credential files: size limit, symlinks, permissions, atomic replacement, removal and
//! the cross-process refresh lock. Every test works in its own temporary home.

use super::*;

fn deepseek_key(key: &str) -> ProviderCredential {
    ProviderCredential::api_key(ModelProvider::DeepSeek, key).unwrap()
}

/// A file over a mebibyte is refused before it is parsed.
#[test]
fn a_credential_file_over_a_mebibyte_is_refused() {
    let home = tempfile::tempdir().unwrap();
    write(home.path(), &deepseek_key("sk-fixture")).unwrap();
    let mut huge = br#"{"provider":"deepseek","access_token":"sk-fixture"}"#.to_vec();
    huge.extend(std::iter::repeat_n(b' ', 1024 * 1024));
    std::fs::write(path(home.path(), ModelProvider::DeepSeek), huge).unwrap();
    let error = read(home.path(), ModelProvider::DeepSeek).unwrap_err();
    assert!(error.to_string().contains("too large"), "{error:#}");
}

/// A file of exactly the limit is still read: the check is "more than", not "at least".
#[test]
fn a_credential_file_at_the_limit_is_read() {
    let home = tempfile::tempdir().unwrap();
    write(home.path(), &deepseek_key("sk-fixture")).unwrap();
    let mut body = br#"{"provider":"deepseek","access_token":"sk-fixture"}"#.to_vec();
    body.resize(1024 * 1024, b' ');
    std::fs::write(path(home.path(), ModelProvider::DeepSeek), body).unwrap();
    let credential = read(home.path(), ModelProvider::DeepSeek).unwrap().unwrap();
    assert_eq!(credential.access_token(), "sk-fixture");
}

/// A credential path that is a symlink is not followed, so a planted link cannot redirect reads.
#[cfg(unix)]
#[test]
fn a_symlinked_credential_file_is_not_followed() {
    let home = tempfile::tempdir().unwrap();
    let elsewhere = tempfile::tempdir().unwrap();
    write(elsewhere.path(), &deepseek_key("sk-elsewhere")).unwrap();
    prepare_directory(home.path()).unwrap();
    std::os::unix::fs::symlink(
        path(elsewhere.path(), ModelProvider::DeepSeek),
        path(home.path(), ModelProvider::DeepSeek),
    )
    .unwrap();
    assert!(read(home.path(), ModelProvider::DeepSeek).is_err());
}

/// Reading a file someone loosened puts it back to owner-only.
#[cfg(unix)]
#[test]
fn reading_restores_owner_only_permissions() {
    use std::os::unix::fs::PermissionsExt as _;
    let home = tempfile::tempdir().unwrap();
    write(home.path(), &deepseek_key("sk-fixture")).unwrap();
    let file = path(home.path(), ModelProvider::DeepSeek);
    std::fs::set_permissions(&file, std::fs::Permissions::from_mode(0o644)).unwrap();
    read(home.path(), ModelProvider::DeepSeek).unwrap().unwrap();
    let mode = std::fs::metadata(&file).unwrap().permissions().mode();
    assert_eq!(mode & 0o777, 0o600);
}

/// A write replaces the whole file and leaves no temporary file behind; the directory is private.
#[test]
fn writes_replace_the_file_and_leave_no_temporary_files() {
    let home = tempfile::tempdir().unwrap();
    write(home.path(), &deepseek_key("sk-first")).unwrap();
    write(home.path(), &deepseek_key("sk-second")).unwrap();
    let names: Vec<String> = std::fs::read_dir(directory(home.path()))
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(names, ["deepseek.json"]);
    assert_eq!(
        read(home.path(), ModelProvider::DeepSeek)
            .unwrap()
            .unwrap()
            .access_token(),
        "sk-second"
    );
    let saved = std::fs::read_to_string(path(home.path(), ModelProvider::DeepSeek)).unwrap();
    assert!(saved.ends_with('\n'));
    let value: serde_json::Value = serde_json::from_str(&saved).unwrap();
    assert_eq!(value["provider"], "deepseek");
    assert!(
        value.get("refresh_token").is_none() && value.get("expires_at").is_none(),
        "an API key stores no OAuth fields: {saved}"
    );
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt as _;
        let mode = std::fs::metadata(directory(home.path()))
            .unwrap()
            .permissions()
            .mode();
        assert_eq!(mode & 0o777, 0o700);
    }
}

/// Removing is idempotent, a missing file reads as no credential, and removing one provider
/// leaves the others.
#[test]
fn removal_is_idempotent_and_per_provider() {
    let home = tempfile::tempdir().unwrap();
    assert!(
        read(home.path(), ModelProvider::DeepSeek)
            .unwrap()
            .is_none()
    );
    remove(home.path(), ModelProvider::DeepSeek).unwrap();
    write(home.path(), &deepseek_key("sk-fixture")).unwrap();
    write(
        home.path(),
        &ProviderCredential::api_key(ModelProvider::Anthropic, "sk-ant-api03-fixture").unwrap(),
    )
    .unwrap();
    remove(home.path(), ModelProvider::DeepSeek).unwrap();
    remove(home.path(), ModelProvider::DeepSeek).unwrap();
    assert!(
        read(home.path(), ModelProvider::DeepSeek)
            .unwrap()
            .is_none()
    );
    assert!(
        read(home.path(), ModelProvider::Anthropic)
            .unwrap()
            .is_some()
    );
}

/// A stored key with no token, or one stored under another provider's name, is refused with a
/// hint to sign in again.
#[test]
fn a_file_without_a_token_asks_for_a_new_sign_in() {
    let home = tempfile::tempdir().unwrap();
    prepare_directory(home.path()).unwrap();
    std::fs::write(
        path(home.path(), ModelProvider::Meta),
        r#"{"provider":"meta","access_token":""}"#,
    )
    .unwrap();
    let error = read(home.path(), ModelProvider::Meta).unwrap_err();
    assert!(error.to_string().contains("crok login meta"), "{error:#}");
}

/// The refresh lock is exclusive across holders until the holder drops it, and the lock file
/// stays in place (it is never unlinked).
#[tokio::test(flavor = "multi_thread", worker_threads = 2)]
async fn the_refresh_lock_is_exclusive_until_dropped() {
    let home = tempfile::tempdir().unwrap();
    let first = lock(home.path(), ModelProvider::OpenAiCodex).await.unwrap();
    let home_path = home.path().to_owned();
    let (taken_tx, mut taken_rx) = tokio::sync::oneshot::channel();
    let waiter = tokio::spawn(async move {
        let second = lock(&home_path, ModelProvider::OpenAiCodex).await.unwrap();
        let _ = taken_tx.send(());
        second
    });
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(
        taken_rx.try_recv().is_err(),
        "the second holder waits while the first holds the lock"
    );
    // Another provider's lock is independent.
    let other = lock(home.path(), ModelProvider::OpenRouter).await.unwrap();
    drop(first);
    let second = tokio::time::timeout(std::time::Duration::from_secs(5), waiter)
        .await
        .expect("the waiter takes the lock once it is released")
        .unwrap();
    drop((second, other));
    assert!(directory(home.path()).join("openai-codex.lock").exists());
}
