//! What the command says: lines for a terminal, or one JSON object per line for Crok Desktop.

use std::io::{IsTerminal, Write};
use std::time::Instant;

pub struct Reporter {
    json: bool,
    /// Where lines and events go: stdout, or what a test reads back.
    out: Box<dyn Write + Send>,
    progress_tty: bool,
    progress_shown: bool,
    last_progress: Option<(Instant, u64)>,
}

impl Reporter {
    pub fn new(json: bool, out: Box<dyn Write + Send>) -> Self {
        Self {
            json,
            out,
            progress_tty: !json && std::io::stderr().is_terminal(),
            progress_shown: false,
            last_progress: None,
        }
    }

    /// A machine-readable event; silent in text mode.
    pub fn event(&mut self, value: serde_json::Value) {
        if !self.json {
            return;
        }
        // One write per line, so the line is whole even where others write to stdout too.
        let Ok(mut line) = serde_json::to_vec(&value) else {
            return;
        };
        line.push(b'\n');
        let _ = self.out.write_all(&line);
        let _ = self.out.flush();
    }

    /// A line for the person at the terminal; silent in JSON mode.
    pub fn text(&mut self, line: impl AsRef<str>) {
        if self.json {
            return;
        }
        self.end_progress();
        let _ = writeln!(self.out, "{}", line.as_ref());
        let _ = self.out.flush();
    }

    /// A phase change, in both modes.
    pub fn status(&mut self, phase: &str, line: impl AsRef<str>) {
        if self.json {
            self.event(
                serde_json::json!({ "event": "status", "phase": phase, "message": line.as_ref() }),
            );
        } else {
            self.text(line);
        }
    }

    /// Download progress, throttled so the stream stays small.
    pub fn progress(&mut self, received: u64, total: Option<u64>) {
        let now = Instant::now();
        let due = match self.last_progress {
            None => true,
            Some((at, last)) => {
                received == total.unwrap_or(u64::MAX)
                    || now.duration_since(at).as_millis() >= 250
                    || received.saturating_sub(last) >= 4 << 20
            }
        };
        if !due {
            return;
        }
        self.last_progress = Some((now, received));
        if self.json {
            self.event(
                serde_json::json!({ "event": "progress", "bytes": received, "total": total }),
            );
        } else if self.progress_tty {
            let line = match total {
                Some(total) if total > 0 => format!(
                    "\r  {:>3}%  {} of {}",
                    received * 100 / total,
                    megabytes(received),
                    megabytes(total)
                ),
                _ => format!("\r  {}", megabytes(received)),
            };
            let mut stderr = std::io::stderr().lock();
            let _ = write!(stderr, "{line}\x1b[K");
            let _ = stderr.flush();
            self.progress_shown = true;
        }
    }

    pub fn end_progress(&mut self) {
        if self.progress_shown {
            let mut stderr = std::io::stderr().lock();
            let _ = stderr.write_all(b"\n");
            let _ = stderr.flush();
            self.progress_shown = false;
        }
        self.last_progress = None;
    }
}

fn megabytes(bytes: u64) -> String {
    format!("{:.1} MB", bytes as f64 / (1024.0 * 1024.0))
}

/// A writer the tests read back.
#[cfg(test)]
#[derive(Clone, Default)]
pub(crate) struct Capture(std::sync::Arc<std::sync::Mutex<Vec<u8>>>);

#[cfg(test)]
impl Capture {
    pub fn text(&self) -> String {
        String::from_utf8(self.0.lock().unwrap().clone()).unwrap()
    }

    /// Every line, parsed as JSON.
    pub fn events(&self) -> Vec<serde_json::Value> {
        self.text()
            .lines()
            .map(|line| serde_json::from_str(line).unwrap())
            .collect()
    }

    pub fn reporter(&self, json: bool) -> Reporter {
        Reporter::new(json, Box::new(self.clone()))
    }
}

#[cfg(test)]
impl Write for Capture {
    fn write(&mut self, bytes: &[u8]) -> std::io::Result<usize> {
        self.0.lock().unwrap().extend_from_slice(bytes);
        Ok(bytes.len())
    }

    fn flush(&mut self) -> std::io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    #[test]
    fn a_terminal_gets_lines_and_no_events() {
        let out = Capture::default();
        let mut reporter = out.reporter(false);
        reporter.text("one");
        reporter.event(json!({ "event": "check" }));
        reporter.status("download", "two");
        assert_eq!(out.text(), "one\ntwo\n");
    }

    /// Crok Desktop reads one JSON object per line, and nothing else, from stdout.
    #[test]
    fn json_mode_writes_only_events() {
        let out = Capture::default();
        let mut reporter = out.reporter(true);
        reporter.text("not for the app");
        reporter.event(json!({ "event": "check", "latest": "9.9.9" }));
        reporter.status("verify", "Verifying…");
        assert_eq!(
            out.events(),
            [
                json!({ "event": "check", "latest": "9.9.9" }),
                json!({ "event": "status", "phase": "verify", "message": "Verifying…" }),
            ]
        );
    }

    fn progress_events(out: &Capture) -> Vec<(u64, Option<u64>)> {
        out.events()
            .iter()
            .filter(|event| event["event"] == "progress")
            .map(|event| (event["bytes"].as_u64().unwrap(), event["total"].as_u64()))
            .collect()
    }

    /// Progress is throttled to a few events a second, except that the first, the last and every 4 MB are
    /// always reported.
    #[test]
    fn progress_is_throttled_but_keeps_the_first_the_last_and_big_steps() {
        let out = Capture::default();
        let mut reporter = out.reporter(true);
        let total = Some(10 << 20);
        reporter.progress(0, total);
        reporter.progress(1, total);
        reporter.progress(2, total);
        reporter.progress(5 << 20, total);
        reporter.progress(5 << 20 | 1, total);
        reporter.progress(10 << 20, total);
        assert_eq!(
            progress_events(&out),
            [(0, total), (5 << 20, total), (10 << 20, total)]
        );
        // After the download ends, the next one starts reporting at once.
        reporter.end_progress();
        reporter.progress(7, None);
        assert_eq!(progress_events(&out).last(), Some(&(7, None)));
    }

    #[test]
    fn progress_is_reported_again_after_a_quarter_second() {
        let out = Capture::default();
        let mut reporter = out.reporter(true);
        reporter.progress(0, None);
        std::thread::sleep(std::time::Duration::from_millis(260));
        reporter.progress(1, None);
        assert_eq!(progress_events(&out), [(0, None), (1, None)]);
    }

    /// A terminal that is not a TTY (a pipe, a log) gets no progress lines at all.
    #[test]
    fn text_mode_progress_never_reaches_stdout() {
        let out = Capture::default();
        let mut reporter = out.reporter(false);
        reporter.progress_tty = false;
        reporter.progress(0, Some(100));
        reporter.progress(100, Some(100));
        reporter.end_progress();
        assert_eq!(out.text(), "");
    }

    #[test]
    fn megabytes_have_one_decimal() {
        assert_eq!(megabytes(0), "0.0 MB");
        assert_eq!(megabytes(1024 * 1024 * 3 / 2), "1.5 MB");
        assert_eq!(megabytes(250 << 20), "250.0 MB");
    }
}
