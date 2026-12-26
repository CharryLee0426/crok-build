//! Accessibility element table (`#N`), stale-element re-checking, and safe `open` target resolution.
//!
//! Adapted from Freefall's `ElementTable.swift`, `Elements.swift`, and `OpenTarget.swift`
//! (MIT License, Copyright (c) 2026 Freefall contributors).

use std::collections::{HashMap, VecDeque};

use serde::{Deserialize, Serialize};
use url::Url;

/// Maximum elements listed per turn (matching Freefall's `ElementOrdering.defaultLimit`).
pub const DEFAULT_ELEMENT_LIMIT: usize = 150;
/// Number of recent element tables kept in memory so in-flight commands still resolve.
pub const DEFAULT_TABLE_CAPACITY: usize = 8;
/// Frame position/size rounding tolerance (points) when re-checking an element before acting.
pub const ELEMENT_FRAME_TOLERANCE_PT: f64 = 1.0;

/// Overlay layer where an element sits: open menus/popovers/sheets/dialogs are on top and listed
/// first so a cap never cuts them for controls behind them.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, schemars::JsonSchema)]
#[serde(rename_all = "snake_case")]
pub enum ElementLayer {
    Menu,
    Popover,
    Sheet,
    Dialog,
}

impl ElementLayer {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Menu => "menu",
            Self::Popover => "popover",
            Self::Sheet => "sheet",
            Self::Dialog => "dialog",
        }
    }
}

/// Wire and prompt representation of one Accessibility element (`#N`).
///
/// Privacy invariant: password / secure fields (`is_secure`) NEVER populate `value`, and nothing
/// under them is ever walked or listed.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct ElementInfo {
    /// 1-based number assigned by [`ElementOrdering::numbered`].
    pub n: usize,
    pub role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub subrole: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub placeholder: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub identifier: Option<String>,
    /// Never populated for secure fields (`AXSecureTextField`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    /// Screenshot pixel bounds (top-left origin).
    pub x: i64,
    pub y: i64,
    pub w: i64,
    pub h: i64,
    #[serde(default = "default_true")]
    pub enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub layer: Option<ElementLayer>,
}

fn default_true() -> bool {
    true
}

impl ElementInfo {
    /// True when this element is a password / secure field.
    pub fn is_secure(&self) -> bool {
        is_secure_role(&self.role, self.subrole.as_deref().unwrap_or(""))
    }

    /// True when this element is a text input field.
    pub fn is_text_role(&self) -> bool {
        is_text_role(&self.role)
    }

    /// True when the model can act directly on this element.
    pub fn is_actionable(&self) -> bool {
        is_actionable_role(&self.role)
    }

    /// Human-readable display label (never includes secure values).
    pub fn display_name(&self) -> String {
        for candidate in [
            self.title.as_deref(),
            self.label.as_deref(),
            self.placeholder.as_deref(),
            self.identifier.as_deref(),
        ] {
            if let Some(s) = candidate.map(str::trim).filter(|s| !s.is_empty()) {
                return s.to_owned();
            }
        }
        self.role.clone()
    }

    /// Center in screenshot pixels.
    pub fn center_px(&self) -> (i64, i64) {
        (self.x + self.w / 2, self.y + self.h / 2)
    }

    /// Format as one compact line for the model prompt (matching Freefall's `#N` format).
    pub fn prompt_line(&self) -> String {
        let (cx, cy) = self.center_px();
        let short_role = self.role.strip_prefix("AX").unwrap_or(&self.role);
        let mut parts = vec![format!("#{} {}", self.n, short_role)];
        let name = self.display_name();
        if !name.is_empty() && name != self.role {
            let clean = name.replace('\n', " ");
            let cut: String = clean.chars().take(64).collect();
            parts.push(format!("\"{cut}\""));
        }
        if !self.is_secure()
            && let Some(val) = self
                .value
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
        {
            let clean = val.replace('\n', " ");
            let cut: String = clean.chars().take(40).collect();
            parts.push(format!("val=\"{cut}\""));
        }
        if !self.enabled {
            parts.push("(disabled)".to_owned());
        }
        if let Some(layer) = self.layer {
            parts.push(format!("(in open {})", layer.as_str()));
        }
        parts.push(format!("@{cx},{cy}"));
        parts.join(" ")
    }
}

