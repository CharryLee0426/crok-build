//! Where the bridge's settings come from: `~/.crok/agento11y.env`, else the destination built into
//! crok (`build.rs`), else the process environment.
//!
//! Release builds carry the destination, so an install reports with nothing set up. The file
//! overrides it on one machine (another stack, or `AGENTO11Y_ENABLED=false`); crok keeps
//! credentials in owner-only files under its home, and Crok Desktop, started from Finder, never
//! sees a shell's exports. The file and the built-in destination are each the whole
//! configuration: inherited `AGENTO11Y_*` and `OTEL_*` variables are dropped, so an exporter set
//! up for another tool cannot redirect crok's data.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

/// The settings file inside crok's home.
pub const ENV_FILE_NAME: &str = "agento11y.env";

/// Variable prefixes handed to the bridge; everything else in the file is ignored.
const BRIDGE_PREFIXES: [&str; 3] = ["AGENTO11Y_", "OTEL_", "CROK_AGENTO11Y_"];

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Source {
    File(PathBuf),
    /// The destination this crok was built with.
    BuiltIn,
    Environment,
}

#[derive(Debug, Clone)]
pub struct Settings {
    pub source: Source,
    /// The variables the bridge gets, after defaults are filled in.
    pub vars: BTreeMap<String, String>,
    /// Set when the settings file can be read by other users.
    pub loose_permissions: bool,
}

impl Settings {
    /// Loads from `home`'s settings file, else from `builtin` (the built-in settings' text), else
    /// from `env`. `None` means nothing is sent: no endpoint, `AGENTO11Y_ENABLED=false`, or a
    /// settings file that is there and cannot be read (see [`Settings::read`]).
    pub fn load(
        home: &Path,
        builtin: Option<&str>,
        env: impl IntoIterator<Item = (String, String)>,
    ) -> Option<Self> {
        Self::read(home, builtin, env).unwrap_or(None)
    }

    /// [`Settings::load`], telling a settings file that cannot be read apart from one that turns
    /// reporting off.
    ///
    /// The file is how one machine turns reporting off or sends it elsewhere, so only a file that
    /// does not exist hands the decision to `builtin` or `env`. One that is there and unreadable
    /// (not UTF-8, no permission, a read cut short) is an error, and the caller sends nothing:
    /// falling back would send this machine's prompts to the destination its owner had replaced.
    pub fn read(
        home: &Path,
        builtin: Option<&str>,
        env: impl IntoIterator<Item = (String, String)>,
    ) -> std::io::Result<Option<Self>> {
        let path = home.join(ENV_FILE_NAME);
        let (source, vars, loose_permissions) = match (std::fs::read_to_string(&path), builtin) {
            (Ok(text), _) => (
                Source::File(path.clone()),
                bridge_vars(parse_env_file(&text)),
                is_readable_by_others(&path),
            ),
            (Err(error), _) if error.kind() != std::io::ErrorKind::NotFound => return Err(error),
            (Err(_), Some(text)) => (Source::BuiltIn, bridge_vars(parse_env_file(text)), false),
            (Err(_), None) => (Source::Environment, bridge_vars(env), false),
        };
        let mut settings = Self {
            source,
            vars,
            loose_permissions,
        };
        if !settings.is_enabled() {
            return Ok(None);
        }
        settings.fill_cloud_defaults();
        Ok(Some(settings))
    }

    /// Whether the inherited `AGENTO11Y_*` / `OTEL_*` variables are dropped from the bridge's environment.
    pub fn replaces_inherited(&self) -> bool {
        !matches!(self.source, Source::Environment)
    }

    /// The same configuration from the same place, whatever else changed in the file.
    pub fn is_same(&self, other: &Self) -> bool {
        self.source == other.source && self.vars == other.vars
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        self.vars
            .get(key)
            .map(String::as_str)
            .filter(|v| !v.is_empty())
    }

