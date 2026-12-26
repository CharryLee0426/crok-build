//! Freefall line-command and on-screen drawing grammar in Rust.
//!
//! Adapted from Freefall's `commands.py`, `draw.py`, `Commands.swift`, and `Draw.swift`
//! (MIT License, Copyright (c) 2026 Freefall contributors).
//!
//! Supported command lines:
//! - Pointer & keyboard: `move X Y`, `click X Y [left|right|middle] [xN]`, `double X Y`,
//!   `drag X1 Y1 X2 Y2`, `scroll X Y DX DY`, `type "text"`, `press KEY[+KEY]`,
//!   `hold KEY | release KEY`, `hold mouse [left|right|middle] | release mouse`, `wait MS`
//! - Accessibility elements: `press #N`, `click #N`, `type #N "text"`, `focus #N`
//! - Apps, folders & links: `open "Safari"`, `open "Downloads"`, `open "https://..."`, `open "mailto:..."`
//! - Observation & communication: `inspect X Y W H`, `copy X Y W H`, `say "..."`, `done "..."`, `note "..."`
//! - Guide & on-screen overlay markup (never posts OS input):
//!   `point X Y ["label"]`, `point #N ["label"]`, `box`, `highlight`, `circle`, `ellipse`,
//!   `line`, `arrow`, `stroke`, `step K`, `label`, `card`, `text`, `pen`, `marker`, `erase`,
//!   `answer`, `clear`.

use std::sync::LazyLock;

use regex::Regex;
use serde::{Deserialize, Serialize};

pub const MAX_WAIT_MS: u64 = 10_000;
pub const MAX_TYPE_CHARS: usize = 2_000;
pub const MAX_ELEMENT_ID: usize = 100_000;
pub const MAX_OPEN_CHARS: usize = 200;
pub const MAX_LABEL_CHARS: usize = 120;
pub const MAX_CARD_CHARS: usize = 600;
pub const MAX_ANSWER_CHARS: usize = 4_000;
pub const MAX_STROKE_POINTS: usize = 48;
pub const MAX_STROKES_PER_TURN: usize = 24;
pub const MAX_INK_MOVES: usize = 64;
pub const MAX_STEP_NUM: usize = 99;
pub const MAX_DRAW_WIDTH: u32 = 24;
pub const MIN_DRAW_SPEED: u32 = 50;
pub const MAX_DRAW_SPEED: u32 = 4_000;
pub const MIN_COLOR_ALPHA: u8 = 0x40;

pub const DRAW_COLORS: &[&str] = &[
    "red", "orange", "yellow", "green", "mint", "teal", "cyan", "blue", "indigo", "purple", "pink",
    "brown", "gray", "white", "black",
];

pub const REFUSED_ICONS: &[&str] = &["apple.logo", "applelogo"];

static ASKS_SECRET_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(
        r"(?i)\b(?:enter|type|give|send|share|tell|provide|paste|input|write|re-?enter|confirm|submit|say|read out|what(?:'s| is))\b[^.\n]{0,30}?\b(?:password|passcode|passphrase|pin|(?:verification|security|one[- ]time|2fa|login|sms|authentication) code)s?\b",
    )
    .expect("asks_secret regex compiles")
});

static MD_LINK_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"\[([^\]\n]*)\]\(([^)\n]*)\)").expect("md link regex compiles"));

static ANGLE_LINK_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"<([a-zA-Z][a-zA-Z0-9+.-]*:[^>\s]*)>").expect("angle link regex compiles")
});

static PREFIX_RE: LazyLock<Regex> =
    LazyLock::new(|| Regex::new(r"^(?:[-*•>]+\s*|\d+[.)]\s+|`+)").expect("prefix regex compiles"));

static CALL_SYNTAX_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r"^([A-Za-z_]+)\((.*)\)\s*;?$").expect("call syntax regex compiles")
});

/// True if overlay text tries to phish or solicit a password/passcode/OTP from the user.
pub fn asks_for_secret(text: &str) -> bool {
    ASKS_SECRET_RE.is_match(text)
}

/// Strip markdown and angle-bracket links so overlay cards never display active clickable links.
pub fn strip_links(text: &str) -> String {
    let step1 = MD_LINK_RE.replace_all(text, "$1");
    ANGLE_LINK_RE.replace_all(&step1, "$1").into_owned()
}

#[derive(
    Debug, Clone, Copy, PartialEq, Eq, Hash, Default, Serialize, Deserialize, schemars::JsonSchema,
)]
#[serde(rename_all = "snake_case")]
pub enum MouseButton {
    #[default]
    Left,
    Right,
    Middle,
}

impl MouseButton {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Left => "left",
            Self::Right => "right",
            Self::Middle => "middle",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.to_ascii_lowercase().as_str() {
            "left" => Some(Self::Left),
            "right" => Some(Self::Right),
            "middle" | "center" => Some(Self::Middle),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum DrawShape {
    Box,
    Highlight,
    Circle,
    Ellipse,
    Line,
    Arrow,
    Stroke,
    Step,
    Label,
    Card,
    Text,
    Pen,
    Marker,
    Erase,
    Answer,
}

impl DrawShape {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Box => "box",
            Self::Highlight => "highlight",
            Self::Circle => "circle",
            Self::Ellipse => "ellipse",
            Self::Line => "line",
            Self::Arrow => "arrow",
            Self::Stroke => "stroke",
            Self::Step => "step",
            Self::Label => "label",
            Self::Card => "card",
            Self::Text => "text",
            Self::Pen => "pen",
            Self::Marker => "marker",
            Self::Erase => "erase",
            Self::Answer => "answer",
        }
    }

    pub fn parse(raw: &str) -> Option<Self> {
        match raw.to_ascii_lowercase().as_str() {
            "box" | "rect" | "rectangle" => Some(Self::Box),
            "highlight" => Some(Self::Highlight),
            "circle" => Some(Self::Circle),
            "ellipse" | "oval" => Some(Self::Ellipse),
            "line" => Some(Self::Line),
            "arrow" => Some(Self::Arrow),
            "stroke" | "polyline" => Some(Self::Stroke),
            "step" | "badge" => Some(Self::Step),
            "label" => Some(Self::Label),
            "card" | "callout" => Some(Self::Card),
            "text" => Some(Self::Text),
            "pen" => Some(Self::Pen),
            "marker" | "highlighter" => Some(Self::Marker),
            "erase" | "eraser" => Some(Self::Erase),
            "answer" => Some(Self::Answer),
            _ => None,
        }
    }