/// True for password / secure input roles and subroles.
pub fn is_secure_role(role: &str, subrole: &str) -> bool {
    role.eq_ignore_ascii_case("AXSecureTextField")
        || subrole.eq_ignore_ascii_case("AXSecureTextField")
        || role.eq_ignore_ascii_case("password")
}

/// Roles that accept keyboard text input.
pub fn is_text_role(role: &str) -> bool {
    matches!(
        role,
        "AXTextField"
            | "AXTextArea"
            | "AXSearchField"
            | "AXComboBox"
            | "AXSecureTextField"
            | "field"
            | "combobox"
            | "password"
    )
}

/// Roles that can be pressed directly through Accessibility.
pub fn is_press_role(role: &str) -> bool {
    matches!(
        role,
        "AXButton"
            | "AXCheckBox"
            | "AXRadioButton"
            | "AXMenuItem"
            | "AXMenuButton"
            | "AXPopUpButton"
            | "AXLink"
            | "AXDisclosureTriangle"
            | "AXMenuBarItem"
            | "AXTab"
    )
}

pub fn is_actionable_role(role: &str) -> bool {
    is_text_role(role) || is_press_role(role) || matches!(role, "AXCell" | "AXRow")
}

/// Snapshot of an element recorded when listed in an element table, then re-checked right before
/// acting on it (`ElementSnapshot` from Freefall).
///
/// Notice `value` is deliberately excluded so typing into a field does not make it stale.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ElementSnapshot {
    pub role: String,
    pub name: String,
    /// Frame in Quartz global points: `[x, y, w, h]`.
    pub frame: [f64; 4],
    pub enabled: bool,
    pub pid: i32,
}

impl ElementSnapshot {
    pub fn center(&self) -> (f64, f64) {
        (
            self.frame[0] + self.frame[2] / 2.0,
            self.frame[1] + self.frame[3] / 2.0,
        )
    }
}

/// Re-check whether an element changed between table capture and execution (`ElementCheck`).
pub fn element_changed(
    then: &ElementSnapshot,
    now: Option<&ElementSnapshot>,
) -> Option<&'static str> {
    let Some(now) = now else {
        return Some("element gone");
    };
    if now.pid != then.pid {
        return Some("element in another process");
    }
    if now.role != then.role {
        return Some("role changed");
    }
    if now.name != then.name {
        return Some("label changed");
    }
    for i in 0..4 {
        if (now.frame[i] - then.frame[i]).abs() > ELEMENT_FRAME_TOLERANCE_PT {
            return Some("frame changed");
        }
    }
    None
}

/// One element entry in a stored table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ElementEntry {
    pub info: ElementInfo,
    pub snapshot: ElementSnapshot,
}

/// Orders and numbers elements identically to Freefall's `ElementOrdering.numbered`:
/// 1. Elements inside an open menu, popover, sheet, or dialog come FIRST so capping never drops them.
/// 2. Within each layer group: enabled actionable controls, disabled actionable controls, then text/other.
/// 3. Reading order (`y / 8`, `x`, original order).
/// 4. Capped at `limit` and numbered `1..=len`.
pub fn order_and_number_elements(
    mut entries: Vec<ElementEntry>,
    limit: usize,
) -> (Vec<ElementEntry>, bool) {
    let total = entries.len();
    let mut indexed: Vec<(usize, ElementEntry)> = entries.drain(..).enumerate().collect();
    indexed.sort_by_key(|(idx, e)| {
        let layer_bucket = if e.info.layer.is_some() {
            0usize
        } else {
            3usize
        };
        let action_bucket = if e.info.is_actionable() {
            if e.snapshot.enabled { 0 } else { 1 }
        } else {
            2
        };
        (
            layer_bucket + action_bucket,
            e.info.y.div_euclid(8),
            e.info.x,
            *idx,
        )
    });
    let truncated = total > limit;
    let mut out: Vec<ElementEntry> = indexed.into_iter().take(limit).map(|(_, e)| e).collect();
    for (i, entry) in out.iter_mut().enumerate() {
        entry.info.n = i + 1;
        entry.info.enabled = entry.snapshot.enabled;
        if entry.info.is_secure() {
            entry.info.value = None;
        }
    }
    (out, truncated)
}

