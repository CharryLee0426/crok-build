//! Output limits a provider turned out to enforce, learned from its refusals.
//!
//! A model list says how much output a model takes, and the list can be wrong: OpenRouter listed
//! MiniMax M4 at 524,288 tokens while MiniMax refused every request that asked for more than
//! 262,144. When a request is refused for asking too much, the limit the refusal names is kept
//! here by model, and later requests ask for no more. Limits live in memory, and in a file once
//! [`open`] names one, so the next run does not pay for the refused request again.

use std::collections::{BTreeMap, HashMap};
use std::io::{BufReader, Write};
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex, PoisonError};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use anyhow::{Context, Result, ensure};
use serde::{Deserialize, Serialize};

/// How long a learned limit is believed. Providers raise their limits, and a limit misread from a
/// refusal must not hold for good: after this the model is asked for what its list says again.
pub const LEARNED_LIMIT_TTL: Duration = Duration::from_secs(30 * 24 * 60 * 60);

const FILE_VERSION: u32 = 1;
const MAX_FILE_BYTES: u64 = 1024 * 1024;

#[derive(Clone, Copy, Debug, Deserialize, Serialize, PartialEq)]
struct Learned {
    max_output_tokens: u64,
    /// Seconds since the Unix epoch.
    learned_at: u64,
}

impl Learned {
    fn believed_at(&self, now: u64) -> bool {
        // A clock set back must not keep a limit for good.
        self.max_output_tokens > 0
            && now
                .checked_sub(self.learned_at)
                .is_some_and(|age| age < LEARNED_LIMIT_TTL.as_secs())
    }
}

#[derive(Default, Deserialize, Serialize)]
struct LimitsFile {
    version: u32,
    #[serde(default)]
    limits: BTreeMap<String, Learned>,
}

/// Learned limits by model, in memory and, with a path, in a file other crok processes share.
#[derive(Debug, Default)]
pub struct OutputLimits {
    path: Option<PathBuf>,
    limits: HashMap<String, Learned>,
}

impl OutputLimits {
    /// Limits that last as long as this value.
    pub fn in_memory() -> Self {
        Self::default()
    }

    /// Keep these limits in the file at `path` from here on, taking in what it already holds.
    fn keep_in(&mut self, path: &Path, now: u64) {
        self.path = Some(path.to_path_buf());
        self.merge(read_file(path).unwrap_or_default(), now);
    }

    /// Take in `other`: for a model both know, the lower of the limits still believed.
    fn merge(&mut self, other: BTreeMap<String, Learned>, now: u64) {
        for (model, theirs) in other {
            if !theirs.believed_at(now) {
                continue;
            }
            match self.limits.get(&model) {
                Some(ours)
                    if ours.believed_at(now)
                        && ours.max_output_tokens <= theirs.max_output_tokens => {}
                _ => {
                    self.limits.insert(model, theirs);
                }
            }
        }
    }

    /// The most output `model` is known to take at `now`, when a refusal has said.
    pub fn get_at(&self, model: &str, now: u64) -> Option<u64> {
        self.limits
            .get(model)
            .filter(|learned| learned.believed_at(now))
            .map(|learned| learned.max_output_tokens)
    }

    /// Record that `model` takes no more than `limit` tokens of output. Returns whether that is
    /// news: a limit of zero, or one no lower than the limit already known, changes nothing.
    pub fn learn_at(&mut self, model: &str, limit: u64, now: u64) -> bool {
        if limit == 0 || self.get_at(model, now).is_some_and(|known| known <= limit) {
            return false;
        }
        self.limits.insert(
            model.to_owned(),
            Learned {
                max_output_tokens: limit,
                learned_at: now,
            },
        );
        if let Some(path) = self.path.clone() {
            // Another process may have learned limits since this one read the file.
            self.merge(read_file(&path).unwrap_or_default(), now);
            if let Err(error) = self.write(&path, now) {
                tracing::warn!(%error, "could not save learned output limits");
            }
        }
        true
    }

    fn write(&self, path: &Path, now: u64) -> Result<()> {
        let file = LimitsFile {
            version: FILE_VERSION,
            limits: self
                .limits
                .iter()
                .filter(|(_, learned)| learned.believed_at(now))
                .map(|(model, learned)| (model.clone(), *learned))
                .collect(),
        };
        let parent = path
            .parent()
            .filter(|p| !p.as_os_str().is_empty())
            .unwrap_or(Path::new("."));
        std::fs::create_dir_all(parent).context("create learned output limits directory")?;
        let mut temporary = tempfile::NamedTempFile::new_in(parent)?;
        serde_json::to_writer_pretty(temporary.as_file_mut(), &file)?;
        temporary.as_file_mut().flush()?;
        temporary
            .persist(path)
            .context("replace learned output limits")?;
        Ok(())
    }
}