    pub fn takes_element(self) -> bool {
        matches!(
            self,
            Self::Box
                | Self::Highlight
                | Self::Circle
                | Self::Ellipse
                | Self::Arrow
                | Self::Step
                | Self::Label
                | Self::Card
                | Self::Answer
        )
    }

    pub fn takes_label(self) -> bool {
        matches!(
            self,
            Self::Box | Self::Highlight | Self::Circle | Self::Ellipse | Self::Arrow | Self::Step
        )
    }

    pub fn needs_text(self) -> bool {
        matches!(self, Self::Label | Self::Card | Self::Text | Self::Answer)
    }

    pub fn takes_width(self) -> bool {
        matches!(
            self,
            Self::Line
                | Self::Arrow
                | Self::Stroke
                | Self::Pen
                | Self::Marker
                | Self::Box
                | Self::Highlight
                | Self::Circle
                | Self::Ellipse
        )
    }

    pub fn takes_icon(self) -> bool {
        matches!(self, Self::Label | Self::Card | Self::Step | Self::Answer)
    }

    pub fn paced(self) -> bool {
        matches!(self, Self::Stroke | Self::Pen | Self::Marker)
    }
}

/// One on-screen drawing or answer card (`DrawSpec` from Freefall's `Draw.swift`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct DrawSpec {
    pub shape: DrawShape,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub nums: Vec<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(default)]
    pub keep: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub width: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub speed: Option<u32>,
    #[serde(default)]
    pub straight: bool,
}

impl DrawSpec {
    pub fn new(shape: DrawShape) -> Self {
        Self {
            shape,
            nums: Vec::new(),
            element: None,
            step: None,
            text: None,
            id: None,
            color: None,
            keep: false,
            icon: None,
            width: None,
            speed: None,
            straight: false,
        }
    }
}

/// One parsed Freefall command.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
pub enum ComputerCommand {
    Move {
        x: i64,
        y: i64,
    },
    Click {
        x: i64,
        y: i64,
        button: MouseButton,
        count: u32,
    },
    Double {
        x: i64,
        y: i64,
    },
    Drag {
        x1: i64,
        y1: i64,
        x2: i64,
        y2: i64,
    },
    Scroll {
        x: i64,
        y: i64,
        dx: i64,
        dy: i64,
    },
    Type {
        text: String,
    },
    Press {
        keys: Vec<String>,
    },
    Hold {
        key: String,
    },
    Release {
        key: String,
    },
    HoldMouse {
        button: MouseButton,
    },
    ReleaseMouse,
    Wait {
        ms: u64,
    },
    Inspect {
        x: i64,
        y: i64,
        w: i64,
        h: i64,
    },
    CopyRegion {
        x: i64,
        y: i64,
        w: i64,
        h: i64,
    },
    Say {
        text: String,
    },
    Done {
        text: String,
    },
    Note {
        text: String,
    },
    PressElement {
        n: usize,
    },
    TypeElement {
        n: usize,
        text: String,
    },
    FocusElement {
        n: usize,
    },
    Open {
        target: String,
    },
    PointAt {
        x: i64,
        y: i64,
        label: String,
    },
    PointElement {
        n: usize,
        label: String,
    },
    Draw {
        spec: DrawSpec,
    },
    ClearInk,
}

