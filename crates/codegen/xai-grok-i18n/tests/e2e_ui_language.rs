//! End-to-end: the interface-language setting as a user meets it. The picker lists the
//! supported languages, the choice is saved in canonical form, the saved value is resolved at
//! start-up and installed as the global locale, and the settings screen then reads in it.

use std::sync::{Mutex, MutexGuard, PoisonError};

use xai_grok_i18n::{
    ALL_LOCALES, Locale, SUPPORTED_LOCALES, canonical_ui_language, category_label,
    choice_description_of, choice_label, current_locale, from_system, lookup_in, parse_locale,
    resolve_locale, set_locale, settings_description, settings_label, tl,
};

static LOCALE: Mutex<()> = Mutex::new(());

fn hold_locale() -> MutexGuard<'static, ()> {
    LOCALE.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What a start-up does with a saved preference: resolve it and install it.
fn start_up(saved: &str) -> Locale {
    let locale = resolve_locale(Some(saved));
    set_locale(locale);
    locale
}

/// One row of the language picker as drawn: the choice's name and the line under it.
fn picker_rows() -> Vec<(String, String)> {
    SUPPORTED_LOCALES
        .iter()
        .map(|(code, _)| {
            let name = choice_label("ui_language", code).unwrap_or_else(|| panic!("{code}"));
            let line = lookup_in(
                Locale::En,
                &format!("choice.ui_language.{code}.description"),
            )
            .and_then(|en| choice_description_of("ui_language", code, en))
            .unwrap_or_else(|| panic!("{code} description"));
            (name.to_owned(), line.to_owned())
        })
        .collect()
}

/// Picking each language saves its canonical code, and the next start-up shows the settings
/// screen in that language: the setting's own label, every category and the picker itself.
#[test]
fn picking_a_language_localizes_the_settings_screen() {
    let _guard = hold_locale();
    let expected_label = [
        (Locale::En, "Interface language"),
        (Locale::ZhHans, "界面语言"),
        (Locale::Ja, "インターフェース言語"),
        (Locale::Es, "Idioma de interfaz"),
        (Locale::Fr, "Langue d'interface"),
        (Locale::De, "Oberflächensprache"),
    ];
    for (code, english_name) in SUPPORTED_LOCALES.iter().skip(1) {
        let saved = canonical_ui_language(Some(code));
        assert_eq!(saved, *code, "{english_name}");
        let locale = start_up(saved);
        assert_eq!(locale.code(), saved);
        assert_eq!(current_locale(), locale);

        let label = expected_label
            .iter()
            .find(|(l, _)| *l == locale)
            .map(|(_, s)| *s);
        assert_eq!(settings_label("ui_language"), label, "{english_name}");
        assert!(settings_description("ui_language").is_some());
        for id in [
            "appearance",
            "mouse",
            "editor",
            "agent",
            "privacy",
            "models",
            "session",
        ] {
            assert_eq!(
                category_label(id),
                lookup_in(locale, &format!("category.{id}"))
            );
        }
        // The picker's lines under each language are in the interface language.
        let rows = picker_rows();
        assert_eq!(rows.len(), SUPPORTED_LOCALES.len());
        let auto_line = lookup_in(locale, "choice.ui_language.auto.description").unwrap();
        assert_eq!(rows[0].1, auto_line);
    }
    set_locale(Locale::En);
}

/// Language names in the picker are endonyms: the same in every interface language, so a
/// user who cannot read the current one can still find their own. "System" is translated.
#[test]
fn language_names_read_the_same_in_every_language() {
    let _guard = hold_locale();
    set_locale(Locale::En);
    let english = picker_rows();
    for &locale in ALL_LOCALES {
        set_locale(locale);
        let rows = picker_rows();
        for (i, (code, _)) in SUPPORTED_LOCALES.iter().enumerate().skip(1) {
            assert_eq!(rows[i].0, english[i].0, "{code} in {locale:?}");
        }
    }
    set_locale(Locale::ZhHans);
    assert_eq!(picker_rows()[0].0, "跟随系统");
    assert_eq!(picker_rows()[3].0, "日本語");
    set_locale(Locale::En);
}

/// Values written by hand or by older versions resolve to the same language as the canonical
/// code, and anything unrecognised is saved as "auto" and follows the system.
#[test]
fn hand_written_values_resolve_like_the_picker() {
    let _guard = hold_locale();
    for (raw, canonical) in [
        ("EN", "en"),
        ("zh", "zh-Hans"),
        ("zh_CN", "zh-Hans"),
        ("zh-TW", "zh-Hans"),
        ("JA", "ja"),
        ("Es", "es"),
        ("fr", "fr"),
        ("DE", "de"),
    ] {
        assert_eq!(canonical_ui_language(Some(raw)), canonical, "{raw}");
        assert_eq!(start_up(raw), start_up(canonical), "{raw}");
        assert_eq!(parse_locale(raw).map(Locale::code), Some(canonical));
    }
    for raw in ["", "auto", "AUTO", "klingon", "en-US"] {
        let saved = canonical_ui_language(Some(raw));
        assert_eq!(saved, "auto", "{raw}");
        assert_eq!(start_up(saved), from_system(), "{raw}");
    }
    assert_eq!(canonical_ui_language(None), "auto");
    assert_eq!(resolve_locale(None), from_system());
    set_locale(Locale::En);
}

/// Switching language at runtime changes what is drawn next, and switching back restores it:
/// nothing is cached in the old language.
#[test]
fn switching_back_and_forth() {
    let _guard = hold_locale();
    let before = start_up("en");
    assert_eq!(before, Locale::En);
    let english = (tl("All done."), settings_label("ui_language"));
    start_up("fr");
    assert_eq!(tl("All done."), "Tout est terminé.");
    assert_eq!(settings_label("ui_language"), Some("Langue d'interface"));
    start_up("en");
    assert_eq!((tl("All done."), settings_label("ui_language")), english);
}