fn read_file(path: &Path) -> Result<BTreeMap<String, Learned>> {
    let file = std::fs::File::open(path).context("open learned output limits")?;
    ensure!(
        file.metadata()?.len() <= MAX_FILE_BYTES,
        "learned output limits exceed size limit"
    );
    let file: LimitsFile =
        serde_json::from_reader(BufReader::new(file)).context("invalid learned output limits")?;
    ensure!(
        file.version == FILE_VERSION,
        "unsupported learned output limits version"
    );
    Ok(file.limits)
}

fn unix_now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs()
}

/// The limits every request of this process consults. In memory until [`open`] names a file.
static SHARED: LazyLock<Mutex<OutputLimits>> =
    LazyLock::new(|| Mutex::new(OutputLimits::in_memory()));

fn shared() -> std::sync::MutexGuard<'static, OutputLimits> {
    SHARED.lock().unwrap_or_else(PoisonError::into_inner)
}

/// Keep this process's learned limits in the file at `path`, and take in the ones it holds.
/// The first call decides the file; later calls change nothing.
pub fn open(path: &Path) {
    let mut limits = shared();
    if limits.path.is_none() {
        limits.keep_in(path, unix_now());
    }
}

/// The most output `model` is known to take, when a refusal has said.
pub fn learned(model: &str) -> Option<u64> {
    shared().get_at(model, unix_now())
}