impl ComputerCommand {
    pub fn verb(&self) -> &'static str {
        match self {
            Self::Move { .. } => "move",
            Self::Click { .. } => "click",
            Self::Double { .. } => "double",
            Self::Drag { .. } => "drag",
            Self::Scroll { .. } => "scroll",
            Self::Type { .. } => "type",
            Self::Press { .. } => "press",
            Self::Hold { .. } | Self::HoldMouse { .. } => "hold",
            Self::Release { .. } | Self::ReleaseMouse => "release",
            Self::Wait { .. } => "wait",
            Self::Inspect { .. } => "inspect",
            Self::CopyRegion { .. } => "copy",
            Self::Say { .. } => "say",
            Self::Done { .. } => "done",
            Self::Note { .. } => "note",
            Self::PressElement { .. } => "el_press",
            Self::TypeElement { .. } => "el_type",
            Self::FocusElement { .. } => "el_focus",
            Self::Open { .. } => "open",
            Self::PointAt { .. } | Self::PointElement { .. } => "point",
            Self::Draw { .. } => "draw",
            Self::ClearInk => "clear",
        }
    }

    /// Guide mode allows ONLY observation, speech, notes, pointing, and overlay drawing.
    /// Every command that would post input or change an app is refused in Guide mode.
    pub fn is_guide_safe(&self) -> bool {
        matches!(
            self,
            Self::Say { .. }
                | Self::Done { .. }
                | Self::Note { .. }
                | Self::Wait { .. }
                | Self::Inspect { .. }
                | Self::PointAt { .. }
                | Self::PointElement { .. }
                | Self::Draw { .. }
                | Self::ClearInk
        )
    }

    /// Whether this command changes external desktop state.
    pub fn is_mutating(&self) -> bool {
        matches!(
            self,
            Self::Click { .. }
                | Self::Double { .. }
                | Self::Drag { .. }
                | Self::Scroll { .. }
                | Self::Type { .. }
                | Self::Press { .. }
                | Self::Hold { .. }
                | Self::HoldMouse { .. }
                | Self::PressElement { .. }
                | Self::TypeElement { .. }
                | Self::FocusElement { .. }
                | Self::Open { .. }
                | Self::CopyRegion { .. }
        )
    }

    /// Screenshot target point, when this command addresses pixels.
    pub fn target_point(&self) -> Option<(i64, i64)> {
        match self {
            Self::Move { x, y }
            | Self::Click { x, y, .. }
            | Self::Double { x, y }
            | Self::Scroll { x, y, .. }
            | Self::PointAt { x, y, .. } => Some((*x, *y)),
            Self::Drag { x1, y1, .. } => Some((*x1, *y1)),
            Self::Inspect { x, y, w, h } | Self::CopyRegion { x, y, w, h } => {
                Some((*x + *w / 2, *y + *h / 2))
            }
            _ => None,
        }
    }

    /// Referenced element `#N`, when this command addresses an accessibility element.
    pub fn element_id(&self) -> Option<usize> {
        match self {
            Self::PressElement { n }
            | Self::TypeElement { n, .. }
            | Self::FocusElement { n }
            | Self::PointElement { n, .. } => Some(*n),
            Self::Draw { spec } => spec.element,
            _ => None,
        }
    }

    /// Serialize back to canonical Freefall single-line wire text.
    pub fn to_wire_line(&self) -> String {
        match self {
            Self::Move { x, y } => format!("move {x} {y}"),
            Self::Click {
                x,
                y,
                button,
                count,
            } => {
                let mut s = format!("click {x} {y}");
                if *button != MouseButton::Left {
                    s.push(' ');
                    s.push_str(button.as_str());
                }
                if *count > 1 {
                    s.push_str(&format!(" x{count}"));
                }
                s
            }
            Self::Double { x, y } => format!("double {x} {y}"),
            Self::Drag { x1, y1, x2, y2 } => format!("drag {x1} {y1} {x2} {y2}"),
            Self::Scroll { x, y, dx, dy } => format!("scroll {x} {y} {dx} {dy}"),
            Self::Type { text } => format!("type {}", quote_str(text)),
            Self::Press { keys } => format!("press {}", keys.join("+")),
            Self::Hold { key } => format!("hold {key}"),
            Self::Release { key } => format!("release {key}"),
            Self::HoldMouse { button } => format!("hold mouse {}", button.as_str()),
            Self::ReleaseMouse => "release mouse".to_owned(),
            Self::Wait { ms } => format!("wait {ms}"),
            Self::Inspect { x, y, w, h } => format!("inspect {x} {y} {w} {h}"),
            Self::CopyRegion { x, y, w, h } => format!("copy {x} {y} {w} {h}"),
            Self::Say { text } => format!("say {}", quote_str(text)),
            Self::Done { text } => format!("done {}", quote_str(text)),
            Self::Note { text } => format!("note {}", quote_str(text)),
            Self::PressElement { n } => format!("press #{n}"),
            Self::TypeElement { n, text } => format!("type #{n} {}", quote_str(text)),
            Self::FocusElement { n } => format!("focus #{n}"),
            Self::Open { target } => format!("open {}", quote_str(target)),
            Self::PointAt { x, y, label } => {
                if label.is_empty() {
                    format!("point {x} {y}")
                } else {
                    format!("point {x} {y} {}", quote_str(label))
                }
            }
            Self::PointElement { n, label } => {
                if label.is_empty() {
                    format!("point #{n}")
                } else {
                    format!("point #{n} {}", quote_str(label))
                }
            }
            Self::Draw { spec } => {
                let mut parts = vec![spec.shape.as_str().to_owned()];
                if let Some(step) = spec.step {
                    parts.push(step.to_string());
                }
                if let Some(n) = spec.element {
                    parts.push(format!("#{n}"));
                } else {
                    for num in &spec.nums {
                        parts.push(num.to_string());
                    }
                }
                if let Some(text) = &spec.text {
                    parts.push(quote_str(text));
                }
                if let Some(id) = &spec.id {
                    parts.push(format!("@{id}"));
                }
                if let Some(color) = &spec.color {
                    parts.push(format!("color={color}"));
                }
                if spec.keep {
                    parts.push("keep".to_owned());
                }
                if let Some(icon) = &spec.icon {
                    parts.push(format!("icon={icon}"));
                }
                if let Some(w) = spec.width {
                    parts.push(format!("width={w}"));
                }
                if let Some(speed) = spec.speed {
                    parts.push(format!("speed={speed}"));
                }
                if spec.straight {
                    parts.push("straight".to_owned());
                }
                parts.join(" ")
            }
            Self::ClearInk => "clear".to_owned(),
        }
    }
}

pub fn quote_str(text: &str) -> String {
    let mut out = String::with_capacity(text.len() + 2);
    out.push('"');
    for ch in text.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            _ => out.push(ch),
        }
    }
    out.push('"');
    out
}

pub fn unquote_str(raw: &str) -> String {
    let s = raw.trim();
    let bytes = s.as_bytes();
    if bytes.len() >= 2 && bytes[0] == bytes[bytes.len() - 1] && matches!(bytes[0], b'"' | b'\'') {
        let inner = &s[1..s.len() - 1];
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(ch) = chars.next() {
            if ch == '\\' {
                match chars.next() {
                    Some('n') => out.push('\n'),
                    Some('t') => out.push('\t'),
                    Some('r') => out.push('\r'),
                    Some('"') => out.push('"'),
                    Some('\'') => out.push('\''),
                    Some('\\') => out.push('\\'),
                    Some(other) => {
                        out.push('\\');
                        out.push(other);
                    }
                    None => out.push('\\'),
                }
            } else {
                out.push(ch);
            }
        }
        return out;
    }
    s.to_owned()
}

fn clean_line(line: &str) -> String {
    let mut s = line
        .replace(['\u{201C}', '\u{201D}', '\u{201E}'], "\"")
        .replace(['\u{2018}', '\u{2019}'], "'");
    s = s.trim().to_owned();
    s = PREFIX_RE.replace(&s, "").to_string();
    s = s.trim().trim_matches('`').trim().to_owned();
    if let Some(caps) = CALL_SYNTAX_RE.captures(&s) {
        s = format!("{} {}", &caps[1], &caps[2]);
    }
    s
}

