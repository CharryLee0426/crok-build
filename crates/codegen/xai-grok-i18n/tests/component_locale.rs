//! Component tests for the public translation helpers, driven through the process-wide locale
//! the way the TUI uses them: set a locale, then draw text with `t`, `tr`, `tl` and friends.

use std::sync::{Mutex, MutexGuard, PoisonError};

use xai_grok_i18n::{
    ALL_LOCALES, Locale, category_label, choice_description_of, choice_label, choice_label_of,
    current_locale, fill, locale_code, lookup_in, sentence_gap, set_locale, settings_description,
    settings_description_of, settings_label, settings_label_of, t, t_or, tl, tl_parts, tlf, tlm,
    tr, translation_of,
};

/// Tests in this binary share the process-wide locale; each holds this while it uses it.
static LOCALE: Mutex<()> = Mutex::new(());

/// Hold the global locale and set it to `locale`.
fn in_locale(locale: Locale) -> MutexGuard<'static, ()> {
    let guard = LOCALE.lock().unwrap_or_else(PoisonError::into_inner);
    set_locale(locale);
    guard
}

/// Switch while already holding the lock.
fn switch(_held: &MutexGuard<'static, ()>, locale: Locale) {
    set_locale(locale);
}

/// The locale set is the one read back, by value and by code.
#[test]
fn the_global_locale_reads_back() {
    let guard = in_locale(Locale::En);
    for &locale in ALL_LOCALES {
        switch(&guard, locale);
        assert_eq!(current_locale(), locale);
        assert_eq!(locale_code(), locale.code());
    }
    switch(&guard, Locale::En);
}

/// `t` follows the locale, `t` of an unknown key is empty, and `t_or` gives the caller's text
/// instead.
#[test]
fn named_keys_follow_the_locale() {
    let guard = in_locale(Locale::En);
    let expected = [
        (Locale::En, "Cancel"),
        (
            Locale::ZhHans,
            lookup_in(Locale::ZhHans, "common.cancel").unwrap(),
        ),
        (Locale::Ja, lookup_in(Locale::Ja, "common.cancel").unwrap()),
        (Locale::Es, lookup_in(Locale::Es, "common.cancel").unwrap()),
        (Locale::Fr, "Annuler"),
        (Locale::De, "Abbrechen"),
    ];
    for (locale, text) in expected {
        switch(&guard, locale);
        assert_eq!(t("common.cancel"), text, "{locale:?}");
        assert_eq!(t_or("common.cancel", "fallback"), text, "{locale:?}");
        assert_eq!(t("zz.no.such.key"), "", "{locale:?}");
        assert_eq!(t_or("zz.no.such.key", "fallback"), "fallback", "{locale:?}");
    }
    switch(&guard, Locale::En);
}

/// `tr` translates only the English wording the catalog has for the key; when the caller's
/// wording has moved on, the caller's English is shown in every locale.
#[test]
fn tr_applies_to_one_wording() {
    let guard = in_locale(Locale::De);
    assert_eq!(
        tr("setting.compact_mode.label", "Compact mode"),
        "Kompaktmodus"
    );
    assert_eq!(
        translation_of("setting.compact_mode.label", "Compact mode"),
        Some("Kompaktmodus")
    );
    assert_eq!(
        tr("setting.compact_mode.label", "Compact layout"),
        "Compact layout"
    );
    assert_eq!(
        translation_of("setting.compact_mode.label", "Compact layout"),
        None
    );
    assert_eq!(tr("zz.no.such.key", "As written"), "As written");
    switch(&guard, Locale::En);
    assert_eq!(
        tr("setting.compact_mode.label", "Compact mode"),
        "Compact mode"
    );
    assert_eq!(
        translation_of("setting.compact_mode.label", "Compact mode"),
        Some("Compact mode")
    );
}

/// Text that is its own key: English shows as written (entry or not), other locales show the
/// entry, and text with no entry shows as written everywhere.
#[test]
fn text_keys_translate_where_drawn() {
    let guard = in_locale(Locale::En);
    assert_eq!(tl("All done."), "All done.");
    switch(&guard, Locale::ZhHans);
    assert_eq!(tl("All done."), "全部完成。");
    switch(&guard, Locale::Fr);
    assert_eq!(tl("All done."), "Tout est terminé.");
    for &locale in ALL_LOCALES {
        switch(&guard, locale);
        assert_eq!(tl("zz text with no entry zz"), "zz text with no entry zz");
    }
    switch(&guard, Locale::En);
}

/// A table marked with `tlm` is built once and follows a later language change when drawn.
#[test]
fn marked_tables_follow_a_language_change() {
    const ROWS: &[&str] = &[tlm("All done."), tlm("Any key closes help.")];
    let guard = in_locale(Locale::En);
    let draw = || ROWS.iter().map(|row| tl(row)).collect::<Vec<_>>();
    assert_eq!(draw(), ["All done.", "Any key closes help."]);
    switch(&guard, Locale::De);
    assert_eq!(
        draw(),
        ["Alles erledigt.", "Beliebige Taste schließt die Hilfe."]
    );
    switch(&guard, Locale::En);
    assert_eq!(draw(), ["All done.", "Any key closes help."]);
}