/// Record that `model` takes no more than `limit` tokens of output; see [`OutputLimits::learn_at`].
pub fn learn(model: &str, limit: u64) -> bool {
    shared().learn_at(model, limit, unix_now())
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: u64 = 1_800_000_000;
    const M4: &str = "openrouter/minimax/minimax-m4";

    #[test]
    fn a_limit_only_ever_goes_down_while_it_is_believed() {
        let mut limits = OutputLimits::in_memory();
        assert_eq!(limits.get_at(M4, NOW), None);
        assert!(limits.learn_at(M4, 262_144, NOW));
        assert_eq!(limits.get_at(M4, NOW), Some(262_144));

        assert!(
            !limits.learn_at(M4, 262_144, NOW),
            "the same limit is not news"
        );
        assert!(
            !limits.learn_at(M4, 400_000, NOW),
            "a higher limit is not news"
        );
        assert!(!limits.learn_at(M4, 0, NOW), "zero is not a limit");
        assert_eq!(limits.get_at(M4, NOW), Some(262_144));

        assert!(limits.learn_at(M4, 131_072, NOW + 1));
        assert_eq!(limits.get_at(M4, NOW + 1), Some(131_072));
        assert_eq!(limits.get_at("openrouter/other/model", NOW), None);
    }

    #[test]
    fn a_limit_is_forgotten_after_its_time_and_can_then_be_learned_higher() {
        let mut limits = OutputLimits::in_memory();
        assert!(limits.learn_at(M4, 262_144, NOW));
        let last = NOW + LEARNED_LIMIT_TTL.as_secs() - 1;
        assert_eq!(limits.get_at(M4, last), Some(262_144));
        assert_eq!(limits.get_at(M4, last + 1), None);
        assert_eq!(limits.get_at(M4, NOW - 1), None, "a clock set back");

        assert!(limits.learn_at(M4, 500_000, last + 1));
        assert_eq!(limits.get_at(M4, last + 1), Some(500_000));
    }

    #[test]
    fn limits_are_saved_and_read_back_by_the_next_run() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("nested").join("limits.json");
        let mut first = OutputLimits::default();
        first.keep_in(&path, NOW);
        assert!(first.learn_at(M4, 262_144, NOW));

        let mut next = OutputLimits::default();
        next.keep_in(&path, NOW + 60);
        assert_eq!(next.get_at(M4, NOW + 60), Some(262_144));

        let mut much_later = OutputLimits::default();
        let later = NOW + LEARNED_LIMIT_TTL.as_secs();
        much_later.keep_in(&path, later);
        assert_eq!(much_later.get_at(M4, later), None);
    }

    #[test]
    fn two_processes_keep_each_others_limits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("limits.json");
        let mut desktop = OutputLimits::default();
        desktop.keep_in(&path, NOW);
        let mut terminal = OutputLimits::default();
        terminal.keep_in(&path, NOW);

        assert!(desktop.learn_at(M4, 262_144, NOW));
        assert!(terminal.learn_at("openrouter/other/model", 8_192, NOW));
        // The terminal read the file before writing it, so the desktop's limit is still there.
        assert_eq!(terminal.get_at(M4, NOW), Some(262_144));

        let mut next = OutputLimits::default();
        next.keep_in(&path, NOW);
        assert_eq!(next.get_at(M4, NOW), Some(262_144));
        assert_eq!(next.get_at("openrouter/other/model", NOW), Some(8_192));

        // The lower of two limits for one model wins, whichever was written last.
        assert!(desktop.learn_at("openrouter/other/model", 4_096, NOW));
        assert!(!terminal.learn_at("openrouter/other/model", 8_192, NOW));
        let mut last = OutputLimits::default();
        last.keep_in(&path, NOW);
        assert_eq!(last.get_at("openrouter/other/model", NOW), Some(4_096));
    }

    #[test]
    fn a_file_that_cannot_be_read_is_no_limits_and_is_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("limits.json");
        for junk in ["not json", r#"{"version": 99, "limits": {}}"#] {
            std::fs::write(&path, junk).unwrap();
            let mut limits = OutputLimits::default();
            limits.keep_in(&path, NOW);
            assert_eq!(limits.get_at(M4, NOW), None);
            assert!(limits.learn_at(M4, 262_144, NOW));
            let mut reread = OutputLimits::default();
            reread.keep_in(&path, NOW);
            assert_eq!(reread.get_at(M4, NOW), Some(262_144));
        }
    }

    #[test]
    fn a_folder_that_cannot_be_written_still_learns_for_this_run() {
        let dir = tempfile::tempdir().unwrap();
        let blocker = dir.path().join("a-file");
        std::fs::write(&blocker, "x").unwrap();
        let mut limits = OutputLimits::default();
        limits.keep_in(&blocker.join("limits.json"), NOW);
        assert!(limits.learn_at(M4, 262_144, NOW));
        assert_eq!(limits.get_at(M4, NOW), Some(262_144));
    }

    /// The file holds one entry per model with the limit and when it was learned, and limits
    /// no longer believed are left out of it.
    #[test]
    fn the_file_keeps_only_believed_limits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("limits.json");
        let mut limits = OutputLimits::default();
        limits.keep_in(&path, NOW);
        assert!(limits.learn_at("old/model", 1_000, NOW));
        let later = NOW + LEARNED_LIMIT_TTL.as_secs();
        assert!(limits.learn_at(M4, 262_144, later));
        let saved: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap();
        assert_eq!(
            saved,
            serde_json::json!({"version": 1, "limits": {
                M4: {"max_output_tokens": 262_144, "learned_at": later}
            }})
        );
    }

    /// Opening a file takes in its lower limits and ignores ones that are zero, expired,
    /// from the future or higher than what is already known.
    #[test]
    fn opening_takes_in_only_lower_believed_limits() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("limits.json");
        let entry =
            |limit: u64, at: u64| serde_json::json!({"max_output_tokens": limit, "learned_at": at});
        std::fs::write(
            &path,
            serde_json::json!({"version": 1, "limits": {
                "lower": entry(100, NOW),
                "higher": entry(9_000, NOW),
                "zero": entry(0, NOW),
                "expired": entry(5, NOW - LEARNED_LIMIT_TTL.as_secs()),
                "future": entry(5, NOW + 10),
            }})
            .to_string(),
        )
        .unwrap();
        let mut limits = OutputLimits::in_memory();
        for model in ["lower", "higher", "zero", "expired", "future"] {
            assert!(limits.learn_at(model, 1_000, NOW));
        }
        limits.keep_in(&path, NOW);
        assert_eq!(limits.get_at("lower", NOW), Some(100));
        assert_eq!(limits.get_at("higher", NOW), Some(1_000));
        assert_eq!(limits.get_at("zero", NOW), Some(1_000));
        assert_eq!(limits.get_at("expired", NOW), Some(1_000));
        assert_eq!(limits.get_at("future", NOW), Some(1_000));
    }

    /// A file over the size limit is read as no limits, and is replaced by the next limit
    /// learned.
    #[test]
    fn an_oversized_file_is_ignored_and_replaced() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("limits.json");
        let padding = " ".repeat(usize::try_from(MAX_FILE_BYTES).unwrap());
        std::fs::write(
            &path,
            format!(r#"{{"version": 1, "limits": {{"{M4}": {{"max_output_tokens": 5, "learned_at": {NOW}}}}}}}{padding}"#),
        )
        .unwrap();
        let mut limits = OutputLimits::default();
        limits.keep_in(&path, NOW);
        assert_eq!(limits.get_at(M4, NOW), None);
        assert!(limits.learn_at(M4, 262_144, NOW));
        assert!(std::fs::metadata(&path).unwrap().len() < MAX_FILE_BYTES);
        let mut reread = OutputLimits::default();
        reread.keep_in(&path, NOW);
        assert_eq!(reread.get_at(M4, NOW), Some(262_144));
    }

    /// Limits kept only in memory write no file.
    #[test]
    fn in_memory_limits_write_nothing() {
        let dir = tempfile::tempdir().unwrap();
        let mut limits = OutputLimits::in_memory();
        assert!(limits.learn_at(M4, 10, NOW));
        assert_eq!(std::fs::read_dir(dir.path()).unwrap().count(), 0);
        assert!(limits.path.is_none());
    }
}