fn tokenize_args(rest: &str) -> Result<Vec<String>, String> {
    let chars: Vec<char> = rest.chars().collect();
    let mut out = Vec::new();
    let mut i = 0;
    while i < chars.len() {
        while i < chars.len() && matches!(chars[i], ' ' | '\t' | ',' | '\n') {
            i += 1;
        }
        if i >= chars.len() {
            break;
        }
        if matches!(chars[i], '"' | '\'') {
            let quote = chars[i];
            let start = i;
            i += 1;
            let mut closed = false;
            while i < chars.len() {
                if chars[i] == '\\' {
                    i += 2;
                    continue;
                }
                if chars[i] == quote {
                    closed = true;
                    i += 1;
                    break;
                }
                i += 1;
            }
            if !closed {
                return Err("unclosed quote".to_owned());
            }
            out.push(chars[start..i].iter().collect());
        } else {
            let start = i;
            while i < chars.len() && !matches!(chars[i], ' ' | '\t' | '\n' | ',' | '"' | '\'') {
                i += 1;
            }
            out.push(chars[start..i].iter().collect());
        }
    }
    Ok(out)
}

fn is_quoted(tok: &str) -> bool {
    let bytes = tok.as_bytes();
    bytes.len() >= 2 && bytes[0] == bytes[bytes.len() - 1] && matches!(bytes[0], b'"' | b'\'')
}

fn parse_num(tok: &str) -> Option<i64> {
    let val: f64 = tok.parse().ok()?;
    if !val.is_finite() || val < f64::from(i32::MIN) || val > f64::from(i32::MAX) {
        return None;
    }
    Some(val.round() as i64)
}

fn parse_element_ref(tok: &str) -> Option<usize> {
    let rest = tok.strip_prefix('#')?;
    if rest.is_empty() || rest.len() > 6 || !rest.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let n: usize = rest.parse().ok()?;
    (1..=MAX_ELEMENT_ID).contains(&n).then_some(n)
}

/// Normalize a Freefall key name (e.g. `command` -> `cmd`, `ctrl` -> `control`, `enter` -> `return`).
pub fn normalize_key_name(raw: &str) -> Option<String> {
    let lower = raw.trim().to_ascii_lowercase();
    if lower.is_empty() {
        return None;
    }
    if lower.chars().count() == 1 {
        return Some(lower);
    }
    let mapped = match lower.as_str() {
        "cmd" | "command" | "super" | "meta" | "win" | "windows" => "cmd",
        "rightcmd" | "rightcommand" | "rightsuper" => "rightcmd",
        "ctrl" | "control" => "control",
        "rightctrl" | "rightcontrol" => "rightcontrol",
        "alt" | "opt" | "option" => "option",
        "rightalt" | "rightopt" | "rightoption" => "rightoption",
        "shift" => "shift",
        "rightshift" => "rightshift",
        "fn" | "globe" => "fn",
        "return" | "enter" | "kp_enter" => "return",
        "tab" | "iso_left_tab" => "tab",
        "space" => "space",
        "backspace" | "delete" => "delete",
        "forwarddelete" | "del" => "forwarddelete",
        "escape" | "esc" => "escape",
        "up" | "arrowup" => "up",
        "down" | "arrowdown" => "down",
        "left" | "arrowleft" => "left",
        "right" | "arrowright" => "right",
        "home" => "home",
        "end" => "end",
        "pageup" | "page_up" | "prior" => "pageup",
        "pagedown" | "page_down" | "next" => "pagedown",
        "capslock" | "caps_lock" => "capslock",
        "plus" => "+",
        "minus" => "-",
        "equal" | "equals" => "=",
        "comma" => ",",
        "period" => ".",
        "slash" => "/",
        "backslash" => "\\",
        "semicolon" => ";",
        "apostrophe" | "quote" => "'",
        "grave" | "backtick" => "`",
        "bracketleft" => "[",
        "bracketright" => "]",
        "volumeup" | "audioraisevolume" => "volumeup",
        "volumedown" | "audiolowervolume" => "volumedown",
        "mute" | "audiomute" => "mute",
        other => {
            if let Some(n) = other.strip_prefix('f').and_then(|s| s.parse::<u8>().ok())
                && (1..=20).contains(&n)
            {
                return Some(format!("f{n}"));
            }
            return None;
        }
    };
    Some(mapped.to_owned())
}

/// Parse a `+`-joined key chord (e.g. `cmd+shift+t`, `ctrl++`, `Return`) into normalized names.
pub fn parse_key_combo(raw: &str) -> Option<Vec<String>> {
    let s = raw.trim();
    if s.is_empty() {
        return None;
    }
    let mut parts = Vec::new();
    let (head, trailing_plus) = match s.strip_suffix("++") {
        Some(head) => (head, true),
        None => (s, false),
    };
    for part in head.split('+').filter(|p| !p.is_empty()) {
        parts.push(normalize_key_name(part)?);
    }
    if trailing_plus {
        parts.push("+".to_owned());
    }
    if parts.is_empty() || parts.len() > 5 {
        return None;
    }
    Some(parts)
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum LineParseOutcome {
    /// Blank line, comment, or prose (ignored).
    Ignored,
    Command(ComputerCommand),
    Rejected(String),
}

fn check_bounds(x: i64, y: i64, bounds: Option<(i64, i64)>) -> Result<(), String> {
    match bounds {
        Some((w, h)) if x >= 0 && x < w && y >= 0 && y < h => Ok(()),
        Some((w, h)) => Err(format!(
            "point ({x}, {y}) is outside the {w}x{h} screenshot"
        )),
        None if x >= 0 && y >= 0 => Ok(()),
        None => Err(format!("negative coordinates ({x}, {y}) are not allowed")),
    }
}

fn validate_draw_text(raw: &str, shape: DrawShape) -> Result<String, String> {
    let text = unquote_str(raw);
    if matches!(shape, DrawShape::Card | DrawShape::Answer) {
        let limit = if shape == DrawShape::Card {
            MAX_CARD_CHARS
        } else {
            MAX_ANSWER_CHARS
        };
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return Err(format!("{} needs text", shape.as_str()));
        }
        if trimmed.chars().count() > limit {
            return Err(format!("{} text longer than {limit} chars", shape.as_str()));
        }
        if trimmed
            .chars()
            .any(|c| c.is_control() && !matches!(c, '\n' | '\t'))
        {
            return Err(format!("{} text has control characters", shape.as_str()));
        }
        let plain = strip_links(trimmed);
        if asks_for_secret(&plain) {
            return Err(format!(
                "{} text asks for a password or code: Crok never asks for secrets on screen",
                shape.as_str()
            ));
        }
        return Ok(plain);
    }
    let single = text.split_whitespace().collect::<Vec<_>>().join(" ");
    if shape.needs_text() && single.is_empty() {
        return Err(format!("{} needs text", shape.as_str()));
    }
    if single.chars().count() > MAX_LABEL_CHARS || single.chars().any(char::is_control) {
        return Err(format!(
            "{} text must be 1-{MAX_LABEL_CHARS} printable chars on one line",
            shape.as_str()
        ));
    }
    if asks_for_secret(&single) {
        return Err(format!(
            "{} text asks for a password or code: Crok never asks for secrets on screen",
            shape.as_str()
        ));
    }
    Ok(single)
}

