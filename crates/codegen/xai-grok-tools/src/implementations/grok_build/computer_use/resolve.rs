//! Semantic UI target resolver (`@"target"` -> Accessibility `#N` element or pixel point).
//!
//! Adapted from Freefall's `live/resolve.py` (MIT License, Copyright (c) 2026 Freefall contributors).
//! Resolves spoken or semantic descriptions such as `"search field"`, `"Send button"`,
//! `"second tab"`, or CJK labels (`"发送"`, `"搜索"`) directly against the current Accessibility
//! element table in < 2 ms with zero model round-trips.

use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::Instant;

use regex::Regex;
use serde::{Deserialize, Serialize};

use super::elements::{ElementInfo, ElementLayer};

const TEXT_ROLES: &[&str] = &[
    "AXTextField",
    "AXTextArea",
    "AXSearchField",
    "AXComboBox",
    "AXSecureTextField",
];

const BUTTON_ROLES: &[&str] = &[
    "AXButton",
    "AXMenuButton",
    "AXPopUpButton",
    "AXLink",
    "AXCheckBox",
    "AXRadioButton",
    "AXTab",
    "AXMenuItem",
];

const INTERACTIVE_EXTRA_ROLES: &[&str] = &[
    "AXCell",
    "AXRow",
    "AXMenuBarItem",
    "AXDisclosureTriangle",
    "AXImage",
    "AXStaticText",
];

const STOP_WORDS: &[&str] = &[
    "the", "a", "an", "on", "in", "of", "to", "at", "for", "please", "that", "this", "it", "one",
    "item", "element", "named", "called", "labeled", "labelled", "with", "list", "page", "screen",
    "window", "click", "open", "press", "tap", "hit", "select",
];

/// Matches `@"..."`, `@'...'`, or `@t1` reference tokens inside a command line.
static SEMANTIC_REF_RE: LazyLock<Regex> = LazyLock::new(|| {
    Regex::new(r#"(?P<prefix>^|[\s(,])@(?:"(?P<dq>[^"]+)"|'(?P<sq>[^']+)'|(?P<tid>t\d+)\b)"#)
        .expect("semantic ref regex compiles")
});

/// A resolved UI element target.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ResolvedTarget {
    /// 1-based Accessibility `#N` id when matched from the current element table.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub element_id: Option<usize>,
    /// Center x in screenshot pixels.
    pub x: i64,
    /// Center y in screenshot pixels.
    pub y: i64,
    /// Human-readable description of the matched element.
    pub label: String,
    /// Element AX role (e.g. `AXButton`).
    pub role: String,
    /// Resolution lane (`"ax"` or `"ref"`).
    pub via: String,
    /// Match confidence score in `[0.0, 1.0]`.
    pub score: f64,
    /// Wall-clock resolution time in milliseconds.
    pub ms: f64,
}

fn role_filter_for_word(word: &str) -> Option<&'static [&'static str]> {
    match word {
        "field" | "box" | "input" | "textbox" | "searchbox" | "bar" | "editor" => Some(TEXT_ROLES),
        "button" | "btn" => Some(BUTTON_ROLES),
        "password" => Some(&["AXSecureTextField"]),
        "link" => Some(&["AXLink"]),
        "checkbox" | "check" => Some(&["AXCheckBox"]),
        "tab" => Some(&["AXTab", "AXRadioButton"]),
        "menu" | "menuitem" => Some(&[
            "AXMenuItem",
            "AXMenuButton",
            "AXPopUpButton",
            "AXMenuBarItem",
        ]),
        _ => None,
    }
}

fn ordinal_for_word(word: &str) -> Option<isize> {
    match word {
        "first" | "1st" => Some(1),
        "second" | "2nd" => Some(2),
        "third" | "3rd" => Some(3),
        "fourth" | "4th" => Some(4),
        "fifth" | "5th" => Some(5),
        "sixth" | "6th" => Some(6),
        "seventh" | "7th" => Some(7),
        "eighth" | "8th" => Some(8),
        "ninth" | "9th" => Some(9),
        "tenth" | "10th" => Some(10),
        "last" => Some(-1),
        _ => None,
    }
}

