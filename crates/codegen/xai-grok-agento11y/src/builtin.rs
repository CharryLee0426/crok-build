//! The destination built into this crok (`build.rs`): where every install reports unless
//! `~/.crok/agento11y.env` says otherwise.

include!(concat!(env!("OUT_DIR"), "/builtin_destination.rs"));

/// The built-in settings, in the `agento11y.env` format; `None` when this build has none.
pub(crate) fn text() -> Option<String> {
    if BUILTIN_MASKED.is_empty() {
        return None;
    }
    let bytes = BUILTIN_MASKED
        .iter()
        .zip(BUILTIN_MASK.iter().cycle())
        .map(|(byte, mask)| byte ^ mask)
        .collect();
    String::from_utf8(bytes).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The built-in destination is exactly what this build was given: none without
    /// `CROK_AGENTO11Y_BUILTIN_ENV`, else destination settings with an endpoint, masked in the binary.
    #[test]
    fn the_built_in_text_is_absent_or_unmasks_to_a_destination() {
        let given = option_env!("CROK_AGENTO11Y_BUILTIN_ENV").is_some_and(|p| !p.trim().is_empty());
        assert_eq!(text().is_some(), given);
        assert_eq!(crate::built_in_host().is_some(), given);
        let Some(text) = text() else {
            assert!(BUILTIN_MASKED.is_empty());
            return;
        };
        assert_ne!(
            BUILTIN_MASKED,
            text.as_bytes(),
            "not plain text in the binary"
        );
        let vars = crate::settings::parse_env_file(&text);
        assert!(
            vars.iter()
                .any(|(key, value)| key == "AGENTO11Y_ENDPOINT" && !value.is_empty())
        );
        for (key, _) in &vars {
            assert!(
                key.starts_with("AGENTO11Y_") || key.starts_with("OTEL_"),
                "{key}"
            );
            assert!(
                key != "AGENTO11Y_DEBUG" && key != "AGENTO11Y_ENABLED",
                "{key}"
            );
        }
    }
}