/// Each language places a sentence's placeholder where its word order needs it.
#[test]
fn placeholders_follow_word_order() {
    let guard = in_locale(Locale::En);
    let worked = || tlf("Worked for {time}", &[("time", &"5m")]);
    assert_eq!(worked(), "Worked for 5m");
    switch(&guard, Locale::De);
    assert_eq!(worked(), "5m lang gearbeitet");
    switch(&guard, Locale::Ja);
    assert_eq!(worked(), "作業時間 5m");
    // Text with no entry is still filled.
    assert_eq!(tlf("zz {n} items zz", &[("n", &3)]), "zz 3 items zz");
    switch(&guard, Locale::En);
}

/// The parts around a value drawn separately come from the current locale's sentence.
#[test]
fn parts_around_a_value() {
    let guard = in_locale(Locale::En);
    assert_eq!(tl_parts("(current: {value})", "value"), ("(current: ", ")"));
    switch(&guard, Locale::Fr);
    assert_eq!(tl_parts("(current: {value})", "value"), ("(actuel : ", ")"));
    switch(&guard, Locale::ZhHans);
    assert_eq!(tl_parts("(current: {value})", "value"), ("(当前：", ")"));
    // Asking for a placeholder the sentence does not have gives it all as `before`.
    assert_eq!(
        tl_parts("(current: {value})", "time"),
        ("(当前：{value})", "")
    );
    switch(&guard, Locale::En);
}

/// Sentences drawn one after another are joined without a space in Chinese and Japanese.
#[test]
fn sentences_join_per_language() {
    let guard = in_locale(Locale::En);
    let join = || {
        format!(
            "{}{}{}",
            tl("All done."),
            sentence_gap(),
            tl("Any key closes help.")
        )
    };
    assert_eq!(join(), "All done. Any key closes help.");
    switch(&guard, Locale::Ja);
    assert_eq!(join(), "すべて完了しました。任意のキーでヘルプを閉じます。");
    switch(&guard, Locale::ZhHans);
    assert_eq!(join(), "全部完成。按任意键关闭帮助。");
    for locale in [Locale::Es, Locale::Fr, Locale::De] {
        switch(&guard, locale);
        assert_eq!(sentence_gap(), " ", "{locale:?}");
    }
    switch(&guard, Locale::En);
}

/// Settings labels and descriptions by setting key, and the wording-checked variants.
#[test]
fn settings_text_per_locale() {
    let guard = in_locale(Locale::En);
    assert_eq!(settings_label("compact_mode"), Some("Compact mode"));
    assert!(settings_description("compact_mode").is_some_and(|d| d.starts_with("Reduce padding")));
    assert_eq!(settings_label("zz_no_such_setting"), None);
    assert_eq!(settings_description("zz_no_such_setting"), None);
    switch(&guard, Locale::Es);
    assert_eq!(settings_label("compact_mode"), Some("Modo compacto"));
    assert_eq!(
        settings_label_of("compact_mode", "Compact mode"),
        Some("Modo compacto")
    );
    assert_eq!(settings_label_of("compact_mode", "Dense mode"), None);
    let english = lookup_in(Locale::En, "setting.compact_mode.description").unwrap();
    assert_eq!(
        settings_description_of("compact_mode", english),
        lookup_in(Locale::Es, "setting.compact_mode.description")
    );
    assert_eq!(
        settings_description_of("compact_mode", "Something else."),
        None
    );
    switch(&guard, Locale::En);
}

/// Every settings category has a label in every locale; the ids are fixed and an unknown id
/// has none.
#[test]
fn category_labels_per_locale() {
    const IDS: [&str; 8] = [
        "appearance",
        "mouse",
        "editor",
        "agent",
        "privacy",
        "models",
        "session",
        "advanced",
    ];
    let guard = in_locale(Locale::En);
    for &locale in ALL_LOCALES {
        switch(&guard, locale);
        let labels: Vec<&str> = IDS
            .iter()
            .map(|id| category_label(id).unwrap_or_else(|| panic!("{id} in {locale:?}")))
            .collect();
        let mut distinct = labels.clone();
        distinct.sort_unstable();
        distinct.dedup();
        assert_eq!(distinct.len(), IDS.len(), "{locale:?}: {labels:?}");
        assert_eq!(category_label("zz_none"), None);
    }
    switch(&guard, Locale::Fr);
    assert_eq!(category_label("privacy"), Some("Confidentialité"));
    switch(&guard, Locale::En);
}

/// Choice names and the lines under them, by setting group and canonical value.
#[test]
fn choice_text_per_locale() {
    let guard = in_locale(Locale::Ja);
    assert_eq!(choice_label("permission_mode", "ask"), Some("確認"));
    assert_eq!(
        choice_label_of("permission_mode", "ask", "Ask"),
        Some("確認")
    );
    assert_eq!(choice_label_of("permission_mode", "ask", "Ask me"), None);
    assert_eq!(choice_label("permission_mode", "zz"), None);
    assert_eq!(
        choice_description_of("ui_language", "ja", "Japanese."),
        Some("日本語。")
    );
    assert_eq!(choice_description_of("ui_language", "ja", "Japanese"), None);
    switch(&guard, Locale::En);
    assert_eq!(choice_label("permission_mode", "ask"), Some("Ask"));
}

/// `fill` needs no locale and is the same whatever the global one is.
#[test]
fn fill_is_locale_independent() {
    let guard = in_locale(Locale::Ja);
    assert_eq!(fill("{a}-{b}", &[("a", &1), ("b", &"x")]), "1-x");
    switch(&guard, Locale::En);
    assert_eq!(fill("{a}-{b}", &[("a", &1), ("b", &"x")]), "1-x");
}
