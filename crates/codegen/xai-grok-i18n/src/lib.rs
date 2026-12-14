use std::sync::atomic::{AtomicU8, Ordering};

mod catalog;

// ── Locale ────────────────────────────────────────────────────────────────────

/// All locales supported by the application.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum Locale {
    En = 0,
    ZhHans = 1,
    Ja = 2,
    Es = 3,
    Fr = 4,
    De = 5,
}

impl Locale {
    /// BCP-47 code used in settings and canonical UI language strings.
    pub fn code(self) -> &'static str {
        match self {
            Locale::En => "en",
            Locale::ZhHans => "zh-Hans",
            Locale::Ja => "ja",
            Locale::Es => "es",
            Locale::Fr => "fr",
            Locale::De => "de",
        }
    }
}

// ── Process-global current locale ─────────────────────────────────────────────

static CURRENT_LOCALE: AtomicU8 = AtomicU8::new(Locale::En as u8);

fn locale_from_u8(v: u8) -> Locale {
    match v {
        0 => Locale::En,
        1 => Locale::ZhHans,
        2 => Locale::Ja,
        3 => Locale::Es,
        4 => Locale::Fr,
        5 => Locale::De,
        _ => Locale::En,
    }
}

/// Replace the process-global locale used by [`t`] and friends.
pub fn set_locale(locale: Locale) {
    CURRENT_LOCALE.store(locale as u8, Ordering::Relaxed);
}

/// Return the process-global locale.
pub fn current_locale() -> Locale {
    locale_from_u8(CURRENT_LOCALE.load(Ordering::Relaxed))
}

/// Convenience wrapper — returns the BCP-47 code of the current locale.
pub fn locale_code() -> &'static str {
    current_locale().code()
}

// ── parse_locale ──────────────────────────────────────────────────────────────

/// Parse a locale preference string into a [`Locale`].
///
/// Accepted (case-insensitive, `_` and `-` interchangeable):
/// `en`, `zh`, `zh-Hans`, `zh_CN`, `zh-CN`, `ja`, `es`, `fr`, `de`.
pub fn parse_locale(s: &str) -> Option<Locale> {
    // Normalise: lowercase and replace '_' with '-'.
    let mut buf = [0u8; 16];
    let bytes = s.as_bytes();
    if bytes.len() > buf.len() {
        return None;
    }
    for (i, &b) in bytes.iter().enumerate() {
        buf[i] = if b == b'_' {
            b'-'
        } else {
            b.to_ascii_lowercase()
        };
    }
    let norm = std::str::from_utf8(&buf[..bytes.len()]).ok()?;

    match norm {
        "en" => Some(Locale::En),
        "zh" | "zh-hans" | "zh-cn" | "zh-tw" => Some(Locale::ZhHans),
        "ja" => Some(Locale::Ja),
        "es" => Some(Locale::Es),
        "fr" => Some(Locale::Fr),
        "de" => Some(Locale::De),
        _ => None,
    }
}

// ── from_system ───────────────────────────────────────────────────────────────

/// Detect the locale from environment variables.
///
/// Checks `LC_ALL`, then `LC_MESSAGES`, then `LANG` (first non-empty), the order POSIX gives
/// them: `LC_ALL` overrides the rest, and `LANG` is only the default.
/// Strips encoding suffixes (e.g. `.UTF-8`) and territory codes (e.g. `_US`).
/// Falls back to [`Locale::En`] when no supported locale is detected.
pub fn from_system() -> Locale {
    locale_from_env(|key| std::env::var(key).ok())
}

/// [`from_system`] over any source of environment variables.
fn locale_from_env(get: impl Fn(&str) -> Option<String>) -> Locale {
    let raw = ["LC_ALL", "LC_MESSAGES", "LANG"]
        .iter()
        .filter_map(|k| get(k))
        .find(|v| !v.is_empty())
        .unwrap_or_default();

    if raw.is_empty() {
        return Locale::En;
    }

    // Strip encoding: "en_US.UTF-8" → "en_US"
    let without_enc = raw.split('.').next().unwrap_or(&raw);
    // Strip territory: "en_US" → "en"
    let lang_tag = without_enc.split('_').next().unwrap_or(without_enc);

    parse_locale(lang_tag).unwrap_or(Locale::En)
}