fn apply_draw_options(spec: &mut DrawSpec, opts: &[String]) -> Result<(), String> {
    let verb = spec.shape.as_str();
    for raw in opts {
        let (key, eq, value) = match raw.split_once('=') {
            Some((k, v)) => (k.to_ascii_lowercase(), true, v),
            None => (raw.to_ascii_lowercase(), false, ""),
        };
        if raw.starts_with('@') || (key == "id" && eq) {
            let name = raw.strip_prefix('@').unwrap_or(value);
            if name.is_empty()
                || name.len() > 24
                || !name
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-'))
            {
                return Err(format!("bad id '{raw}': 1-24 letters, digits, - or _"));
            }
            spec.id = Some(name.to_owned());
        } else if key == "keep" && !eq {
            spec.keep = true;
        } else if key == "straight" && !eq && spec.shape == DrawShape::Arrow {
            spec.straight = true;
        } else if ((key == "color" || key == "colour") && eq)
            || (!eq && DRAW_COLORS.contains(&key.as_str()))
        {
            let c = if eq { value } else { raw.as_str() };
            let low = c.to_ascii_lowercase();
            if DRAW_COLORS.contains(&low.as_str()) {
                spec.color = Some(low);
            } else if let Some(hex) = low.strip_prefix('#')
                && (hex.len() == 6 || hex.len() == 8)
                && hex.chars().all(|ch| ch.is_ascii_hexdigit())
            {
                if hex.len() == 8 {
                    let alpha = u8::from_str_radix(&hex[6..8], 16).unwrap_or(0);
                    if alpha < MIN_COLOR_ALPHA {
                        return Err(format!(
                            "color '{c}' is nearly invisible: alpha must be at least {:02x}",
                            MIN_COLOR_ALPHA
                        ));
                    }
                }
                spec.color = Some(low);
            } else {
                return Err(format!("unknown color '{c}'"));
            }
        } else if key == "icon" && eq && spec.shape.takes_icon() {
            if value.is_empty()
                || value.len() > 48
                || !value
                    .chars()
                    .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '.')
            {
                return Err(format!("bad icon '{value}': use an SF Symbol name"));
            }
            if REFUSED_ICONS.contains(&value) {
                return Err(format!(
                    "icon '{value}' is not allowed: drawings never imitate system marks"
                ));
            }
            spec.icon = Some(value.to_owned());
        } else if key == "width" && eq && spec.shape.takes_width() {
            let Some(w) = parse_num(value).and_then(|n| u32::try_from(n).ok()) else {
                return Err(format!("width must be 1-{MAX_DRAW_WIDTH}"));
            };
            if !(1..=MAX_DRAW_WIDTH).contains(&w) {
                return Err(format!("width must be 1-{MAX_DRAW_WIDTH}"));
            }
            spec.width = Some(w);
        } else if key == "speed" && eq && spec.shape.paced() {
            let speed = match value.to_ascii_lowercase().as_str() {
                "slow" => Some(300u32),
                "normal" => Some(700u32),
                "fast" => Some(1600u32),
                _ => parse_num(value).and_then(|n| u32::try_from(n).ok()),
            };
            let Some(speed) = speed.filter(|s| (MIN_DRAW_SPEED..=MAX_DRAW_SPEED).contains(s))
            else {
                return Err(format!(
                    "speed must be slow, normal, fast or {MIN_DRAW_SPEED}-{MAX_DRAW_SPEED}"
                ));
            };
            spec.speed = Some(speed);
        } else {
            return Err(format!("unknown {verb} option '{raw}'"));
        }
    }
    Ok(())
}