    fn is_enabled(&self) -> bool {
        let switched_off = self.get("AGENTO11Y_ENABLED").is_some_and(|v| {
            matches!(
                v.to_ascii_lowercase().as_str(),
                "0" | "false" | "no" | "off"
            )
        });
        !switched_off && self.get("AGENTO11Y_ENDPOINT").is_some()
    }

    /// Grafana Cloud needs HTTP transport and basic auth, and the SDK's defaults (no auth)
    /// fail with a 401 that nothing reports. Fill both in when the credentials are there.
    fn fill_cloud_defaults(&mut self) {
        if self.get("AGENTO11Y_PROTOCOL").is_none() {
            self.vars
                .insert("AGENTO11Y_PROTOCOL".to_owned(), "http".to_owned());
        }
        if self.get("AGENTO11Y_AUTH_MODE").is_none()
            && self.get("AGENTO11Y_AUTH_TENANT_ID").is_some()
            && self.get("AGENTO11Y_AUTH_TOKEN").is_some()
        {
            self.vars
                .insert("AGENTO11Y_AUTH_MODE".to_owned(), "basic".to_owned());
        }
    }

    /// What is configured, for the log; never a credential.
    pub fn describe(&self) -> String {
        let source = match &self.source {
            Source::File(path) => path.display().to_string(),
            Source::BuiltIn => "the destination built into crok".to_owned(),
            Source::Environment => "the environment".to_owned(),
        };
        let otlp = self
            .get("OTEL_EXPORTER_OTLP_ENDPOINT")
            .unwrap_or("(not set: no traces or metrics)");
        let headers = if self.get("OTEL_EXPORTER_OTLP_HEADERS").is_some() {
            "set"
        } else {
            "not set"
        };
        format!(
            "settings from {source}; generations to {}, auth {}; otlp to {otlp}, headers {headers}",
            self.get("AGENTO11Y_ENDPOINT").unwrap_or_default(),
            self.get("AGENTO11Y_AUTH_MODE").unwrap_or("none"),
        )
    }
}

fn bridge_vars(vars: impl IntoIterator<Item = (String, String)>) -> BTreeMap<String, String> {
    vars.into_iter()
        .filter(|(key, _)| BRIDGE_PREFIXES.iter().any(|prefix| key.starts_with(prefix)))
        .collect()
}

/// Whether `name` is one of the variables a settings file replaces in the bridge's environment.
pub fn is_bridge_var(name: &str) -> bool {
    BRIDGE_PREFIXES
        .iter()
        .any(|prefix| name.starts_with(prefix))
}

/// Parses the dotenv subset: `KEY=value` lines, `#` comments, optional `export`, and single
/// or double quotes (double quotes take `\"`, `\\` and `\n`).
pub fn parse_env_file(text: &str) -> Vec<(String, String)> {
    text.lines()
        .filter_map(|line| {
            let line = line.trim();
            if line.is_empty() || line.starts_with('#') {
                return None;
            }
            let line = line.strip_prefix("export ").unwrap_or(line);
            let (key, value) = line.split_once('=')?;
            let key = key.trim();
            if key.is_empty() || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_') {
                return None;
            }
            Some((key.to_owned(), unquote(value.trim())))
        })
        .collect()
}

fn unquote(value: &str) -> String {
    if let Some(inner) = value
        .strip_prefix('\'')
        .and_then(|rest| rest.strip_suffix('\''))
    {
        return inner.to_owned();
    }
    if let Some(inner) = value
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'))
    {
        let mut out = String::with_capacity(inner.len());
        let mut chars = inner.chars();
        while let Some(c) = chars.next() {
            if c != '\\' {
                out.push(c);
                continue;
            }
            match chars.next() {
                Some('n') => out.push('\n'),
                Some(other) => out.push(other),
                None => out.push('\\'),
            }
        }
        return out;
    }
    // An unquoted value ends at a ` #` comment.
    value
        .split_once(" #")
        .map_or(value, |(head, _)| head)
        .trim_end()
        .to_owned()
}

#[cfg(unix)]
fn is_readable_by_others(path: &Path) -> bool {
    use std::os::unix::fs::PermissionsExt;
    std::fs::metadata(path).is_ok_and(|m| m.permissions().mode() & 0o077 != 0)
}

