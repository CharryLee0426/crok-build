//! Six-clock action telemetry and replay table for Computer Use.
//!
//! Inspired by Freefall's `clock.py` and `freefall replay` (MIT License,
//! Copyright (c) 2026 Freefall contributors): every action records six latency
//! clocks (`observation_ms`, `transport_ms`, `inference_ms`, `dispatch_ms`,
//! `app_response_ms`, `feedback_ms`) to local JSONL under `$CROK_HOME/computer-runs/`,
//! with typed secrets scrubbed before persistence.

use std::fs::OpenOptions;
use std::io::Write as _;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};

/// The six clocks for one computer-use action.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ActionTiming {
    pub ts_unix_ms: u64,
    pub mode: String,
    pub action: String,
    /// Execution path: `ax-press`, `ax-insert`, `ax-value`, `pid-events`, `hid-events`,
    /// `dry-run`, `guide`, `bridge`, `instant`, `denied`.
    pub via: String,
    pub ok: bool,
    /// Sanitized one-line summary (typed secrets are never recorded).
    pub summary: String,
    /// Screen capture / frame freshness latency.
    pub observation_ms: f64,
    /// Bridge / transport overhead.
    pub transport_ms: f64,
    /// Model inference latency (0 for instant / direct tool steps).
    pub inference_ms: f64,
    /// Safety gate + OS event / AX dispatch latency.
    pub dispatch_ms: f64,
    /// Time waiting for the app / screen to settle after posting.
    pub app_response_ms: f64,
    /// End-to-end feedback latency returned to the caller.
    pub feedback_ms: f64,
}

impl ActionTiming {
    pub fn now_unix_ms() -> u64 {
        SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0)
    }

    pub fn total_ms(&self) -> f64 {
        self.observation_ms
            + self.transport_ms
            + self.inference_ms
            + self.dispatch_ms
            + self.app_response_ms
            + self.feedback_ms
    }
}

/// Directory storing per-session computer-use JSONL run logs.
pub fn runs_dir() -> PathBuf {
    crate::util::grok_home::grok_home().join("computer-runs")
}

/// Append one action timing record to `$CROK_HOME/computer-runs/<run_id>.jsonl`.
pub fn append_timing(run_id: &str, timing: &ActionTiming) {
    let dir = runs_dir();
    if std::fs::create_dir_all(&dir).is_err() {
        return;
    }
    let path = dir.join(format!("{run_id}.jsonl"));
    let _ = append_timing_to(&path, timing);
}

pub fn append_timing_to(path: &Path, timing: &ActionTiming) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let line = serde_json::to_string(timing).map_err(|e| e.to_string())?;
    let mut file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
        .map_err(|e| e.to_string())?;
    writeln!(file, "{line}").map_err(|e| e.to_string())
}

/// Load the latest run log from `dir`, returning `(path, entries)`.
pub fn load_latest_run(dir: &Path) -> Option<(PathBuf, Vec<ActionTiming>)> {
    let mut files: Vec<(SystemTime, PathBuf)> = std::fs::read_dir(dir)
        .ok()?
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().and_then(|e| e.to_str()) == Some("jsonl"))
        .filter_map(|p| {
            let mtime = p.metadata().ok()?.modified().ok()?;
            Some((mtime, p))
        })
        .collect();
    files.sort_by_key(|(mtime, _)| *mtime);
    let (_, latest) = files.pop()?;
    let raw = std::fs::read_to_string(&latest).ok()?;
    let entries = raw
        .lines()
        .filter_map(|line| serde_json::from_str::<ActionTiming>(line).ok())
        .collect();
    Some((latest, entries))
}

/// Render Freefall's six-clock replay table as plain text for TUI / CLI output.
pub fn format_replay_table(entries: &[ActionTiming], source_label: Option<&str>) -> String {
    if entries.is_empty() {
        return "No computer-use actions recorded yet.".to_owned();
    }
    let mut out = String::new();
    if let Some(label) = source_label {
        out.push_str(&format!("Computer use replay ({label})\n"));
    }
    out.push_str(
        "#   Mode        Via          Action            Obs    Xport  Disp   App    Total  Status\n",
    );
    out.push_str(
        "--- ----------- ------------ ----------------- ------ ------ ------ ------ ------ ------\n",
    );
    for (idx, e) in entries.iter().enumerate() {
        let status = if e.ok { "ok" } else { "err" };
        let action: String = e.action.chars().take(17).collect();
        let via: String = e.via.chars().take(12).collect();
        let mode: String = e.mode.chars().take(11).collect();
        out.push_str(&format!(
            "{:<3} {:<11} {:<12} {:<17} {:>5.0}m {:>5.0}m {:>5.0}m {:>5.0}m {:>5.0}m {}\n",
            idx + 1,
            mode,
            via,
            action,
            e.observation_ms,
            e.transport_ms,
            e.dispatch_ms,
            e.app_response_ms,
            e.total_ms(),
            status
        ));
    }
    let ok_count = entries.iter().filter(|e| e.ok).count();
    let mut totals: Vec<f64> = entries.iter().map(ActionTiming::total_ms).collect();
    totals.sort_by(|a, b| a.total_cmp(b));
    let p50 = totals[totals.len() / 2];
    let p95 = totals[((totals.len() - 1) * 95) / 100];
    out.push_str(&format!(
        "\n{} actions ({} ok, {} err) · median {:.0} ms · p95 {:.0} ms",
        entries.len(),
        ok_count,
        entries.len() - ok_count,
        p50,
        p95
    ));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn replay_table_summarizes_six_clocks() {
        let dir = tempfile::tempdir().unwrap();
        let file = dir.path().join("run-1.jsonl");
        let a = ActionTiming {
            ts_unix_ms: 1000,
            mode: "background".into(),
            action: "press_element".into(),
            via: "ax-press".into(),
            ok: true,
            summary: "press #3".into(),
            observation_ms: 12.0,
            transport_ms: 3.0,
            inference_ms: 0.0,
            dispatch_ms: 8.0,
            app_response_ms: 18.0,
            feedback_ms: 2.0,
        };
        append_timing_to(&file, &a).unwrap();
        let (_, loaded) = load_latest_run(dir.path()).unwrap();
        assert_eq!(loaded, vec![a]);
        let table = format_replay_table(&loaded, Some("run-1"));
        assert!(table.contains("ax-press"));
        assert!(table.contains("press_element"));
        assert!(table.contains("1 actions (1 ok, 0 err)"));
    }
}