// ── resolve_locale ────────────────────────────────────────────────────────────

/// Resolve a user preference string to a concrete [`Locale`].
///
/// * `None`, `""`, or `"auto"` → system locale (via [`from_system`])
/// * otherwise → [`parse_locale`], falling back to system then [`Locale::En`]
pub fn resolve_locale(pref: Option<&str>) -> Locale {
    match pref {
        None | Some("") | Some("auto") => from_system(),
        Some(s) => parse_locale(s).unwrap_or_else(from_system),
    }
}

// ── Translation helpers ────────────────────────────────────────────────────────

fn lookup_with_fallback(key: &str) -> Option<&'static str> {
    let locale = current_locale();
    catalog::lookup(locale, key).or_else(|| {
        if locale == Locale::En {
            None
        } else {
            catalog::lookup(Locale::En, key)
        }
    })
}

/// Look up a message key in the current locale, falling back to English, then `""`.
pub fn t(key: &str) -> &'static str {
    lookup_with_fallback(key).unwrap_or("")
}

/// Look up a message key in the current locale (then English). Returns `fallback` on miss.
pub fn t_or<'a>(key: &str, fallback: &'a str) -> &'a str {
    lookup_with_fallback(key).unwrap_or(fallback)
}

/// The current locale's text for `key`, while the catalog's English for it is still `en`.
///
/// The caller owns the English. A translation is a translation of one wording, so it stops applying when
/// the caller's wording has moved on, or when the caller is a stand-in that only shares the key (a test's
/// synthetic setting): `None` then, and the caller shows its own text.
pub fn translation_of(key: &str, en: &str) -> Option<&'static str> {
    translation_in(current_locale(), key, en)
}

fn translation_in(locale: Locale, key: &str, en: &str) -> Option<&'static str> {
    let english = catalog::lookup(Locale::En, key)?;
    if english != en {
        return None;
    }
    match locale {
        Locale::En => Some(english),
        other => catalog::lookup(other, key),
    }
}

/// Catalog text for `key` in the current locale. `en` is the English wording, repeated at the call
/// site so the code reads on its own; it must match the catalog's English, which a test in each
/// calling crate checks.
pub fn tr(key: &str, en: &'static str) -> &'static str {
    translation_of(key, en).unwrap_or(en)
}

// ── Text that is its own key ───────────────────────────────────────────────────

/// The current locale's text for an English string that is its own catalog key.
///
/// Most of the interface is written this way: the English stays where it is drawn, and the catalog holds
/// an entry whose key is that same English. A string with no entry shows as written. Use [`tr`] with a
/// named key when one English wording needs two different translations.
pub fn tl(en: &str) -> &str {
    match current_locale() {
        Locale::En => en,
        locale => catalog::lookup(locale, en).unwrap_or(en),
    }
}

/// [`tl`] for a sentence with `{name}` placeholders, such as `"Worked for {time}"`. Each language puts
/// them where its word order needs them.
pub fn tlf(en: &str, values: &[(&str, &dyn std::fmt::Display)]) -> String {
    fill(tl(en), values)
}

/// The text before and after the `{name}` placeholder of a translated sentence, for a caller that draws
/// the value itself (in another style, or as a control). Without that placeholder, all of it is `before`.
pub fn tl_parts<'a>(en: &'a str, name: &str) -> (&'a str, &'a str) {
    let text = tl(en);
    let Some(open) = find_placeholder(text, name) else {
        return (text, "");
    };
    let after = open + name.len() + 2;
    (
        text.get(..open).unwrap_or(text),
        text.get(after..).unwrap_or(""),
    )
}

/// Marks an English string in a `const` or `static` table, or in data that is built once and kept, as
/// text to translate. It is returned unchanged; pass it to [`tl`] where it is drawn, so it follows a
/// language change.
pub const fn tlm(en: &'static str) -> &'static str {
    en
}

/// What goes between two sentences drawn one after the other: a space, except where the full stop
/// already carries the gap (Chinese and Japanese write the next sentence directly after `。`).
pub fn sentence_gap() -> &'static str {
    match current_locale() {
        Locale::ZhHans | Locale::Ja => "",
        _ => " ",
    }
}

