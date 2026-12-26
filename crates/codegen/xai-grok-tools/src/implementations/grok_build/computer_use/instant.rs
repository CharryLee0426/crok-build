//! Zero-LLM instant command grammar for Computer Use.
//!
//! Ported from Freefall's `instant.py` (MIT License, Copyright (c) 2026 Freefall contributors).
//! Simple direct utterances ("scroll down", "next tab", "zoom in", "press cmd+t", "click",
//! "type hello", "open Safari", "open example.com", "again", "a little more") resolve into
//! ordinary [`ComputerCommand`]s in microseconds with zero model call, then run through the
//! exact same [`SafetyGate`] and mode as model-planned commands.

use std::sync::LazyLock;

use regex::Regex;

use super::commands::{
    ComputerCommand, MAX_OPEN_CHARS, MAX_TYPE_CHARS, MouseButton, parse_key_combo,
};
use super::elements::parse_open_link;

pub const REPEAT_WINDOW_SECS: f64 = 15.0;
pub const NOTCH_PX: i64 = 120;
pub const DEFAULT_NOTCHES: i64 = 3;
pub const MAX_NOTCHES: i64 = 30;
pub const MAX_OPEN_NAME_CHARS: usize = 60;
pub const PAGE_FRACTION: f64 = 0.85;
pub const MAX_PAGES: i64 = 10;

static POLITE_PREFIX: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:please\s+|hey\s+(?:crok|freefall)[,\s]+|(?:crok|freefall)[,\s]+|can you\s+|could you\s+)+")
        .expect("polite prefix regex compiles")
});
static PLEASE_SUFFIX: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)\splease[.!]*$").expect("please suffix regex compiles"));
static TASKY_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(?:and|then|in|into|on|onto|to|with|for|from|at|about|after|before|until|so|that|which|if)\b|[,;:!?]",
    )
    .expect("tasky regex compiles")
});
static ARTICLE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:a|an|the|my|some|this|that|new)\b").expect("article regex compiles")
});
static OPEN_NAME_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^[\w .'&+~/-]+$").expect("open name regex compiles"));
static SCROLL_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^scroll\s+(up|down)(?:\s+(?:by\s+)?(\d{1,3})(?:\s+(?:times|notches|steps|lines))?|\s+(a\s+(?:little\s+)?bit|a\s+little|a\s+lot|more))?$",
    )
    .expect("scroll regex compiles")
});
static PAGE_SCROLL_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:scroll|go|move)\s+(up|down)\s+(?:by\s+)?(?:(half)\s+(?:a\s+|of\s+a\s+)?|(a|one|two|three|four|five|\d{1,2})\s+(?:full\s+|whole\s+|entire\s+)?)(?:page|screen)s?$",
    )
    .expect("page scroll regex compiles")
});
static PAGE_KEY_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^page\s+(up|down)$").expect("page key regex compiles"));
static ANOTHER_PAGE_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:another|one\s+more|next)\s+(?:full\s+)?(?:page|screen)$|^another(?:\s+one)?$",
    )
    .expect("another page regex compiles")
});
static TAB_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:(?:go|switch)\s+to\s+)?(?:the\s+)?(next|previous|prev)\s+tab$")
        .expect("tab regex compiles")
});
static ZOOM_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"(?i)^zoom\s+(in|out)$").expect("zoom regex compiles"));
static CLICK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:(double|right)[\s-]+)?click(?:\s+(?:here|there|it|that))?$")
        .expect("click regex compiles")
});
static REPEAT_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)^(?:(again|once\s+more|one\s+more\s+time|keep\s+going|keep\s+scrolling|scroll\s+more|more)|((?:a\s+)?(?:little|tiny|bit|wee)(?:\s+bit)?\s+more))$",
    )
    .expect("repeat regex compiles")
});
static BROWSER_FAMILY_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^(?:google\s+chrome|chromium|microsoft\s+edge|mozilla\s+firefox|firefox|safari|brave(?:\s+browser)?|opera)(?:\s.*)?$")
        .expect("browser family regex compiles")
});
static BARE_DOMAIN_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"(?i)^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+([a-z]{2,24})(?:/[^\s]*)?$")
        .expect("bare domain regex compiles")
});