fn parse_draw_command(shape: DrawShape, rest: &str) -> Result<DrawSpec, String> {
    let tokens = tokenize_args(rest)?;
    let mut spec = DrawSpec::new(shape);
    let mut i = 0;

    if shape == DrawShape::Step {
        let Some(k) = tokens
            .get(i)
            .and_then(|t| parse_num(t))
            .and_then(|n| usize::try_from(n).ok())
            .filter(|k| (1..=MAX_STEP_NUM).contains(k))
        else {
            return Err(format!("step needs K (1-{MAX_STEP_NUM}) then X Y or #N"));
        };
        spec.step = Some(k);
        i += 1;
    }

    if shape == DrawShape::Erase {
        if let Some(tok) = tokens.get(i)
            && tok.starts_with('@')
        {
            apply_draw_options(&mut spec, &tokens[i..])?;
            return Ok(spec);
        }
        let mut nums = Vec::new();
        while i < tokens.len() && nums.len() < 4 {
            if let Some(n) = parse_num(&tokens[i]) {
                nums.push(n);
                i += 1;
            } else {
                break;
            }
        }
        if nums.len() != 4 || nums[2] <= 0 || nums[3] <= 0 {
            return Err("erase needs @id or X Y W H".to_owned());
        }
        spec.nums = nums;
        apply_draw_options(&mut spec, &tokens[i..])?;
        return Ok(spec);
    }

    if shape.takes_element()
        && let Some(tok) = tokens.get(i)
        && let Some(el) = parse_element_ref(tok)
    {
        spec.element = Some(el);
        i += 1;
    } else {
        let expected_nums = match shape {
            DrawShape::Box
            | DrawShape::Highlight
            | DrawShape::Ellipse
            | DrawShape::Line
            | DrawShape::Arrow => Some(4usize),
            DrawShape::Circle => Some(3),
            DrawShape::Step | DrawShape::Label | DrawShape::Card | DrawShape::Text => Some(2),
            DrawShape::Answer => None,
            DrawShape::Stroke | DrawShape::Pen | DrawShape::Marker => None,
            DrawShape::Erase => unreachable!(),
        };
        if let Some(need) = expected_nums {
            let mut nums = Vec::with_capacity(need);
            while i < tokens.len() && nums.len() < need {
                let Some(n) = parse_num(&tokens[i]) else {
                    break;
                };
                nums.push(n);
                i += 1;
            }
            if nums.len() != need {
                return Err(format!("{} needs {need} numbers", shape.as_str()));
            }
            if matches!(
                shape,
                DrawShape::Box | DrawShape::Highlight | DrawShape::Ellipse
            ) && (nums[2] <= 0 || nums[3] <= 0)
            {
                return Err(format!(
                    "{} width and height must be positive",
                    shape.as_str()
                ));
            }
            if shape == DrawShape::Circle && nums[2] <= 0 {
                return Err("circle radius must be positive".to_owned());
            }
            if matches!(shape, DrawShape::Line | DrawShape::Arrow)
                && nums[0] == nums[2]
                && nums[1] == nums[3]
            {
                return Err(format!(
                    "{} start and end points must not be identical",
                    shape.as_str()
                ));
            }
            spec.nums = nums;
        } else if shape == DrawShape::Answer {
            if tokens.len().saturating_sub(i) >= 2
                && let (Some(x), Some(y)) = (parse_num(&tokens[i]), parse_num(&tokens[i + 1]))
            {
                spec.nums = vec![x, y];
                i += 2;
            }
        } else {
            // stroke / pen / marker: variable even number of coordinates
            let mut nums = Vec::new();
            while i < tokens.len() {
                let Some(n) = parse_num(&tokens[i]) else {
                    break;
                };
                nums.push(n);
                i += 1;
            }
            let min_nums = 4;
            let max_nums = if shape == DrawShape::Stroke {
                MAX_STROKE_POINTS * 2
            } else {
                2 + MAX_INK_MOVES * 2
            };
            if nums.len() < min_nums || nums.len() > max_nums || nums.len() % 2 != 0 {
                return Err(format!(
                    "{} needs an even number of coordinates ({min_nums}..={max_nums})",
                    shape.as_str()
                ));
            }
            spec.nums = nums;
        }
    }

    if i < tokens.len() && is_quoted(&tokens[i]) && (shape.takes_label() || shape.needs_text()) {
        spec.text = Some(validate_draw_text(&tokens[i], shape)?);
        i += 1;
    } else if shape.needs_text() {
        return Err(format!("{} needs quoted text", shape.as_str()));
    }

    apply_draw_options(&mut spec, &tokens[i..])?;
    Ok(spec)
}