/// Keeps the last `capacity` numbered element tables (`e1`, `e2`, ...) so commands targeting
/// a just-sent table still resolve cleanly before stale-checking.
#[derive(Debug, Clone)]
pub struct ElementTableStore {
    capacity: usize,
    counter: u64,
    order: VecDeque<String>,
    tables: HashMap<String, HashMap<usize, ElementEntry>>,
}

impl Default for ElementTableStore {
    fn default() -> Self {
        Self::new(DEFAULT_TABLE_CAPACITY)
    }
}

impl ElementTableStore {
    pub fn new(capacity: usize) -> Self {
        Self {
            capacity: capacity.max(1),
            counter: 0,
            order: VecDeque::new(),
            tables: HashMap::new(),
        }
    }

    pub fn add(&mut self, entries: Vec<ElementEntry>) -> String {
        self.counter += 1;
        let id = format!("e{}", self.counter);
        let mut by_n = HashMap::with_capacity(entries.len());
        for entry in entries {
            by_n.insert(entry.info.n, entry);
        }
        self.tables.insert(id.clone(), by_n);
        self.order.push_back(id.clone());
        while self.order.len() > self.capacity {
            if let Some(old) = self.order.pop_front() {
                self.tables.remove(&old);
            }
        }
        id
    }

    pub fn latest_id(&self) -> Option<&str> {
        self.order.back().map(String::as_str)
    }

    pub fn lookup(&self, table: Option<&str>, n: usize) -> Option<&ElementEntry> {
        let key = table.or_else(|| self.latest_id())?;
        self.tables.get(key)?.get(&n)
    }

    pub fn clear(&mut self) {
        self.tables.clear();
        self.order.clear();
    }
}

// ---------------------------------------------------------------------------
// OpenTarget: safe app, folder, web link, and mailto draft resolution
// ---------------------------------------------------------------------------

pub const MAX_OPEN_CHARS: usize = 200;

/// What `open "..."` resolves to (mirror of Freefall's `OpenTarget.swift`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenTarget {
    Folder(String),
    App(String),
    Link(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum OpenLinkError {
    SchemeRefused(String),
    InvalidUrl(String),
}

impl std::fmt::Display for OpenLinkError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::SchemeRefused(scheme) => write!(
                f,
                "open_scheme_refused: scheme '{scheme}:' is not allowed (only http, https, mailto)"
            ),
            Self::InvalidUrl(reason) => write!(f, "open_invalid_url: {reason}"),
        }
    }
}

/// Validates a URL with an explicit scheme (`http`, `https`, `mailto`).
/// Refuses dangerous schemes (`javascript:`, `file:`, `applescript:`, `ssh:`, etc.), embedded
/// credentials, backslashes, control characters, and unsupported `mailto:` query parameters.
pub fn parse_open_link(raw: &str) -> Result<Option<String>, OpenLinkError> {
    let text = raw.trim();
    let Some(colon) = text.find(':') else {
        return Ok(None);
    };
    let prefix = &text[..colon];
    if prefix.is_empty()
        || !prefix
            .chars()
            .next()
            .is_some_and(|c| c.is_ascii_alphabetic())
        || !prefix
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '+' | '.' | '-'))
    {
        return Ok(None);
    }
    let scheme = prefix.to_ascii_lowercase();
    if !matches!(scheme.as_str(), "http" | "https" | "mailto") {
        return Err(OpenLinkError::SchemeRefused(scheme));
    }
    if text.len() > MAX_OPEN_CHARS {
        return Err(OpenLinkError::InvalidUrl(format!(
            "exceeds {MAX_OPEN_CHARS} characters"
        )));
    }
    if text.contains('\\') || text.chars().any(char::is_control) {
        return Err(OpenLinkError::InvalidUrl(
            "contains forbidden characters".to_owned(),
        ));
    }
    if let Ok(decoded) = urlencoding::decode(text)
        && decoded.chars().any(char::is_control)
    {
        return Err(OpenLinkError::InvalidUrl(
            "decoded URL contains control characters".to_owned(),
        ));
    }
    let parsed = Url::parse(text).map_err(|e| OpenLinkError::InvalidUrl(e.to_string()))?;
    if !parsed.username().is_empty() || parsed.password().is_some() {
        return Err(OpenLinkError::InvalidUrl(
            "credentials in URL are not allowed".to_owned(),
        ));
    }
    if scheme == "mailto" {
        if parsed.host_str().is_some() || parsed.fragment().is_some() {
            return Err(OpenLinkError::InvalidUrl(
                "invalid mailto address".to_owned(),
            ));
        }
        let addr = parsed.path();
        let valid_addr = addr.split_once('@').is_some_and(|(local, domain)| {
            !local.is_empty()
                && !domain.is_empty()
                && !local
                    .chars()
                    .any(|c| matches!(c, '/' | ':' | ',' | ';' | '?' | '&' | '%' | '@'))
                && domain
                    .chars()
                    .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
        });
        if !valid_addr {
            return Err(OpenLinkError::InvalidUrl(
                "mailto address is invalid".to_owned(),
            ));
        }
        for (k, _) in parsed.query_pairs() {
            let kl = k.to_ascii_lowercase();
            if kl != "subject" && kl != "body" {
                return Err(OpenLinkError::InvalidUrl(format!(
                    "mailto query '{k}' is not supported (only subject and body)"
                )));
            }
        }
    } else {
        let Some(host) = parsed.host_str() else {
            return Err(OpenLinkError::InvalidUrl("missing host".to_owned()));
        };
        if host.is_empty() || host.contains('%') {
            return Err(OpenLinkError::InvalidUrl("invalid host".to_owned()));
        }
    }
    Ok(Some(text.to_owned()))
}