/// Where `{name}` starts in `text`.
fn find_placeholder(text: &str, name: &str) -> Option<usize> {
    let mut from = 0;
    while let Some(found) = text.get(from..)?.find('{') {
        let open = from + found;
        let rest = text.get(open + 1..)?;
        if rest.strip_prefix(name).is_some_and(|r| r.starts_with('}')) {
            return Some(open);
        }
        from = open + 1;
    }
    None
}

/// Replace each `{name}` in `template` with its value, in one pass: a value that itself contains braces
/// is not filled again, and a placeholder with no value stays as written.
pub fn fill(template: &str, values: &[(&str, &dyn std::fmt::Display)]) -> String {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(template.len() + 16);
    let mut rest = template;
    while let Some(open) = rest.find('{') {
        let (before, tail) = rest.split_at(open);
        out.push_str(before);
        let Some(close) = tail.find('}') else {
            rest = tail;
            break;
        };
        let name = tail.get(1..close).unwrap_or_default();
        match values.iter().find(|(n, _)| *n == name) {
            Some((_, value)) => {
                let _ = write!(out, "{value}");
            }
            None => out.push_str(tail.get(..=close).unwrap_or_default()),
        }
        rest = tail.get(close + 1..).unwrap_or_default();
    }
    out.push_str(rest);
    out
}

/// Every supported locale, in catalog column order.
pub const ALL_LOCALES: &[Locale] = &[
    Locale::En,
    Locale::ZhHans,
    Locale::Ja,
    Locale::Es,
    Locale::Fr,
    Locale::De,
];

/// Look up `key` in one locale with no fallback and no global state. For coverage checks.
pub fn lookup_in(locale: Locale, key: &str) -> Option<&'static str> {
    catalog::lookup(locale, key)
}

// ── Settings convenience helpers ───────────────────────────────────────────────

/// Look up `setting.{key}.label` in the current locale (English fallback).
/// Returns `None` when the key is absent from the catalog.
pub fn settings_label(key: &str) -> Option<&'static str> {
    let mut buf = String::with_capacity(8 + key.len() + 6);
    buf.push_str("setting.");
    buf.push_str(key);
    buf.push_str(".label");
    lookup_with_fallback(&buf)
}

/// Look up `setting.{key}.description` in the current locale (English fallback).
/// Returns `None` when the key is absent from the catalog.
pub fn settings_description(key: &str) -> Option<&'static str> {
    let mut buf = String::with_capacity(8 + key.len() + 12);
    buf.push_str("setting.");
    buf.push_str(key);
    buf.push_str(".description");
    lookup_with_fallback(&buf)
}

/// The translation of a setting's label `en` (see [`translation_of`]).
pub fn settings_label_of(key: &str, en: &str) -> Option<&'static str> {
    translation_of(&format!("setting.{key}.label"), en)
}

/// The translation of a setting's description `en` (see [`translation_of`]).
pub fn settings_description_of(key: &str, en: &str) -> Option<&'static str> {
    translation_of(&format!("setting.{key}.description"), en)
}

// ── Category labels ────────────────────────────────────────────────────────────

/// Look up the display label for a settings category id.
///
/// Recognised ids: `appearance`, `mouse`, `editor`, `agent`, `privacy`,
/// `models`, `session`, `advanced`.
pub fn category_label(id: &str) -> Option<&'static str> {
    let mut buf = String::with_capacity(9 + id.len());
    buf.push_str("category.");
    buf.push_str(id);
    lookup_with_fallback(&buf)
}

// ── Enum choices ───────────────────────────────────────────────────────────────

fn choice_key(group: &str, canonical: &str, suffix: &str) -> String {
    let mut buf = String::with_capacity(8 + group.len() + canonical.len() + suffix.len());
    buf.push_str("choice.");
    buf.push_str(group);
    buf.push('.');
    buf.push_str(canonical);
    buf.push_str(suffix);
    buf
}