const KNOWN_BROWSERS: &[&str] = &[
    "chrome",
    "msedge",
    "edge",
    "arc",
    "orion",
    "zen",
    "zen browser",
    "duckduckgo",
    "librewolf",
    "tor browser",
    "mullvad browser",
    "waterfox",
    "floorp",
    "vivaldi",
    "sigmaos",
    "dia",
    "comet",
    "thorium",
    "yandex",
    "whale",
    "naver whale",
    "epiphany",
    "gnome web",
    "konqueror",
];

/// Common real TLDs allowed for bare-domain auto-https ("open github.com/trending").
const COMMON_TLDS: &[&str] = &[
    "com", "org", "net", "io", "ai", "dev", "app", "co", "edu", "gov", "me", "tv", "gg", "sh",
    "xyz", "uk", "de", "fr", "jp", "cn", "ca", "au", "es", "it", "nl", "se", "ch", "run", "so",
    "to", "us", "eu", "info", "biz", "news", "tech", "cloud", "page", "site", "online", "store",
];

/// True when `app` is a known web browser (gates browser-only shortcuts like `find`, `back`, `reload`).
pub fn is_browser_app(app: Option<&str>) -> bool {
    let Some(app) = app else {
        return false;
    };
    let lower = app.trim().to_ascii_lowercase();
    let name = lower.strip_suffix(".exe").unwrap_or(&lower).trim();
    KNOWN_BROWSERS.contains(&name) || BROWSER_FAMILY_RE.is_match(name)
}

#[derive(Debug, Clone, PartialEq)]
pub enum InstantIntent {
    Open { target: String },
    Scroll { dx: i64, dy: i64, pages: f64 },
    RepeatScroll { dx: i64, dy: i64, scale: f64 },
    Press { keys: Vec<String> },
    Click { button: MouseButton, count: u32 },
    Type { text: String },
}

fn unquote_if_wrapped(s: &str) -> Option<String> {
    let s = s.trim();
    let chars: Vec<char> = s.chars().collect();
    if chars.len() >= 2 {
        let first = chars[0];
        let last = *chars.last().unwrap();
        if (first == last && matches!(first, '"' | '\''))
            || (first == '\u{201C}' && last == '\u{201D}')
        {
            return Some(chars[1..chars.len() - 1].iter().collect());
        }
    }
    None
}

fn match_instant_link(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if let Ok(Some(url)) = parse_open_link(trimmed) {
        return Some(url);
    }
    if let Some(caps) = BARE_DOMAIN_RE.captures(trimmed) {
        let tld = caps[1].to_ascii_lowercase();
        if COMMON_TLDS.contains(&tld.as_str()) {
            let candidate = format!("https://{trimmed}");
            if let Ok(Some(url)) = parse_open_link(&candidate) {
                return Some(url);
            }
        }
    }
    None
}

fn match_shortcut_phrase(low: &str) -> Option<&'static str> {
    match low {
        "find"
        | "find on page"
        | "find in page"
        | "find on this page"
        | "find in this page"
        | "find on the page"
        | "find in the page"
        | "open find"
        | "open find bar"
        | "open the find bar"
        | "show find"
        | "show find bar"
        | "show the find bar"
        | "search on this page"
        | "search on the page"
        | "search this page"
        | "search the page" => Some("find"),
        "back" | "go back" | "go back a page" => Some("back"),
        "go forward" => Some("forward"),
        "reload" | "refresh" | "reload page" | "refresh page" | "reload the page"
        | "reload this page" | "refresh the page" | "refresh this page" => Some("reload"),
        "new tab" | "a new tab" | "open new tab" | "open a new tab" => Some("new_tab"),
        "undo" | "undo that" | "undo it" | "undo this" => Some("undo"),
        _ => None,
    }
}