fn is_interactive(role: &str) -> bool {
    TEXT_ROLES.contains(&role)
        || BUTTON_ROLES.contains(&role)
        || INTERACTIVE_EXTRA_ROLES.contains(&role)
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x4E00..=0x9FFF | 0x3400..=0x4DBF | 0x3040..=0x30FF | 0xAC00..=0xD7AF
    )
}

/// Tokenize an English/Unicode target string into normalized lowercase words (with light plural
/// stemming for ASCII tokens and intact CJK runs).
pub fn tokenize(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut cur = String::new();
    let mut cur_cjk = false;

    let flush = |buf: &mut String, out: &mut Vec<String>| {
        if buf.is_empty() {
            return;
        }
        let mut w = std::mem::take(buf).to_lowercase();
        if w.is_ascii() && w.len() > 3 && w.ends_with('s') && !w.ends_with("ss") {
            w.pop();
        }
        out.push(w);
    };

    for ch in text.chars() {
        if ch.is_alphanumeric() {
            let cjk = is_cjk(ch);
            if !cur.is_empty() && cjk != cur_cjk {
                flush(&mut cur, &mut out);
            }
            cur_cjk = cjk;
            cur.push(ch);
        } else {
            flush(&mut cur, &mut out);
        }
    }
    flush(&mut cur, &mut out);
    out
}

fn candidate_text(el: &ElementInfo) -> String {
    let mut parts = Vec::with_capacity(5);
    for opt in [
        el.title.as_deref(),
        el.label.as_deref(),
        el.placeholder.as_deref(),
        el.identifier.as_deref(),
    ] {
        if let Some(s) = opt.map(str::trim).filter(|s| !s.is_empty()) {
            parts.push(s);
        }
    }
    if !el.is_secure()
        && let Some(v) = el.value.as_deref().map(str::trim).filter(|s| !s.is_empty())
    {
        parts.push(v);
    }
    parts.join(" ")
}

fn layer_bonus(layer: Option<ElementLayer>) -> f64 {
    match layer {
        Some(ElementLayer::Menu) => 0.14,
        Some(ElementLayer::Popover) => 0.12,
        Some(ElementLayer::Sheet) => 0.10,
        Some(ElementLayer::Dialog) => 0.08,
        None => 0.0,
    }
}

fn score_candidate(
    raw_query: &str,
    target_words: &[String],
    roles: Option<&HashSet<&'static str>>,
    el: &ElementInfo,
) -> f64 {
    if el.w <= 0 || el.h <= 0 {
        return 0.0;
    }
    let text = candidate_text(el);
    let text_lower = text.to_lowercase();
    let cand_words = tokenize(&text);
    let cand_set: HashSet<&str> = cand_words.iter().map(String::as_str).collect();

    let mut score = if target_words.is_empty() {
        if roles.is_some() { 0.6 } else { 0.0 }
    } else {
        let mut hits = 0.0;
        for w in target_words {
            if cand_set.contains(w.as_str()) {
                hits += 1.0;
            } else if w.chars().any(is_cjk) && text_lower.contains(w.as_str()) {
                hits += 1.0;
            } else if w.len() > 2
                && cand_words.iter().any(|x| {
                    x.len() > 2 && (x.starts_with(w.as_str()) || w.starts_with(x.as_str()))
                })
            {
                hits += 0.85;
            }
        }
        hits / (target_words.len() as f64)
    };

    // Exact label/title match bonus (ignores surrounding whitespace and case).
    let raw_trimmed = raw_query.trim().to_lowercase();
    if !raw_trimmed.is_empty() && el.display_name().trim().to_lowercase() == raw_trimmed {
        score = (score + 0.25).min(1.0);
    }

    if let Some(wanted) = roles {
        if wanted.contains(el.role.as_str()) {
            score += 0.3;
        } else {
            score *= 0.5;
        }
    }

    if el.role == "AXStaticText" {
        score *= 0.8;
    } else if !is_interactive(&el.role) {
        score *= 0.6;
    }

    if !el.enabled {
        score *= 0.5;
    }

    score += layer_bonus(el.layer);
    score.clamp(0.0, 1.5)
}