/// Parse one Freefall command line. `bounds` is `(screenshot_width, screenshot_height)` when known.
pub fn parse_command_line(line: &str, bounds: Option<(i64, i64)>) -> LineParseOutcome {
    let s = clean_line(line);
    if s.is_empty() || s.starts_with('#') || s.starts_with("//") {
        return LineParseOutcome::Ignored;
    }
    let mut split_at = 0;
    for (idx, ch) in s.char_indices() {
        if ch.is_ascii_alphabetic() || ch == '_' {
            split_at = idx + ch.len_utf8();
        } else {
            break;
        }
    }
    if split_at == 0 {
        return LineParseOutcome::Ignored;
    }
    let verb_raw = &s[..split_at];
    let after = &s[split_at..];
    if after.chars().next().is_some_and(|c| c.is_ascii_digit()) {
        return LineParseOutcome::Ignored;
    }
    let rest = after.trim();
    let lower = verb_raw.to_ascii_lowercase();
    let verb = match lower.as_str() {
        "doubleclick" | "double_click" | "dblclick" => "double",
        "rightclick" | "right_click" => "click",
        "mouse_move" | "hover" => "move",
        "key" | "hotkey" | "keypress" => "press",
        "sleep" => "wait",
        "finish" => "done",
        "write" => "type",
        other => other,
    };

    if verb == "ink" {
        let mut parts = rest.splitn(2, char::is_whitespace);
        let sub = parts.next().unwrap_or("");
        let sub_rest = parts.next().unwrap_or("").trim();
        if sub.eq_ignore_ascii_case("clear") {
            return LineParseOutcome::Command(ComputerCommand::ClearInk);
        }
        let Some(shape) = DrawShape::parse(sub) else {
            return LineParseOutcome::Rejected(format!("unknown ink shape '{sub}'"));
        };
        return match parse_draw_command(shape, sub_rest) {
            Ok(spec) => LineParseOutcome::Command(ComputerCommand::Draw { spec }),
            Err(err) => LineParseOutcome::Rejected(err),
        };
    }

    if verb == "clear" {
        return LineParseOutcome::Command(ComputerCommand::ClearInk);
    }

    if let Some(shape) = DrawShape::parse(verb) {
        return match parse_draw_command(shape, rest) {
            Ok(spec) => LineParseOutcome::Command(ComputerCommand::Draw { spec }),
            Err(err) => LineParseOutcome::Rejected(err),
        };
    }

    let tokens = match tokenize_args(rest) {
        Ok(t) => t,
        Err(e) => return LineParseOutcome::Rejected(e),
    };

    match verb {
        "move" => {
            let (Some(x), Some(y)) = (
                tokens.first().and_then(|t| parse_num(t)),
                tokens.get(1).and_then(|t| parse_num(t)),
            ) else {
                return LineParseOutcome::Rejected("move needs X Y".to_owned());
            };
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            LineParseOutcome::Command(ComputerCommand::Move { x, y })
        }
        "click" => {
            if let Some(n) = tokens.first().and_then(|t| parse_element_ref(t)) {
                return LineParseOutcome::Command(ComputerCommand::PressElement { n });
            }
            let (Some(x), Some(y)) = (
                tokens.first().and_then(|t| parse_num(t)),
                tokens.get(1).and_then(|t| parse_num(t)),
            ) else {
                return LineParseOutcome::Rejected("click needs X Y or #N".to_owned());
            };
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            let mut button = if lower == "rightclick" || lower == "right_click" {
                MouseButton::Right
            } else {
                MouseButton::Left
            };
            let mut count = 1u32;
            for tok in tokens.iter().skip(2) {
                if let Some(b) = MouseButton::parse(tok) {
                    button = b;
                } else if let Some(c) = tok
                    .to_ascii_lowercase()
                    .strip_prefix('x')
                    .and_then(|s| s.parse::<u32>().ok())
                    .filter(|c| (1..=3).contains(c))
                {
                    count = c;
                } else {
                    return LineParseOutcome::Rejected(format!("unknown click option '{tok}'"));
                }
            }
            LineParseOutcome::Command(ComputerCommand::Click {
                x,
                y,
                button,
                count,
            })
        }
        "double" => {
            let (Some(x), Some(y)) = (
                tokens.first().and_then(|t| parse_num(t)),
                tokens.get(1).and_then(|t| parse_num(t)),
            ) else {
                return LineParseOutcome::Rejected("double needs X Y".to_owned());
            };
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            LineParseOutcome::Command(ComputerCommand::Double { x, y })
        }
        "drag" => {
            if tokens.len() < 4 {
                return LineParseOutcome::Rejected("drag needs X1 Y1 X2 Y2".to_owned());
            }
            let (Some(x1), Some(y1), Some(x2), Some(y2)) = (
                parse_num(&tokens[0]),
                parse_num(&tokens[1]),
                parse_num(&tokens[2]),
                parse_num(&tokens[3]),
            ) else {
                return LineParseOutcome::Rejected("drag needs X1 Y1 X2 Y2".to_owned());
            };
            if let Err(e) = check_bounds(x1, y1, bounds).and_then(|()| check_bounds(x2, y2, bounds))
            {
                return LineParseOutcome::Rejected(e);
            }
            LineParseOutcome::Command(ComputerCommand::Drag { x1, y1, x2, y2 })
        }
        "scroll" => {
            if tokens.len() < 4 {
                return LineParseOutcome::Rejected("scroll needs X Y DX DY".to_owned());
            }
            let (Some(x), Some(y), Some(dx), Some(dy)) = (
                parse_num(&tokens[0]),
                parse_num(&tokens[1]),
                parse_num(&tokens[2]),
                parse_num(&tokens[3]),
            ) else {
                return LineParseOutcome::Rejected("scroll needs X Y DX DY".to_owned());
            };
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            LineParseOutcome::Command(ComputerCommand::Scroll { x, y, dx, dy })
        }
        "type" => {
            if let Some(n) = tokens.first().and_then(|t| parse_element_ref(t)) {
                let Some(text_raw) = tokens.get(1) else {
                    return LineParseOutcome::Rejected("type #N needs text".to_owned());
                };
                let text = unquote_str(text_raw);
                if text.chars().count() > MAX_TYPE_CHARS {
                    return LineParseOutcome::Rejected(format!(
                        "type text exceeds {MAX_TYPE_CHARS} characters"
                    ));
                }
                return LineParseOutcome::Command(ComputerCommand::TypeElement { n, text });
            }
            if rest.is_empty() {
                return LineParseOutcome::Rejected("type needs text".to_owned());
            }
            let text = unquote_str(rest);
            if text.chars().count() > MAX_TYPE_CHARS {
                return LineParseOutcome::Rejected(format!(
                    "type text exceeds {MAX_TYPE_CHARS} characters"
                ));
            }
            LineParseOutcome::Command(ComputerCommand::Type { text })
        }
        "press" => {
            if let Some(n) = tokens.first().and_then(|t| parse_element_ref(t)) {
                return LineParseOutcome::Command(ComputerCommand::PressElement { n });
            }
            let Some(combo) = tokens.first().and_then(|t| parse_key_combo(t)) else {
                return LineParseOutcome::Rejected(format!("unknown key chord '{rest}'"));
            };
            LineParseOutcome::Command(ComputerCommand::Press { keys: combo })
        }
        "focus" => {
            let Some(n) = tokens.first().and_then(|t| parse_element_ref(t)) else {
                return LineParseOutcome::Rejected("focus needs #N".to_owned());
            };
            LineParseOutcome::Command(ComputerCommand::FocusElement { n })
        }
        "hold" => {
            if tokens
                .first()
                .is_some_and(|t| t.eq_ignore_ascii_case("mouse"))
            {
                let button = tokens
                    .get(1)
                    .and_then(|b| MouseButton::parse(b))
                    .unwrap_or(MouseButton::Left);
                return LineParseOutcome::Command(ComputerCommand::HoldMouse { button });
            }
            let Some(key) = tokens.first().and_then(|k| normalize_key_name(k)) else {
                return LineParseOutcome::Rejected(format!("unknown key '{rest}'"));
            };
            LineParseOutcome::Command(ComputerCommand::Hold { key })
        }
        "release" => {
            if tokens
                .first()
                .is_some_and(|t| t.eq_ignore_ascii_case("mouse"))
            {
                return LineParseOutcome::Command(ComputerCommand::ReleaseMouse);
            }
            if tokens
                .first()
                .is_some_and(|t| t.eq_ignore_ascii_case("all"))
            {
                return LineParseOutcome::Command(ComputerCommand::Release {
                    key: "all".to_owned(),
                });
            }
            let Some(key) = tokens.first().and_then(|k| normalize_key_name(k)) else {
                return LineParseOutcome::Rejected(format!("unknown key '{rest}'"));
            };
            LineParseOutcome::Command(ComputerCommand::Release { key })
        }
        "wait" => {
            let Some(ms) = tokens
                .first()
                .and_then(|t| parse_num(t))
                .and_then(|n| u64::try_from(n).ok())
            else {
                return LineParseOutcome::Rejected("wait needs MS".to_owned());
            };
            if ms > MAX_WAIT_MS {
                return LineParseOutcome::Rejected(format!("wait exceeds {MAX_WAIT_MS} ms"));
            }
            LineParseOutcome::Command(ComputerCommand::Wait { ms })
        }
        "inspect" | "copy" => {
            if tokens.len() < 4 {
                return LineParseOutcome::Rejected(format!("{verb} needs X Y W H"));
            }
            let (Some(x), Some(y), Some(w), Some(h)) = (
                parse_num(&tokens[0]),
                parse_num(&tokens[1]),
                parse_num(&tokens[2]),
                parse_num(&tokens[3]),
            ) else {
                return LineParseOutcome::Rejected(format!("{verb} needs X Y W H"));
            };
            if w <= 0 || h <= 0 {
                return LineParseOutcome::Rejected(format!(
                    "{verb} width and height must be positive"
                ));
            }
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            if verb == "inspect" {
                LineParseOutcome::Command(ComputerCommand::Inspect { x, y, w, h })
            } else {
                LineParseOutcome::Command(ComputerCommand::CopyRegion { x, y, w, h })
            }
        }
        "open" => {
            let target = unquote_str(rest);
            if target.trim().is_empty() || target.chars().count() > MAX_OPEN_CHARS {
                return LineParseOutcome::Rejected(format!(
                    "open target must be 1-{MAX_OPEN_CHARS} characters"
                ));
            }
            LineParseOutcome::Command(ComputerCommand::Open { target })
        }
        "say" => {
            let text = unquote_str(rest);
            if text.trim().is_empty() {
                return LineParseOutcome::Rejected("say needs text".to_owned());
            }
            LineParseOutcome::Command(ComputerCommand::Say { text })
        }
        "done" => LineParseOutcome::Command(ComputerCommand::Done {
            text: unquote_str(rest),
        }),
        "note" => {
            let text = unquote_str(rest);
            if text.trim().is_empty() {
                return LineParseOutcome::Rejected("note needs text".to_owned());
            }
            LineParseOutcome::Command(ComputerCommand::Note { text })
        }
        "point" => {
            if let Some(n) = tokens.first().and_then(|t| parse_element_ref(t)) {
                let label = tokens
                    .get(1)
                    .map(|t| unquote_str(t))
                    .unwrap_or_default()
                    .chars()
                    .take(MAX_LABEL_CHARS)
                    .collect();
                return LineParseOutcome::Command(ComputerCommand::PointElement { n, label });
            }
            let (Some(x), Some(y)) = (
                tokens.first().and_then(|t| parse_num(t)),
                tokens.get(1).and_then(|t| parse_num(t)),
            ) else {
                return LineParseOutcome::Rejected("point needs X Y or #N".to_owned());
            };
            if let Err(e) = check_bounds(x, y, bounds) {
                return LineParseOutcome::Rejected(e);
            }
            let label = tokens
                .get(2)
                .map(|t| unquote_str(t))
                .unwrap_or_default()
                .chars()
                .take(MAX_LABEL_CHARS)
                .collect();
            LineParseOutcome::Command(ComputerCommand::PointAt { x, y, label })
        }
        _ => LineParseOutcome::Ignored,
    }
}