/// Match an utterance to a zero-LLM instant command, or `None` to send it to the model.
pub fn match_instant(
    text: &str,
    last_scroll: Option<(f64, i64, i64)>,
    now: Option<f64>,
    frontmost_app: Option<&str>,
) -> Option<InstantIntent> {
    if text.trim().contains('\n') || text.len() > MAX_TYPE_CHARS + 16 {
        return None;
    }
    let mut request = POLITE_PREFIX.replace(text.trim(), "").to_string();
    if let Some(m) = PLEASE_SUFFIX.find(&request) {
        request = request[..m.start()]
            .trim_end()
            .trim_end_matches(',')
            .to_owned();
    }

    // Check `open <url/domain>` before stripping trailing periods.
    if let Some(rest) = request
        .strip_prefix("open ")
        .or_else(|| request.strip_prefix("Open "))
        .or_else(|| request.strip_prefix("OPEN "))
    {
        let rest = rest.trim();
        let quoted = unquote_if_wrapped(rest);
        if quoted.is_some() || !rest.chars().any(char::is_whitespace) {
            let candidate = quoted.as_deref().unwrap_or(rest);
            let mut link = match_instant_link(candidate);
            if quoted.is_none()
                && rest.ends_with('.')
                && !rest.contains(['/', '#', '?'])
                && !link.as_deref().is_some_and(|l| l.starts_with("https://"))
                && let Some(retry) = match_instant_link(&rest[..rest.len() - 1])
                && retry.starts_with("https://")
            {
                link = Some(retry);
            }
            if let Some(target) = link {
                return Some(InstantIntent::Open { target });
            }
        }
    }

    let cleaned = request
        .replace('\u{2019}', "'")
        .trim_end_matches([' ', '.', '!'])
        .trim()
        .to_owned();
    if cleaned.is_empty() {
        return None;
    }
    let low = cleaned.to_ascii_lowercase();
    let mut split = cleaned.splitn(2, char::is_whitespace);
    let verb = split.next()?.to_ascii_lowercase();
    let rest = split.next().unwrap_or("").trim();

    if !cleaned.contains(['"', '\'', '\u{201C}', '\u{201D}', '\u{2018}'])
        && let Some(shortcut) = match_shortcut_phrase(&low)
    {
        if shortcut != "undo" && !is_browser_app(frontmost_app) {
            return None;
        }
        let keys: Vec<String> = match shortcut {
            "find" => vec!["cmd".into(), "f".into()],
            "back" => vec!["cmd".into(), "[".into()],
            "forward" => vec!["cmd".into(), "]".into()],
            "reload" => vec!["cmd".into(), "r".into()],
            "new_tab" => vec!["cmd".into(), "t".into()],
            "undo" => vec!["cmd".into(), "z".into()],
            _ => return None,
        };
        return Some(InstantIntent::Press { keys });
    }

    if verb == "type" && !rest.is_empty() {
        let body = match unquote_if_wrapped(rest) {
            Some(q) => q,
            None => {
                if ARTICLE_RE.is_match(rest) || TASKY_RE.is_match(rest) {
                    return None;
                }
                rest.to_owned()
            }
        };
        if body.is_empty()
            || body.chars().count() > MAX_TYPE_CHARS
            || body.contains('\n')
            || body.chars().any(char::is_control)
        {
            return None;
        }
        return Some(InstantIntent::Type { text: body });
    }

    if verb == "open" && !rest.is_empty() {
        let mut name = rest.to_owned();
        for prefix in ["the ", "my ", "The ", "My "] {
            if let Some(stripped) = name.strip_prefix(prefix) {
                name = stripped.trim().to_owned();
                break;
            }
        }
        for suffix in [
            " app",
            " application",
            " folder",
            " App",
            " Application",
            " Folder",
        ] {
            if let Some(stripped) = name.strip_suffix(suffix) {
                name = stripped.trim().to_owned();
                break;
            }
        }
        let name_low = name.to_ascii_lowercase();
        if name.is_empty()
            || name.len() > MAX_OPEN_NAME_CHARS
            || name.split_whitespace().count() > 4
            || !OPEN_NAME_RE.is_match(&name)
            || ARTICLE_RE.is_match(&name)
            || TASKY_RE.is_match(&name)
            || matches!(
                name_low.as_str(),
                "tab" | "window" | "it" | "this" | "that" | "up" | "a new tab" | "new tab"
            )
        {
            return None;
        }
        return Some(InstantIntent::Open { target: name });
    }

    if let Some(caps) = SCROLL_RE.captures(&low) {
        let sign = if &caps[1] == "down" { 1 } else { -1 };
        let notches = if let Some(n_str) = caps.get(2) {
            let n: i64 = n_str.as_str().parse().ok()?;
            if !(1..=MAX_NOTCHES).contains(&n) {
                return None;
            }
            n
        } else if let Some(word) = caps.get(3) {
            let w = word.as_str();
            if w.contains("lot") {
                8
            } else if w == "more" {
                DEFAULT_NOTCHES
            } else {
                1
            }
        } else {
            DEFAULT_NOTCHES
        };
        return Some(InstantIntent::Scroll {
            dx: 0,
            dy: sign * notches * NOTCH_PX,
            pages: 0.0,
        });
    }

    if let Some(caps) = PAGE_SCROLL_RE.captures(&low) {
        let sign = if &caps[1] == "down" { 1.0 } else { -1.0 };
        if caps.get(2).is_some() {
            return Some(InstantIntent::Scroll {
                dx: 0,
                dy: 0,
                pages: sign * 0.5,
            });
        }
        let count_str = caps.get(3)?.as_str();
        let n: i64 = match count_str {
            "a" | "one" => 1,
            "two" => 2,
            "three" => 3,
            "four" => 4,
            "five" => 5,
            other => other.parse().ok()?,
        };
        if !(1..=MAX_PAGES).contains(&n) {
            return None;
        }
        return Some(InstantIntent::Scroll {
            dx: 0,
            dy: 0,
            pages: sign * n as f64,
        });
    }

    if let Some(caps) = PAGE_KEY_RE.captures(&low) {
        return Some(InstantIntent::Scroll {
            dx: 0,
            dy: 0,
            pages: if &caps[1] == "down" { 1.0 } else { -1.0 },
        });
    }

    if ANOTHER_PAGE_RE.is_match(&low) {
        if let (Some((t, dx, dy)), Some(now)) = (last_scroll, now)
            && now >= t
            && (now - t) <= REPEAT_WINDOW_SECS
            && (dx != 0 || dy != 0)
        {
            return Some(InstantIntent::RepeatScroll { dx, dy, scale: 1.0 });
        }
        if low.starts_with("another") && !low.contains("page") && !low.contains("screen") {
            return None;
        }
        return Some(InstantIntent::Scroll {
            dx: 0,
            dy: 0,
            pages: 1.0,
        });
    }

    if let Some(caps) = TAB_RE.captures(&low) {
        let keys = if &caps[1] == "next" {
            vec!["control".into(), "tab".into()]
        } else {
            vec!["control".into(), "shift".into(), "tab".into()]
        };
        return Some(InstantIntent::Press { keys });
    }

    if let Some(caps) = ZOOM_RE.captures(&low) {
        let key = if &caps[1] == "in" { "=" } else { "-" };
        return Some(InstantIntent::Press {
            keys: vec!["cmd".into(), key.into()],
        });
    }

    if verb == "press" && !rest.is_empty() {
        let mut chord = rest.to_owned();
        if let Some(s) = chord
            .strip_prefix("the ")
            .or_else(|| chord.strip_prefix("The "))
        {
            chord = s.to_owned();
        }
        for suf in [" key", " keys", " Key", " Keys"] {
            if let Some(s) = chord.strip_suffix(suf) {
                chord = s.trim().to_owned();
                break;
            }
        }
        let words: Vec<&str> = chord
            .split(|c: char| c == '+' || c.is_whitespace())
            .filter(|w| !w.is_empty())
            .collect();
        if words.is_empty() || words.len() > 5 {
            return None;
        }
        let keys = parse_key_combo(&words.join("+"))?;
        return Some(InstantIntent::Press { keys });
    }

    if let Some(caps) = CLICK_RE.captures(&low) {
        return Some(match caps.get(1).map(|m| m.as_str()) {
            Some("double") => InstantIntent::Click {
                button: MouseButton::Left,
                count: 2,
            },
            Some("right") => InstantIntent::Click {
                button: MouseButton::Right,
                count: 1,
            },
            _ => InstantIntent::Click {
                button: MouseButton::Left,
                count: 1,
            },
        });
    }

    if let Some(caps) = REPEAT_RE.captures(&low)
        && let (Some((t, dx, dy)), Some(now)) = (last_scroll, now)
        && now >= t
        && (now - t) <= REPEAT_WINDOW_SECS
        && (dx != 0 || dy != 0)
    {
        return Some(InstantIntent::RepeatScroll {
            dx,
            dy,
            scale: if caps.get(2).is_some() { 0.5 } else { 1.0 },
        });
    }

    None
}