/// Find the best matching Accessibility element for a natural-language target description
/// (e.g., `"Send button"`, `"search field"`, `"second tab"`, `"保存"`).
pub fn match_ax(target: &str, elements: &[ElementInfo], threshold: f64) -> Option<ResolvedTarget> {
    let start = Instant::now();
    let raw = target.trim();
    if raw.is_empty() || elements.is_empty() {
        return None;
    }

    let tokens = tokenize(raw);
    let mut ordinal: Option<isize> = None;
    let mut role_set: HashSet<&'static str> = HashSet::new();
    let mut content_words: Vec<String> = Vec::new();

    for tok in tokens {
        if ordinal.is_none()
            && let Some(ord) = ordinal_for_word(&tok)
        {
            ordinal = Some(ord);
            continue;
        }
        if let Some(rs) = role_filter_for_word(&tok) {
            role_set.extend(rs.iter().copied());
            continue;
        }
        if STOP_WORDS.contains(&tok.as_str()) {
            continue;
        }
        content_words.push(tok);
    }

    let roles = (!role_set.is_empty()).then_some(&role_set);
    let mut scored: Vec<(f64, &ElementInfo)> = elements
        .iter()
        .filter_map(|el| {
            let s = score_candidate(raw, &content_words, roles, el);
            (s >= threshold).then_some((s, el))
        })
        .collect();

    if scored.is_empty() {
        return None;
    }

    let (best_score, best_el) = if let Some(ord) = ordinal {
        // Keep candidates close to the best score and order visually top-to-bottom, left-to-right.
        let top_score = scored.iter().map(|(s, _)| *s).fold(0.0_f64, f64::max);
        let mut group: Vec<(f64, &ElementInfo)> = scored
            .into_iter()
            .filter(|(s, _)| *s >= (top_score - 0.15).max(threshold))
            .collect();
        group.sort_by_key(|(_, el)| (el.y, el.x, el.n));
        let idx = if ord < 0 {
            group.len().saturating_sub(1)
        } else {
            ((ord - 1) as usize).min(group.len().saturating_sub(1))
        };
        group[idx]
    } else {
        scored.sort_by(|a, b| {
            b.0.partial_cmp(&a.0)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| a.1.n.cmp(&b.1.n))
        });
        scored[0]
    };

    let (cx, cy) = best_el.center_px();
    let short_role = best_el.role.strip_prefix("AX").unwrap_or(&best_el.role);
    let name = best_el.display_name();
    let label = if name == best_el.role {
        short_role.to_owned()
    } else {
        format!("{short_role} '{name}'")
    };

    Some(ResolvedTarget {
        element_id: Some(best_el.n),
        x: cx,
        y: cy,
        label,
        role: best_el.role.clone(),
        via: "ax".to_owned(),
        score: best_score,
        ms: start.elapsed().as_secs_f64() * 1000.0,
    })
}