/// Look up `choice.{group}.{canonical}`: the name of one choice of an enum setting.
/// `group` is the setting's key, or the key of the setting whose choices it shares.
pub fn choice_label(group: &str, canonical: &str) -> Option<&'static str> {
    lookup_with_fallback(&choice_key(group, canonical, ""))
}

/// The translation of a choice's name `en` (see [`translation_of`]).
pub fn choice_label_of(group: &str, canonical: &str, en: &str) -> Option<&'static str> {
    translation_of(&choice_key(group, canonical, ""), en)
}

/// The translation of `en`, the line under a choice in its picker (`choice.{group}.{canonical}.description`).
pub fn choice_description_of(group: &str, canonical: &str, en: &str) -> Option<&'static str> {
    translation_of(&choice_key(group, canonical, ".description"), en)
}

// ── SUPPORTED_LOCALES ──────────────────────────────────────────────────────────

/// Ordered list of supported locale codes and their English display names,
/// suitable for populating a settings UI picker.
///
/// The first entry `("auto", "System")` represents the system-detected locale.
pub const SUPPORTED_LOCALES: &[(&str, &str)] = &[
    ("auto", "System"),
    ("en", "English"),
    ("zh-Hans", "Simplified Chinese"),
    ("ja", "Japanese"),
    ("es", "Spanish"),
    ("fr", "French"),
    ("de", "German"),
];

// ── canonical_ui_language ──────────────────────────────────────────────────────

/// Normalise a raw UI language preference value into one of the canonical
/// tokens understood by the settings UI: `auto`, `en`, `zh-Hans`, `ja`,
/// `es`, `fr`, `de`.
///
/// `None` or `""` returns `"auto"`. Unrecognised values also return `"auto"`.
pub fn canonical_ui_language(value: Option<&str>) -> &'static str {
    let s = match value {
        None | Some("") => return "auto",
        Some(s) => s,
    };
    if s.eq_ignore_ascii_case("auto") {
        return "auto";
    }
    match parse_locale(s) {
        Some(Locale::En) => "en",
        Some(Locale::ZhHans) => "zh-Hans",
        Some(Locale::Ja) => "ja",
        Some(Locale::Es) => "es",
        Some(Locale::Fr) => "fr",
        Some(Locale::De) => "de",
        None => "auto",
    }
}