fn scaled_delta(v: i64, k: f64) -> i64 {
    if v == 0 {
        return 0;
    }
    let mag = ((v.abs() as f64) * k).round().max(40.0) as i64;
    if v < 0 { -mag } else { mag }
}

/// Convert a matched [`InstantIntent`] into concrete [`ComputerCommand`]s for a frame of
/// `width × height` pixels.
pub fn plan_instant(
    intent: &InstantIntent,
    width: i64,
    height: i64,
    pointer: Option<(i64, i64)>,
) -> Result<Vec<ComputerCommand>, String> {
    if width <= 0 || height <= 0 {
        return Err("no screen frame yet".to_owned());
    }
    let valid_pointer = pointer.filter(|&(x, y)| x >= 0 && x < width && y >= 0 && y < height);
    let (x, y) = valid_pointer.unwrap_or((width / 2, height / 2));
    match intent {
        InstantIntent::Scroll { dx, dy, pages } => {
            let dy = if *pages != 0.0 {
                let mag = (pages.abs() * height as f64 * PAGE_FRACTION)
                    .round()
                    .max(NOTCH_PX as f64) as i64;
                if *pages < 0.0 { -mag } else { mag }
            } else {
                *dy
            };
            Ok(vec![ComputerCommand::Scroll { x, y, dx: *dx, dy }])
        }
        InstantIntent::RepeatScroll { dx, dy, scale } => Ok(vec![ComputerCommand::Scroll {
            x,
            y,
            dx: scaled_delta(*dx, *scale),
            dy: scaled_delta(*dy, *scale),
        }]),
        InstantIntent::Press { keys } => Ok(vec![ComputerCommand::Press { keys: keys.clone() }]),
        InstantIntent::Type { text } => Ok(vec![ComputerCommand::Type { text: text.clone() }]),
        InstantIntent::Open { target } => {
            if let Err(err) = parse_open_link(target) {
                return Err(err.to_string());
            }
            if target.chars().count() > MAX_OPEN_CHARS {
                return Err(format!("open target exceeds {MAX_OPEN_CHARS} characters"));
            }
            Ok(vec![ComputerCommand::Open {
                target: target.clone(),
            }])
        }
        InstantIntent::Click { button, count } => {
            let Some((px, py)) = valid_pointer else {
                return Err(
                    "Point at what to click first: the pointer is outside the active frame."
                        .to_owned(),
                );
            };
            if *count == 2 && *button == MouseButton::Left {
                Ok(vec![ComputerCommand::Double { x: px, y: py }])
            } else {
                Ok(vec![ComputerCommand::Click {
                    x: px,
                    y: py,
                    button: *button,
                    count: *count,
                }])
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn matches_instant_commands_and_leaves_complex_tasks_for_model() {
        assert_eq!(
            match_instant("please scroll down 5", None, None, None),
            Some(InstantIntent::Scroll {
                dx: 0,
                dy: 5 * NOTCH_PX,
                pages: 0.0,
            })
        );
        assert_eq!(
            match_instant("next tab", None, None, None),
            Some(InstantIntent::Press {
                keys: vec!["control".into(), "tab".into()],
            })
        );
        assert_eq!(
            match_instant("zoom in", None, None, None),
            Some(InstantIntent::Press {
                keys: vec!["cmd".into(), "=".into()],
            })
        );
        assert_eq!(
            match_instant("open Safari", None, None, None),
            Some(InstantIntent::Open {
                target: "Safari".into(),
            })
        );
        assert_eq!(
            match_instant("Open github.com.", None, None, None),
            Some(InstantIntent::Open {
                target: "https://github.com".into(),
            })
        );
        // Browser-only shortcut matches in Chrome, NOT in Xcode
        assert!(match_instant("reload the page", None, None, Some("Google Chrome")).is_some());
        assert!(match_instant("reload the page", None, None, Some("Xcode")).is_none());
        // Complex tasky sentences go to the model
        assert!(match_instant("open settings and turn on dark mode", None, None, None).is_none());
        assert!(match_instant("type a reply to Anna", None, None, None).is_none());
        // Quoted literal typing still matches
        assert_eq!(
            match_instant("type \"see you at 5, ok\"", None, None, None),
            Some(InstantIntent::Type {
                text: "see you at 5, ok".into(),
            })
        );
        // Scroll repeat within 15 s
        let again = match_instant("a little more", Some((10.0, 0, 360)), Some(14.0), None);
        assert_eq!(
            again,
            Some(InstantIntent::RepeatScroll {
                dx: 0,
                dy: 360,
                scale: 0.5,
            })
        );
        assert!(match_instant("a little more", Some((10.0, 0, 360)), Some(30.0), None).is_none());
    }
}