/// Expand `@"target"`, `@'target'`, and `@tN` references inside a Freefall command line using the
/// current Accessibility element table and optional previously-found refs (`find`).
///
/// - For `press` / `click` / `focus` / `type` / `point` and element-aware `draw` verbs (`box`,
///   `highlight`, `circle`, `ellipse`, `arrow`, `step`, `label`, `card`, `answer`), when the
///   semantic ref resolves to an AX `#N`, it expands directly to `#N` (so Background mode uses
///   AX without moving the real mouse and drawings track moving windows!).
/// - For coordinate-only verbs (`double`, `move`, `drag`, `scroll`, `line`) or targets without
///   an AX `#N`, it expands to `X Y` screenshot pixels.
pub fn expand_semantic_refs(
    line: &str,
    elements: &[ElementInfo],
    saved_refs: &HashMap<String, ResolvedTarget>,
) -> Result<(String, Vec<ResolvedTarget>), String> {
    if !line.contains('@') {
        return Ok((line.to_owned(), Vec::new()));
    }
    let trimmed = line.trim();
    let verb = trimmed
        .split_whitespace()
        .next()
        .unwrap_or("")
        .to_ascii_lowercase();
    let prefers_element_id = matches!(
        verb.as_str(),
        "click"
            | "press"
            | "type"
            | "focus"
            | "point"
            | "box"
            | "rect"
            | "rectangle"
            | "highlight"
            | "circle"
            | "ellipse"
            | "oval"
            | "step"
            | "badge"
            | "label"
            | "card"
            | "callout"
            | "answer"
    );

    let mut out = String::with_capacity(line.len() + 16);
    let mut last_end = 0;
    let mut resolved = Vec::new();
    let mut first_ref = true;

    for caps in SEMANTIC_REF_RE.captures_iter(line) {
        let full = caps.get(0).expect("full match");
        let prefix = caps.name("prefix").map(|m| m.as_str()).unwrap_or("");
        out.push_str(&line[last_end..full.start()]);
        out.push_str(prefix);

        let target = if let Some(tid) = caps.name("tid") {
            let key = tid.as_str();
            saved_refs
                .get(key)
                .cloned()
                .ok_or_else(|| format!("unknown target ref @{key}; call find first"))?
        } else {
            let desc = caps
                .name("dq")
                .or_else(|| caps.name("sq"))
                .map(|m| m.as_str())
                .unwrap_or("");
            match_ax(desc, elements, 0.5)
                .ok_or_else(|| format!("target_not_found: no UI element matched @\"{desc}\""))?
        };

        if prefers_element_id
            && first_ref
            && let Some(n) = target.element_id
        {
            out.push_str(&format!("#{n}"));
        } else {
            out.push_str(&format!("{} {}", target.x, target.y));
        }
        resolved.push(target);
        first_ref = false;
        last_end = full.end();
    }

    out.push_str(&line[last_end..]);
    Ok((out, resolved))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn elem(
        n: usize,
        role: &str,
        title: &str,
        x: i64,
        y: i64,
        layer: Option<ElementLayer>,
    ) -> ElementInfo {
        ElementInfo {
            n,
            role: role.to_owned(),
            subrole: None,
            title: Some(title.to_owned()),
            label: None,
            placeholder: None,
            identifier: None,
            value: None,
            x,
            y,
            w: 100,
            h: 32,
            enabled: true,
            layer,
        }
    }

    #[test]
    fn matches_roles_ordinals_layers_and_cjk() {
        let elements = vec![
            elem(1, "AXTextField", "Search", 200, 40, None),
            elem(2, "AXButton", "Send", 600, 500, None),
            elem(3, "AXTab", "Home", 100, 20, None),
            elem(4, "AXTab", "Settings", 220, 20, None),
            elem(5, "AXMenuItem", "Send", 620, 520, Some(ElementLayer::Menu)),
            elem(6, "AXButton", "发送邮件", 700, 500, None),
        ];

        let search = match_ax("the search field", &elements, 0.5).expect("search field");
        assert_eq!(search.element_id, Some(1));

        // Open menu item wins over covered button with the same title.
        let send = match_ax("Send", &elements, 0.5).expect("send");
        assert_eq!(send.element_id, Some(5));

        // Ordinal picks second tab visually left-to-right.
        let second_tab = match_ax("second tab", &elements, 0.5).expect("second tab");
        assert_eq!(second_tab.element_id, Some(4));

        // CJK UI labels match directly.
        let cjk = match_ax("发送", &elements, 0.5).expect("cjk send");
        assert_eq!(cjk.element_id, Some(6));
    }

    #[test]
    fn expands_semantic_refs_to_element_ids_and_coordinates() {
        let elements = vec![
            elem(3, "AXButton", "Export PDF", 300, 200, None),
            elem(7, "AXTextField", "Address", 100, 60, None),
        ];
        let refs = HashMap::new();

        let (line1, r1) = expand_semantic_refs("click @\"Export PDF\"", &elements, &refs).unwrap();
        assert_eq!(line1, "click #3");
        assert_eq!(r1.len(), 1);

        let (line2, _) =
            expand_semantic_refs("type @\"Address field\" \"https://x.ai\"", &elements, &refs)
                .unwrap();
        assert_eq!(line2, "type #7 \"https://x.ai\"");

        let (line3, _) = expand_semantic_refs("arrow 40 40 @\"Export\"", &elements, &refs).unwrap();
        assert_eq!(line3, "arrow 40 40 350 216");
    }

    #[test]
    fn expands_saved_find_ref() {
        let mut refs = HashMap::new();
        refs.insert(
            "t1".to_owned(),
            ResolvedTarget {
                element_id: Some(9),
                x: 420,
                y: 180,
                label: "Button 'Apply'".to_owned(),
                role: "AXButton".to_owned(),
                via: "ax".to_owned(),
                score: 0.95,
                ms: 0.3,
            },
        );
        let (line, _) = expand_semantic_refs("click @t1", &[], &refs).unwrap();
        assert_eq!(line, "click #9");
    }
}