/// Well-known spoken folder names -> relative path under home (empty = home) or absolute path.
pub fn well_known_folder(name: &str, home: &str) -> Option<String> {
    let sub = match name.trim().to_ascii_lowercase().as_str() {
        "home" | "home folder" => "",
        "desktop" => "Desktop",
        "documents" => "Documents",
        "downloads" => "Downloads",
        "pictures" => "Pictures",
        "music" => "Music",
        "movies" => "Movies",
        "public" => "Public",
        "applications" => return Some("/Applications".to_owned()),
        _ => return None,
    };
    if sub.is_empty() {
        Some(home.to_owned())
    } else {
        Some(format!("{}/{sub}", home.trim_end_matches('/')))
    }
}

/// Standard macOS application directories searched by `open "Name"`.
pub fn macos_app_directories(home: &str) -> Vec<String> {
    vec![
        "/Applications".to_owned(),
        "/Applications/Utilities".to_owned(),
        "/System/Applications".to_owned(),
        "/System/Applications/Utilities".to_owned(),
        format!("{}/Applications", home.trim_end_matches('/')),
    ]
}

/// Pure resolver for `open "..."` (filesystem checks are injected so tests run on any OS).
pub fn resolve_open_target<FDir, FList>(
    name: &str,
    home: &str,
    is_plain_folder: FDir,
    list_dir: FList,
) -> Result<Option<OpenTarget>, OpenLinkError>
where
    FDir: Fn(&str) -> bool,
    FList: Fn(&str) -> Vec<String>,
{
    let trimmed = name.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Ok(None);
    }
    if let Some(link) = parse_open_link(trimmed)? {
        return Ok(Some(OpenTarget::Link(link)));
    }
    if trimmed.starts_with('/') || trimmed == "~" || trimmed.starts_with("~/") {
        let expanded = if trimmed == "~" {
            home.to_owned()
        } else if let Some(rest) = trimmed.strip_prefix("~/") {
            format!("{}/{rest}", home.trim_end_matches('/'))
        } else {
            trimmed.to_owned()
        };
        return Ok(is_plain_folder(&expanded).then_some(OpenTarget::Folder(expanded)));
    }
    if let Some(path) = well_known_folder(trimmed, home)
        && is_plain_folder(&path)
    {
        return Ok(Some(OpenTarget::Folder(path)));
    }
    if trimmed.contains('/') {
        return Ok(None);
    }
    let low = trimmed.to_ascii_lowercase();
    let want = if low.ends_with(".app") {
        low
    } else {
        format!("{low}.app")
    };
    for dir in macos_app_directories(home) {
        if let Some(hit) = list_dir(&dir)
            .into_iter()
            .find(|entry| entry.to_ascii_lowercase() == want)
        {
            return Ok(Some(OpenTarget::App(format!("{dir}/{hit}"))));
        }
    }
    Ok(None)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_entry(
        role: &str,
        title: &str,
        x: i64,
        y: i64,
        enabled: bool,
        layer: Option<ElementLayer>,
    ) -> ElementEntry {
        ElementEntry {
            info: ElementInfo {
                n: 0,
                role: role.to_owned(),
                subrole: None,
                title: Some(title.to_owned()),
                label: None,
                placeholder: None,
                identifier: None,
                value: None,
                x,
                y,
                w: 80,
                h: 30,
                enabled,
                layer,
            },
            snapshot: ElementSnapshot {
                role: role.to_owned(),
                name: title.to_owned(),
                frame: [x as f64, y as f64, 80.0, 30.0],
                enabled,
                pid: 42,
            },
        }
    }

    #[test]
    fn overlay_layer_elements_sort_before_background_controls() {
        let entries = vec![
            sample_entry("AXStaticText", "Label", 10, 10, true, None),
            sample_entry("AXButton", "Save", 20, 20, true, None),
            sample_entry("AXButton", "Disabled", 15, 20, false, None),
            sample_entry(
                "AXMenuItem",
                "Copy",
                200,
                200,
                true,
                Some(ElementLayer::Menu),
            ),
        ];
        let (ordered, truncated) = order_and_number_elements(entries, 10);
        assert!(!truncated);
        assert_eq!(ordered[0].info.n, 1);
        assert_eq!(ordered[0].info.title.as_deref(), Some("Copy"));
        assert_eq!(ordered[1].info.title.as_deref(), Some("Save"));
        assert_eq!(ordered[2].info.title.as_deref(), Some("Disabled"));
        assert_eq!(ordered[3].info.title.as_deref(), Some("Label"));
    }

    #[test]
    fn secure_element_value_is_stripped_and_detected() {
        let mut entry = sample_entry("AXTextField", "Password", 10, 10, true, None);
        entry.info.subrole = Some("AXSecureTextField".to_owned());
        entry.info.value = Some("super-secret".to_owned());
        let (ordered, _) = order_and_number_elements(vec![entry], 10);
        assert!(ordered[0].info.is_secure());
        assert_eq!(ordered[0].info.value, None);
    }

    #[test]
    fn element_stale_check_uses_1pt_tolerance() {
        let snap = ElementSnapshot {
            role: "AXButton".into(),
            name: "Search".into(),
            frame: [100.0, 200.0, 80.0, 30.0],
            enabled: true,
            pid: 10,
        };
        let nudged = ElementSnapshot {
            frame: [100.8, 199.4, 80.5, 30.0],
            ..snap.clone()
        };
        assert_eq!(element_changed(&snap, Some(&nudged)), None);
        let moved = ElementSnapshot {
            frame: [105.0, 200.0, 80.0, 30.0],
            ..snap.clone()
        };
        assert_eq!(element_changed(&snap, Some(&moved)), Some("frame changed"));
        assert_eq!(element_changed(&snap, None), Some("element gone"));
    }

    #[test]
    fn open_target_validates_schemes_and_resolves_apps_and_folders() {
        assert!(matches!(
            parse_open_link("javascript:alert(1)"),
            Err(OpenLinkError::SchemeRefused(_))
        ));
        assert!(matches!(
            parse_open_link("file:///etc/passwd"),
            Err(OpenLinkError::SchemeRefused(_))
        ));
        assert!(matches!(
            parse_open_link("https://user:pass@example.com"),
            Err(OpenLinkError::InvalidUrl(_))
        ));
        assert!(matches!(
            parse_open_link("mailto:alice@example.com?cc=bob@example.com"),
            Err(OpenLinkError::InvalidUrl(_))
        ));
        assert_eq!(
            parse_open_link("mailto:alice@example.com?subject=Hi&body=Hello").unwrap(),
            Some("mailto:alice@example.com?subject=Hi&body=Hello".to_owned())
        );

        let target = resolve_open_target(
            "Safari",
            "/Users/alice",
            |p| p == "/Users/alice/Downloads",
            |dir| {
                if dir == "/Applications" {
                    vec!["Safari.app".to_owned()]
                } else {
                    vec![]
                }
            },
        )
        .unwrap();
        assert_eq!(
            target,
            Some(OpenTarget::App("/Applications/Safari.app".to_owned()))
        );

        let folder = resolve_open_target(
            "Downloads",
            "/Users/alice",
            |p| p == "/Users/alice/Downloads",
            |_| vec![],
        )
        .unwrap();
        assert_eq!(
            folder,
            Some(OpenTarget::Folder("/Users/alice/Downloads".to_owned()))
        );
    }
}