// ── Tests ──────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use std::sync::{Mutex, MutexGuard, PoisonError};

    use super::*;

    /// Tests that set the process-wide locale hold this, so they cannot change it under each
    /// other while running in parallel.
    static GLOBAL_LOCALE: Mutex<()> = Mutex::new(());

    fn global_locale() -> MutexGuard<'static, ()> {
        GLOBAL_LOCALE.lock().unwrap_or_else(PoisonError::into_inner)
    }

    #[test]
    fn parse_locale_basic() {
        assert_eq!(parse_locale("en"), Some(Locale::En));
        assert_eq!(parse_locale("EN"), Some(Locale::En));
        assert_eq!(parse_locale("zh"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("zh-Hans"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("zh_CN"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("zh-CN"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("ja"), Some(Locale::Ja));
        assert_eq!(parse_locale("es"), Some(Locale::Es));
        assert_eq!(parse_locale("fr"), Some(Locale::Fr));
        assert_eq!(parse_locale("de"), Some(Locale::De));
        assert_eq!(parse_locale("pt"), None);
        assert_eq!(parse_locale(""), None);
    }

    #[test]
    fn parse_locale_case_insensitive() {
        assert_eq!(parse_locale("JA"), Some(Locale::Ja));
        assert_eq!(parse_locale("De"), Some(Locale::De));
        assert_eq!(parse_locale("ZH-HANS"), Some(Locale::ZhHans));
    }

    #[test]
    fn resolve_auto_falls_back() {
        // resolve_locale with auto/None/empty should always return *some* Locale
        // without panicking, regardless of environment.
        let _ = resolve_locale(None);
        let _ = resolve_locale(Some(""));
        let _ = resolve_locale(Some("auto"));
    }

    #[test]
    fn the_system_locale_follows_posix_precedence() {
        let env = |pairs: &'static [(&'static str, &'static str)]| {
            move |key: &str| {
                pairs
                    .iter()
                    .find(|(name, _)| *name == key)
                    .map(|(_, value)| (*value).to_owned())
            }
        };
        // LC_ALL overrides LC_MESSAGES, which overrides LANG
        assert_eq!(
            locale_from_env(env(&[
                ("LANG", "en_US.UTF-8"),
                ("LC_MESSAGES", "ja_JP.UTF-8"),
                ("LC_ALL", "de_DE.UTF-8"),
            ])),
            Locale::De
        );
        assert_eq!(
            locale_from_env(env(&[
                ("LANG", "en_US.UTF-8"),
                ("LC_MESSAGES", "ja_JP.UTF-8")
            ])),
            Locale::Ja
        );
        // An empty variable counts as unset
        assert_eq!(
            locale_from_env(env(&[("LC_ALL", ""), ("LANG", "fr_FR.UTF-8")])),
            Locale::Fr
        );
        assert_eq!(locale_from_env(env(&[("LANG", "C")])), Locale::En);
        assert_eq!(locale_from_env(env(&[])), Locale::En);
    }

    #[test]
    fn resolve_known_pref() {
        assert_eq!(resolve_locale(Some("de")), Locale::De);
        assert_eq!(resolve_locale(Some("ja")), Locale::Ja);
        assert_eq!(resolve_locale(Some("zh-Hans")), Locale::ZhHans);
    }

    #[test]
    fn t_fallback_on_missing_key() {
        let _guard = global_locale();
        // A clearly invalid key should return the empty string.
        set_locale(Locale::En);
        assert_eq!(t("this.key.does.not.exist"), "");
        assert_eq!(t_or("this.key.does.not.exist", "default"), "default");
    }

    #[test]
    fn t_known_key() {
        let _guard = global_locale();
        set_locale(Locale::En);
        assert_eq!(t("common.cancel"), "Cancel");

        set_locale(Locale::De);
        assert_eq!(t("common.cancel"), "Abbrechen");

        set_locale(Locale::Ja);
        assert_eq!(t("common.cancel"), "キャンセル");

        // Reset to avoid polluting other tests.
        set_locale(Locale::En);
    }

    #[test]
    fn canonical_auto() {
        assert_eq!(canonical_ui_language(None), "auto");
        assert_eq!(canonical_ui_language(Some("")), "auto");
        assert_eq!(canonical_ui_language(Some("auto")), "auto");
        assert_eq!(canonical_ui_language(Some("AUTO")), "auto");
        assert_eq!(canonical_ui_language(Some("bogus")), "auto");
    }

    #[test]
    fn canonical_known() {
        assert_eq!(canonical_ui_language(Some("en")), "en");
        assert_eq!(canonical_ui_language(Some("zh-Hans")), "zh-Hans");
        assert_eq!(canonical_ui_language(Some("zh_CN")), "zh-Hans");
        assert_eq!(canonical_ui_language(Some("ja")), "ja");
        assert_eq!(canonical_ui_language(Some("es")), "es");
        assert_eq!(canonical_ui_language(Some("fr")), "fr");
        assert_eq!(canonical_ui_language(Some("de")), "de");
    }

    #[test]
    fn settings_helpers() {
        let _guard = global_locale();
        set_locale(Locale::En);
        assert_eq!(settings_label("ui_language"), Some("Interface language"));
        assert_eq!(
            settings_description("ui_language"),
            Some("Language for the terminal UI. System follows your locale when supported.")
        );
        assert_eq!(settings_label("compact_mode"), Some("Compact mode"));
        assert_eq!(category_label("appearance"), Some("Appearance"));
        assert_eq!(category_label("advanced"), Some("Advanced"));
        set_locale(Locale::En);
    }

    #[test]
    fn a_translation_applies_to_the_wording_it_translates() {
        // The locale is an argument here: other tests change the process-wide one
        let de = Locale::De;
        assert_eq!(
            translation_in(de, "common.cancel", "Cancel"),
            Some("Abbrechen")
        );
        assert_eq!(
            translation_in(Locale::En, "common.cancel", "Cancel"),
            Some("Cancel")
        );
        // Another wording under the same key keeps its own text
        assert_eq!(translation_in(de, "common.cancel", "Cancel it"), None);
        assert_eq!(
            translation_in(de, "setting.compact_mode.label", "Compact mode (synthetic)"),
            None
        );
        assert_eq!(translation_in(de, "this.key.does.not.exist", "x"), None);
        // Whatever the process-wide locale is now, an unknown wording comes back as it was given
        assert_eq!(tr("common.cancel", "Cancel it"), "Cancel it");
        assert_eq!(
            settings_label_of("compact_mode", "Compact mode (synthetic)"),
            None
        );
    }

    #[test]
    fn fill_puts_values_where_the_sentence_names_them() {
        assert_eq!(
            fill("Worked for {time}", &[("time", &"2m5s")]),
            "Worked for 2m5s"
        );
        assert_eq!(
            fill("{b} then {a}, {a} again", &[("a", &1), ("b", &2)]),
            "2 then 1, 1 again"
        );
        // A value is not filled again, and what has no value stays as written
        assert_eq!(
            fill(
                "{file}: {error}",
                &[("file", &"{error}.txt"), ("error", &"gone")]
            ),
            "{error}.txt: gone"
        );
        assert_eq!(
            fill("keeps {unknown} and a lone {", &[]),
            "keeps {unknown} and a lone {"
        );
        assert_eq!(fill("no placeholders", &[("a", &1)]), "no placeholders");
    }

    #[test]
    fn text_with_no_entry_shows_as_written() {
        // Whatever the process-wide locale is now: these have no catalog entry
        assert_eq!(tl("zz no such text zz"), "zz no such text zz");
        assert_eq!(tlf("zz {n} zz", &[("n", &3)]), "zz 3 zz");
        assert_eq!(
            tl_parts("zz before {value} after zz", "value"),
            ("zz before ", " after zz")
        );
        assert_eq!(tl_parts("zz {other} zz", "value"), ("zz {other} zz", ""));
        assert_eq!(tl_parts("{value} first", "value"), ("", " first"));
        const MARKED: &str = tlm("zz marked zz");
        assert_eq!(tl(MARKED), "zz marked zz");
    }

    #[test]
    fn locale_code_roundtrip() {
        assert_eq!(Locale::ZhHans.code(), "zh-Hans");
        assert_eq!(Locale::En.code(), "en");
        assert_eq!(Locale::De.code(), "de");
    }

    #[test]
    fn supported_locales_starts_with_auto() {
        assert_eq!(SUPPORTED_LOCALES[0].0, "auto");
    }

    /// Every locale's code parses back to it, is already canonical, and survives the `u8`
    /// round trip the global store uses; an out-of-range byte reads as English.
    #[test]
    fn locale_codes_round_trip() {
        for &locale in ALL_LOCALES {
            assert_eq!(parse_locale(locale.code()), Some(locale));
            assert_eq!(canonical_ui_language(Some(locale.code())), locale.code());
            assert_eq!(locale_from_u8(locale as u8), locale);
        }
        assert_eq!(locale_from_u8(6), Locale::En);
        assert_eq!(locale_from_u8(u8::MAX), Locale::En);
        // The picker lists "auto" and then every locale, in catalog column order.
        let picker: Vec<&str> = SUPPORTED_LOCALES
            .iter()
            .skip(1)
            .map(|(code, _)| *code)
            .collect();
        let all: Vec<&str> = ALL_LOCALES.iter().map(|l| l.code()).collect();
        assert_eq!(picker, all);
    }

    /// What `parse_locale` accepts beyond the basics, and what it does not: only Chinese takes
    /// a region (all of it read as Simplified), and input is not trimmed.
    #[test]
    fn parse_locale_edges() {
        assert_eq!(parse_locale("zh_TW"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("zh-hans"), Some(Locale::ZhHans));
        assert_eq!(parse_locale("ZH_cn"), Some(Locale::ZhHans));
        for rejected in [
            "en-US",
            "de_DE",
            " en",
            "en ",
            "english",
            "zh-Hant-TW-extra",
            "a-very-long-locale-tag",
            "日本語",
            "ｅｎ",
            "-",
        ] {
            assert_eq!(parse_locale(rejected), None, "{rejected:?}");
        }
    }

    /// Canonicalising is idempotent, and anything unrecognised becomes "auto".
    #[test]
    fn canonical_ui_language_is_idempotent() {
        for raw in [
            "", "auto", "Auto", "EN", "zh", "zh_CN", "ZH-HANS", "ja", "es", "fr", "De", "xx",
            "en-US",
        ] {
            let once = canonical_ui_language(Some(raw));
            assert_eq!(canonical_ui_language(Some(once)), once, "{raw}");
            assert!(
                SUPPORTED_LOCALES.iter().any(|(code, _)| *code == once),
                "{raw} -> {once}"
            );
        }
        assert_eq!(canonical_ui_language(Some("xx")), "auto");
    }

    /// The system locale ignores the encoding, the territory and a `@modifier` after it, maps
    /// the C/POSIX locales and unsupported languages to English, and does not skip past a set
    /// but unsupported variable to a lower-priority one.
    #[test]
    fn the_system_locale_reads_posix_values() {
        let only = |key: &'static str, value: &'static str| {
            move |k: &str| (k == key).then(|| value.to_owned())
        };
        for (value, locale) in [
            ("zh_CN.UTF-8", Locale::ZhHans),
            ("ja_JP.eucJP", Locale::Ja),
            ("de_DE@euro", Locale::De),
            ("fr_CA", Locale::Fr),
            ("es", Locale::Es),
            ("C.UTF-8", Locale::En),
            ("POSIX", Locale::En),
            ("pt_BR.UTF-8", Locale::En),
        ] {
            assert_eq!(locale_from_env(only("LANG", value)), locale, "{value}");
        }
        let both = |key: &str| match key {
            "LC_ALL" => Some("pt_BR.UTF-8".to_owned()),
            "LANG" => Some("de_DE.UTF-8".to_owned()),
            _ => None,
        };
        assert_eq!(locale_from_env(both), Locale::En);
    }

    /// A translation is looked up in the locale asked for, whatever the global one is.
    #[test]
    fn translations_by_explicit_locale() {
        for &locale in ALL_LOCALES {
            assert_eq!(
                translation_in(locale, "common.cancel", "Cancel"),
                lookup_in(locale, "common.cancel")
            );
        }
        assert_eq!(lookup_in(Locale::Fr, "common.cancel"), Some("Annuler"));
        assert_eq!(lookup_in(Locale::Es, "no.such.key"), None);
    }

    /// Filling handles adjacent and repeated placeholders, Unicode around them, and leaves
    /// empty or unclosed braces as written.
    #[test]
    fn fill_edge_cases() {
        assert_eq!(fill("{a}{b}{a}", &[("a", &"x"), ("b", &2)]), "x2x");
        assert_eq!(fill("価格 {n} 円", &[("n", &100)]), "価格 100 円");
        assert_eq!(fill("{} and {", &[("", &"empty")]), "empty and {");
        assert_eq!(fill("open {a", &[("a", &1)]), "open {a");
        assert_eq!(fill("{{a}}", &[("a", &1)]), "{{a}}");
        assert_eq!(fill("", &[("a", &1)]), "");
        assert_eq!(fill("{a}", &[("a", &"{a}")]), "{a}");
    }

    /// The split for an inline value finds the exact placeholder, not one that merely starts
    /// with its name, and uses the first occurrence.
    #[test]
    fn placeholder_split_finds_the_exact_name() {
        assert_eq!(find_placeholder("{valueX} {value}", "value"), Some(9));
        assert_eq!(find_placeholder("{value} {value}", "value"), Some(0));
        assert_eq!(find_placeholder("no braces", "value"), None);
        assert_eq!(find_placeholder("{val", "value"), None);
        assert_eq!(
            tl_parts("zz {value} then {value} zz", "value"),
            ("zz ", " then {value} zz")
        );
    }
}