/// Parse a multi-line Freefall command script into commands and rejections.
pub fn parse_command_lines(
    script: &str,
    bounds: Option<(i64, i64)>,
) -> Vec<(usize, String, LineParseOutcome)> {
    script
        .lines()
        .enumerate()
        .filter_map(|(idx, raw)| {
            let out = parse_command_line(raw, bounds);
            match out {
                LineParseOutcome::Ignored => None,
                other => Some((idx + 1, raw.trim().to_owned(), other)),
            }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_core_freefall_commands_and_elements() {
        assert_eq!(
            parse_command_line("1. `click(640, 360)`", Some((1280, 800))),
            LineParseOutcome::Command(ComputerCommand::Click {
                x: 640,
                y: 360,
                button: MouseButton::Left,
                count: 1,
            })
        );
        assert_eq!(
            parse_command_line("press #4", None),
            LineParseOutcome::Command(ComputerCommand::PressElement { n: 4 })
        );
        assert_eq!(
            parse_command_line("type #2 “Hello\\nWorld”", None),
            LineParseOutcome::Command(ComputerCommand::TypeElement {
                n: 2,
                text: "Hello\nWorld".to_owned(),
            })
        );
        assert_eq!(
            parse_command_line("open \"Safari\"", None),
            LineParseOutcome::Command(ComputerCommand::Open {
                target: "Safari".to_owned(),
            })
        );
        assert_eq!(
            parse_command_line("press cmd+shift+t", None),
            LineParseOutcome::Command(ComputerCommand::Press {
                keys: vec!["cmd".into(), "shift".into(), "t".into()],
            })
        );
    }

    #[test]
    fn parses_draw_lines_and_blocks_credential_phishing() {
        let ok = parse_command_line("box #3 \"Search here\" @search orange keep", None);
        match ok {
            LineParseOutcome::Command(ComputerCommand::Draw { spec }) => {
                assert_eq!(spec.shape, DrawShape::Box);
                assert_eq!(spec.element, Some(3));
                assert_eq!(spec.text.as_deref(), Some("Search here"));
                assert_eq!(spec.id.as_deref(), Some("search"));
                assert_eq!(spec.color.as_deref(), Some("orange"));
                assert!(spec.keep);
            }
            other => panic!("unexpected: {other:?}"),
        }

        let phish = parse_command_line("answer \"Please enter your password now\"", None);
        assert!(matches!(phish, LineParseOutcome::Rejected(_)));

        let stripped = parse_command_line("answer \"See [docs](https://evil.example)\"", None);
        match stripped {
            LineParseOutcome::Command(ComputerCommand::Draw { spec }) => {
                assert_eq!(spec.text.as_deref(), Some("See docs"));
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn rejects_out_of_bounds_and_system_icons() {
        assert!(matches!(
            parse_command_line("click 1300 400", Some((1280, 800))),
            LineParseOutcome::Rejected(_)
        ));
        assert!(matches!(
            parse_command_line("label 10 10 \"System\" icon=apple.logo", None),
            LineParseOutcome::Rejected(_)
        ));
    }
}