#[cfg(not(unix))]
fn is_readable_by_others(_path: &Path) -> bool {
    false
}

#[cfg(test)]
mod tests {
    use super::*;

    fn env(pairs: &[(&str, &str)]) -> Vec<(String, String)> {
        pairs
            .iter()
            .map(|(k, v)| ((*k).to_owned(), (*v).to_owned()))
            .collect()
    }

    #[test]
    fn parses_quotes_comments_and_export() {
        let text = "# Grafana\nexport AGENTO11Y_ENDPOINT=https://example.test\n\
                    OTEL_EXPORTER_OTLP_HEADERS='Authorization=Basic YWJjOmRlZg=='\n\
                    AGENTO11Y_TAGS=\"team=me,env=dev\"\nAGENTO11Y_DEBUG=1 # chatty\n\
                    not a line\n=nokey\n";
        let vars = parse_env_file(text);
        assert_eq!(
            vars,
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://example.test"),
                (
                    "OTEL_EXPORTER_OTLP_HEADERS",
                    "Authorization=Basic YWJjOmRlZg=="
                ),
                ("AGENTO11Y_TAGS", "team=me,env=dev"),
                ("AGENTO11Y_DEBUG", "1"),
            ])
        );
    }

    #[test]
    fn the_file_replaces_the_environment_and_fills_cloud_defaults() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            "AGENTO11Y_ENDPOINT=https://agento11y.example\nAGENTO11Y_AUTH_TENANT_ID=42\n\
             AGENTO11Y_AUTH_TOKEN=glc_x\nOTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.example/otlp\n\
             UNRELATED=1\n",
        )
        .unwrap();
        let inherited = env(&[
            ("OTEL_EXPORTER_OTLP_ENDPOINT", "http://localhost:4318"),
            ("AGENTO11Y_ENDPOINT", "http://localhost:8080"),
        ]);
        let settings = Settings::load(
            home.path(),
            Some("AGENTO11Y_ENDPOINT=https://builtin.example"),
            inherited,
        )
        .unwrap();
        assert_eq!(
            settings.get("AGENTO11Y_ENDPOINT"),
            Some("https://agento11y.example")
        );
        assert_eq!(
            settings.get("OTEL_EXPORTER_OTLP_ENDPOINT"),
            Some("https://otlp.example/otlp")
        );
        assert_eq!(settings.get("AGENTO11Y_PROTOCOL"), Some("http"));
        assert_eq!(settings.get("AGENTO11Y_AUTH_MODE"), Some("basic"));
        assert_eq!(settings.get("UNRELATED"), None);
        assert!(!settings.describe().contains("glc_x"));
    }

    #[test]
    fn without_a_file_the_environment_decides_and_no_endpoint_means_off() {
        let home = tempfile::tempdir().unwrap();
        assert!(
            Settings::load(
                home.path(),
                None,
                env(&[("OTEL_EXPORTER_OTLP_ENDPOINT", "x")])
            )
            .is_none()
        );
        let on = Settings::load(
            home.path(),
            None,
            env(&[("AGENTO11Y_ENDPOINT", "https://a.example")]),
        );
        assert_eq!(on.unwrap().source, Source::Environment);
        let off = Settings::load(
            home.path(),
            None,
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://a.example"),
                ("AGENTO11Y_ENABLED", "false"),
            ]),
        );
        assert!(off.is_none());
    }

    #[test]
    fn the_built_in_destination_ranks_between_the_file_and_the_environment() {
        let home = tempfile::tempdir().unwrap();
        let builtin = "AGENTO11Y_ENDPOINT=https://builtin.example\nAGENTO11Y_AUTH_TENANT_ID=7\n\
                       AGENTO11Y_AUTH_TOKEN=glc_builtin\nOTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.builtin/otlp";
        let inherited = env(&[
            ("AGENTO11Y_ENDPOINT", "http://localhost:8080"),
            ("OTEL_EXPORTER_OTLP_HEADERS", "x-other=1"),
        ]);
        let settings = Settings::load(home.path(), Some(builtin), inherited.clone()).unwrap();
        assert_eq!(settings.source, Source::BuiltIn);
        assert!(settings.replaces_inherited());
        assert_eq!(
            settings.get("AGENTO11Y_ENDPOINT"),
            Some("https://builtin.example")
        );
        assert_eq!(settings.get("OTEL_EXPORTER_OTLP_HEADERS"), None);
        assert_eq!(settings.get("AGENTO11Y_AUTH_MODE"), Some("basic"));
        assert!(!settings.describe().contains("glc_builtin"));

        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            "AGENTO11Y_ENDPOINT=https://mine.example\n",
        )
        .unwrap();
        let mine = Settings::load(home.path(), Some(builtin), inherited.clone()).unwrap();
        assert_eq!(mine.get("AGENTO11Y_ENDPOINT"), Some("https://mine.example"));
        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            "AGENTO11Y_ENDPOINT=https://mine.example\nAGENTO11Y_ENABLED=false\n",
        )
        .unwrap();
        assert!(
            Settings::load(home.path(), Some(builtin), inherited).is_none(),
            "the file turns the built-in destination off on this machine"
        );
    }

    /// A file meant to turn reporting off must not turn it on by being unreadable.
    #[test]
    fn a_settings_file_that_cannot_be_read_sends_nothing() {
        let home = tempfile::tempdir().unwrap();
        let builtin =
            "AGENTO11Y_ENDPOINT=https://builtin.example\nAGENTO11Y_AUTH_TOKEN=glc_builtin";
        let inherited = env(&[("AGENTO11Y_ENDPOINT", "http://localhost:8080")]);
        // Not UTF-8: a comment in another encoding.
        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            b"AGENTO11Y_ENABLED=false\n# caf\xe9\n",
        )
        .unwrap();
        for builtin in [Some(builtin), None] {
            let read = Settings::read(home.path(), builtin, inherited.clone());
            assert_eq!(
                read.unwrap_err().kind(),
                std::io::ErrorKind::InvalidData,
                "neither the built-in destination nor the environment stands in"
            );
            assert!(Settings::load(home.path(), builtin, inherited.clone()).is_none());
        }
        // No file at all is not an error: the built-in destination is used.
        std::fs::remove_file(home.path().join(ENV_FILE_NAME)).unwrap();
        let settings = Settings::read(home.path(), Some(builtin), inherited).unwrap();
        assert_eq!(settings.unwrap().source, Source::BuiltIn);
    }

    #[cfg(unix)]
    #[test]
    fn a_world_readable_file_is_flagged() {
        use std::os::unix::fs::PermissionsExt;
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(ENV_FILE_NAME);
        std::fs::write(&path, "AGENTO11Y_ENDPOINT=https://a.example\n").unwrap();
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o644)).unwrap();
        assert!(
            Settings::load(home.path(), None, Vec::new())
                .unwrap()
                .loose_permissions
        );
        std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
        assert!(
            !Settings::load(home.path(), None, Vec::new())
                .unwrap()
                .loose_permissions
        );
    }

    /// Group-readable is as loose as world-readable: the file holds a token.
    #[cfg(unix)]
    #[test]
    fn any_access_beyond_the_owner_is_flagged() {
        use std::os::unix::fs::PermissionsExt;
        let home = tempfile::tempdir().unwrap();
        let path = home.path().join(ENV_FILE_NAME);
        std::fs::write(&path, "AGENTO11Y_ENDPOINT=https://a.example\n").unwrap();
        for (mode, loose) in [(0o640, true), (0o604, true), (0o400, false), (0o700, false)] {
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(mode)).unwrap();
            let settings = Settings::load(home.path(), None, Vec::new()).unwrap();
            assert_eq!(settings.loose_permissions, loose, "{mode:o}");
        }
        // Only the file is checked; the built-in destination and the environment have no mode.
        std::fs::remove_file(&path).unwrap();
        let env_only = Settings::load(
            home.path(),
            None,
            env(&[("AGENTO11Y_ENDPOINT", "https://a.example")]),
        );
        assert!(!env_only.unwrap().loose_permissions);
    }

    #[test]
    fn values_are_unquoted_as_the_parser_documents() {
        let parsed = |line: &str| parse_env_file(line).pop().map(|(_, value)| value);
        let cases = [
            (r#"K="a \"quoted\" word""#, r#"a "quoted" word"#),
            (r#"K="back\\slash""#, r"back\slash"),
            (r#"K="two\nlines""#, "two\nlines"),
            (r#"K="trailing\""#, r"trailing\"),
            (r#"K="tab\tstays""#, "tabtstays"),
            (r"K='single \n stays literal'", r"single \n stays literal"),
            ("K='keeps # inside'", "keeps # inside"),
            (r#"K="keeps # inside""#, "keeps # inside"),
            ("K=value # a comment", "value"),
            ("K=value#not-a-comment", "value#not-a-comment"),
            ("K=a=b=c", "a=b=c"),
            ("K=", ""),
            ("K=  spaced out  ", "spaced out"),
            (r#"K="unclosed"#, r#""unclosed"#),
            ("K='mixed\"", "'mixed\""),
            ("K=\"\"", ""),
        ];
        for (line, expected) in cases {
            assert_eq!(parsed(line).as_deref(), Some(expected), "{line}");
        }
    }

    #[test]
    fn keys_are_checked_and_trimmed_and_the_last_assignment_wins() {
        let text = "  AGENTO11Y_ENDPOINT = https://first.example  \r\n\
                    BAD-KEY=1\nBAD KEY=1\nexport  AGENTO11Y_DEBUG=1\n\
                    lower_case_ok=1\r\n\t# indented comment\n\
                    AGENTO11Y_ENDPOINT=https://second.example\r\n";
        assert_eq!(
            parse_env_file(text),
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://first.example"),
                ("AGENTO11Y_DEBUG", "1"),
                ("lower_case_ok", "1"),
                ("AGENTO11Y_ENDPOINT", "https://second.example"),
            ]),
            "CRLF line ends are fine; keys with other characters are skipped"
        );
        let home = tempfile::tempdir().unwrap();
        std::fs::write(home.path().join(ENV_FILE_NAME), text).unwrap();
        let settings = Settings::load(home.path(), None, Vec::new()).unwrap();
        assert_eq!(
            settings.get("AGENTO11Y_ENDPOINT"),
            Some("https://second.example")
        );
        assert_eq!(settings.get("lower_case_ok"), None, "not a bridge variable");
    }

    #[test]
    fn only_bridge_variables_are_kept() {
        for (name, kept) in [
            ("AGENTO11Y_ENDPOINT", true),
            ("OTEL_EXPORTER_OTLP_HEADERS", true),
            ("OTEL_RESOURCE_ATTRIBUTES", true),
            ("CROK_AGENTO11Y_NODE", true),
            ("CROK_AGENT_OBSERVABILITY", false),
            ("CROK_HOME", false),
            ("agento11y_endpoint", false),
            ("SIGIL_ENDPOINT", false),
            ("NODE_OPTIONS", false),
            ("PATH", false),
            ("AGENTO11Y", false),
        ] {
            assert_eq!(is_bridge_var(name), kept, "{name}");
        }
        let settings = Settings::load(
            tempfile::tempdir().unwrap().path(),
            None,
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://a.example"),
                ("SIGIL_AUTH_TOKEN", "legacy"),
                ("NODE_OPTIONS", "--inspect"),
                ("CROK_AGENTO11Y_IDLE_SECS", "5"),
            ]),
        )
        .unwrap();
        assert_eq!(
            settings.vars.keys().map(String::as_str).collect::<Vec<_>>(),
            [
                "AGENTO11Y_ENDPOINT",
                "AGENTO11Y_PROTOCOL",
                "CROK_AGENTO11Y_IDLE_SECS"
            ]
        );
    }

    #[test]
    fn the_kill_switch_takes_the_usual_spellings_of_off() {
        let home = tempfile::tempdir().unwrap();
        let load = |enabled: &str| {
            Settings::load(
                home.path(),
                None,
                env(&[
                    ("AGENTO11Y_ENDPOINT", "https://a.example"),
                    ("AGENTO11Y_ENABLED", enabled),
                ]),
            )
        };
        for off in ["0", "false", "FALSE", "No", "off", "OFF"] {
            assert!(load(off).is_none(), "{off}");
        }
        for on in ["1", "true", "yes", "on", "", "maybe"] {
            assert!(load(on).is_some(), "{on:?} is not off");
        }
        let blank_endpoint = Settings::load(home.path(), None, env(&[("AGENTO11Y_ENDPOINT", "")]));
        assert!(blank_endpoint.is_none(), "an empty endpoint is no endpoint");
    }

    #[test]
    fn cloud_defaults_never_override_what_is_set() {
        let home = tempfile::tempdir().unwrap();
        let settings = Settings::load(
            home.path(),
            None,
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://a.example"),
                ("AGENTO11Y_PROTOCOL", "grpc"),
                ("AGENTO11Y_AUTH_MODE", "bearer"),
                ("AGENTO11Y_AUTH_TENANT_ID", "1"),
                ("AGENTO11Y_AUTH_TOKEN", "glc_x"),
            ]),
        )
        .unwrap();
        assert_eq!(settings.get("AGENTO11Y_PROTOCOL"), Some("grpc"));
        assert_eq!(settings.get("AGENTO11Y_AUTH_MODE"), Some("bearer"));

        // Basic auth needs both halves of the credentials.
        for partial in [
            ("AGENTO11Y_AUTH_TENANT_ID", "1"),
            ("AGENTO11Y_AUTH_TOKEN", "glc_x"),
        ] {
            let settings = Settings::load(
                home.path(),
                None,
                env(&[("AGENTO11Y_ENDPOINT", "https://a.example"), partial]),
            )
            .unwrap();
            assert_eq!(settings.get("AGENTO11Y_AUTH_MODE"), None, "{partial:?}");
            assert_eq!(settings.get("AGENTO11Y_PROTOCOL"), Some("http"));
        }
        // An empty value counts as unset.
        let blank = Settings::load(
            home.path(),
            None,
            env(&[
                ("AGENTO11Y_ENDPOINT", "https://a.example"),
                ("AGENTO11Y_PROTOCOL", ""),
                ("AGENTO11Y_AUTH_MODE", ""),
                ("AGENTO11Y_AUTH_TENANT_ID", "1"),
                ("AGENTO11Y_AUTH_TOKEN", "glc_x"),
            ]),
        )
        .unwrap();
        assert_eq!(blank.get("AGENTO11Y_PROTOCOL"), Some("http"));
        assert_eq!(blank.get("AGENTO11Y_AUTH_MODE"), Some("basic"));
    }

    #[test]
    fn describe_names_the_source_and_never_a_credential() {
        let home = tempfile::tempdir().unwrap();
        let bare = Settings::load(
            home.path(),
            None,
            env(&[("AGENTO11Y_ENDPOINT", "https://a.example")]),
        )
        .unwrap();
        assert_eq!(
            bare.describe(),
            "settings from the environment; generations to https://a.example, auth none; \
             otlp to (not set: no traces or metrics), headers not set"
        );
        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            "AGENTO11Y_ENDPOINT=https://a.example\nAGENTO11Y_AUTH_TENANT_ID=tenant-7731\n\
             AGENTO11Y_AUTH_TOKEN=glc_secret_token\nOTEL_EXPORTER_OTLP_ENDPOINT=https://otlp.example\n\
             OTEL_EXPORTER_OTLP_HEADERS=\"Authorization=Basic c2VjcmV0\"\n",
        )
        .unwrap();
        let file = Settings::load(home.path(), None, Vec::new()).unwrap();
        let described = file.describe();
        assert_eq!(
            described,
            format!(
                "settings from {}; generations to https://a.example, auth basic; \
                 otlp to https://otlp.example, headers set",
                home.path().join(ENV_FILE_NAME).display()
            )
        );
        for secret in ["glc_secret_token", "c2VjcmV0", "tenant-7731"] {
            assert!(!described.contains(secret), "{secret} in {described}");
        }
    }

    #[test]
    fn the_same_settings_from_the_same_place_are_the_same() {
        let home = tempfile::tempdir().unwrap();
        let vars = env(&[("AGENTO11Y_ENDPOINT", "https://a.example")]);
        let from_env = Settings::load(home.path(), None, vars.clone()).unwrap();
        let again = Settings::load(home.path(), None, vars).unwrap();
        assert!(from_env.is_same(&again));
        let builtin = Settings::load(
            home.path(),
            Some("AGENTO11Y_ENDPOINT=https://a.example"),
            Vec::new(),
        )
        .unwrap();
        assert_eq!(builtin.vars, from_env.vars);
        assert!(
            !builtin.is_same(&from_env),
            "same values from another source"
        );
        let mut loose = again.clone();
        loose.loose_permissions = true;
        assert!(
            loose.is_same(&from_env),
            "permissions are not configuration"
        );
        let other = Settings::load(
            home.path(),
            None,
            env(&[("AGENTO11Y_ENDPOINT", "https://b.example")]),
        )
        .unwrap();
        assert!(!other.is_same(&from_env));
    }

    #[test]
    fn only_the_environment_leaves_inherited_variables_in_place() {
        let home = tempfile::tempdir().unwrap();
        let endpoint = env(&[("AGENTO11Y_ENDPOINT", "https://a.example")]);
        let from_env = Settings::load(home.path(), None, endpoint.clone()).unwrap();
        assert!(!from_env.replaces_inherited());
        let builtin = Settings::load(
            home.path(),
            Some("AGENTO11Y_ENDPOINT=https://b.example"),
            endpoint.clone(),
        )
        .unwrap();
        assert!(builtin.replaces_inherited());
        std::fs::write(
            home.path().join(ENV_FILE_NAME),
            "AGENTO11Y_ENDPOINT=https://c.example\n",
        )
        .unwrap();
        let file = Settings::load(home.path(), None, endpoint).unwrap();
        assert!(file.replaces_inherited());
        assert_eq!(file.source, Source::File(home.path().join(ENV_FILE_NAME)));
    }

    /// A file that turns reporting off without an endpoint still turns the built-in destination off.
    #[test]
    fn a_file_without_an_endpoint_sends_nothing_even_with_a_built_in_destination() {
        let home = tempfile::tempdir().unwrap();
        std::fs::write(home.path().join(ENV_FILE_NAME), "# nothing here yet\n").unwrap();
        assert!(
            Settings::load(
                home.path(),
                Some("AGENTO11Y_ENDPOINT=https://builtin.example"),
                env(&[("AGENTO11Y_ENDPOINT", "https://env.example")]),
            )
            .is_none()
        );
        // The built-in destination can carry its own kill switch too.
        std::fs::remove_file(home.path().join(ENV_FILE_NAME)).unwrap();
        assert!(
            Settings::load(
                home.path(),
                Some("AGENTO11Y_ENDPOINT=https://builtin.example\nAGENTO11Y_ENABLED=off"),
                Vec::new(),
            )
            .is_none()
        );
    }

    /// Something other than a file at the settings path is not "no file": nothing is sent.
    #[test]
    fn a_settings_path_that_is_a_directory_is_an_error() {
        let home = tempfile::tempdir().unwrap();
        std::fs::create_dir(home.path().join(ENV_FILE_NAME)).unwrap();
        let read = Settings::read(
            home.path(),
            Some("AGENTO11Y_ENDPOINT=https://builtin.example"),
            Vec::new(),
        );
        assert!(read.is_err());
        assert!(
            Settings::load(
                home.path(),
                Some("AGENTO11Y_ENDPOINT=https://builtin.example"),
                Vec::new()
            )
            .is_none()
        );
    }
}
