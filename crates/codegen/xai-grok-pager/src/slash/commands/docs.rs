//! `/docs` opens How-to Guides (in-TUI) or the online Crok Build docs.
//!
//! Bare `/docs` opens the same DocPicker as command-palette "How-to Guides".
//! `/docs web` opens https://crok.chenli.dev/docs in the browser, in the interface language.
//! `/docs <title>` opens a single guide by title (case-insensitive).

use crate::app::actions::Action;
use crate::docs::{all_titles, find_doc};
use crate::slash::command::{
    AppCtx, ArgItem, CommandExecCtx, CommandResult, SlashCommand, slash_meta,
};
use xai_grok_i18n::{tl, tlf, tlm};

/// The online Crok Build docs: these guides, translated and with screenshots, served by the web app.
pub const BUILD_DOCS_URL: &str = "https://crok.chenli.dev/docs";

/// The online docs in the UI language `lang` (`en`, `zh-Hans`, …), at one guide when `guide` names its file
/// (`10-hooks.md`). The site serves the same six languages as the TUI.
pub fn online_docs_url(lang: &str, guide: Option<&str>) -> String {
    let lang = xai_grok_i18n::parse_locale(lang).map_or("en", |locale| locale.code());
    match guide
        .map(|file| file.trim_end_matches(".md"))
        .filter(|slug| !slug.is_empty())
    {
        Some(slug) => format!("{BUILD_DOCS_URL}/{lang}/{slug}"),
        None => format!("{BUILD_DOCS_URL}/{lang}"),
    }
}

pub struct DocsCommand;

impl SlashCommand for DocsCommand {
    slash_meta! {
        name: "docs",
        aliases: ["howto", "guides"],
        description: tlm("Open How-to Guides or online Build docs"),
        usage: "/docs [web|title]",
        takes_args: true,
        args_required: false,
        arg_placeholder: tlm("[web|title]"),
    }

    fn suggest_args(&self, _ctx: &AppCtx, _args_query: &str) -> Option<Vec<ArgItem>> {
        let mut items = vec![
            ArgItem {
                display: "how-to".into(),
                match_text: "how-to".into(),
                insert_text: "how-to".into(),
                description: tl("Browse in-TUI How-to Guides").into(),
            },
            ArgItem {
                display: "web".into(),
                match_text: "web".into(),
                insert_text: "web".into(),
                description: tl("Open crok.chenli.dev/docs in the browser").into(),
            },
        ];
        items.extend(all_titles().map(|title| ArgItem {
            display: title.into(),
            match_text: title.into(),
            insert_text: title.into(),
            description: tlf("Open \"{title}\"", &[("title", &title)]),
        }));
        Some(items)
    }

    fn run(&self, _ctx: &mut CommandExecCtx, args: &str) -> CommandResult {
        let trimmed = args.trim();
        if trimmed.is_empty() || is_howto_list_arg(trimmed) {
            return CommandResult::Action(Action::OpenHowtoGuides);
        }
        if is_web_arg(trimmed) {
            return CommandResult::Action(Action::OpenUrl(online_docs_url(
                xai_grok_i18n::locale_code(),
                None,
            )));
        }
        match find_doc(trimmed) {
            Some(doc) => CommandResult::Action(Action::ShowReleaseNotes {
                title: doc.title.into(),
                content: doc.content.into(),
            }),
            None => CommandResult::Error(tlf(
                "Unknown docs target {target}. Try /docs, /docs web, or a guide title (e.g. /docs Getting Started).",
                &[("target", &format!("{trimmed:?}"))],
            )),
        }
    }
}

fn is_howto_list_arg(arg: &str) -> bool {
    matches!(
        arg.to_ascii_lowercase().as_str(),
        "how-to" | "howto" | "guides" | "guide" | "list" | "tui"
    )
}

fn is_web_arg(arg: &str) -> bool {
    matches!(
        arg.to_ascii_lowercase().as_str(),
        "web" | "online" | "browser" | "site" | "www"
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acp::model_state::ModelState;

    static DEFAULT_BUNDLE_STATE: crate::app::bundle::BundleState =
        crate::app::bundle::BundleState {
            has_cache: false,
            version: String::new(),
            personas: Vec::new(),
            roles: Vec::new(),
            agents: Vec::new(),
            skills: Vec::new(),
            persona_details: Vec::new(),
            role_details: Vec::new(),
        };

    fn make_ctx<'a>(models: &'a ModelState) -> CommandExecCtx<'a> {
        CommandExecCtx {
            models,
            session_id: None,
            bundle_state: &DEFAULT_BUNDLE_STATE,
            screen_mode: crate::app::ScreenMode::Inline,
            billing_surface_visible: true,
            usage_command_visible: true,
            pager_state: crate::settings::PagerLocalSnapshot {
                multiline_mode: false,
                yolo_mode: false,
                ..crate::settings::PagerLocalSnapshot::default()
            },
        }
    }

    #[test]
    fn bare_docs_opens_howto_guides() {
        let models = ModelState::default();
        let mut ctx = make_ctx(&models);
        assert!(matches!(
            DocsCommand.run(&mut ctx, ""),
            CommandResult::Action(Action::OpenHowtoGuides)
        ));
    }

    #[test]
    fn howto_aliases_open_list() {
        let models = ModelState::default();
        let mut ctx = make_ctx(&models);
        for args in ["how-to", "howto", "guides", "list", "tui"] {
            assert!(
                matches!(
                    DocsCommand.run(&mut ctx, args),
                    CommandResult::Action(Action::OpenHowtoGuides)
                ),
                "args={args:?}"
            );
        }
    }

    #[test]
    fn web_opens_build_docs_url() {
        let models = ModelState::default();
        let mut ctx = make_ctx(&models);
        for args in ["web", "online", "browser"] {
            match DocsCommand.run(&mut ctx, args) {
                CommandResult::Action(Action::OpenUrl(url)) => {
                    assert_eq!(
                        url,
                        online_docs_url(xai_grok_i18n::locale_code(), None),
                        "args={args:?}"
                    );
                    assert!(url.starts_with("https://crok.chenli.dev/docs/"), "{url}");
                }
                other => panic!("expected OpenUrl for args={args:?}, got {other:?}"),
            }
        }
    }

    #[test]
    fn online_docs_url_names_the_language_and_the_guide() {
        assert_eq!(BUILD_DOCS_URL, "https://crok.chenli.dev/docs");
        assert_eq!(
            online_docs_url("en", None),
            "https://crok.chenli.dev/docs/en"
        );
        assert_eq!(
            online_docs_url("zh-Hans", None),
            "https://crok.chenli.dev/docs/zh-Hans"
        );
        assert_eq!(
            online_docs_url("zh_CN", None),
            "https://crok.chenli.dev/docs/zh-Hans"
        );
        assert_eq!(
            online_docs_url("de", Some("10-hooks.md")),
            "https://crok.chenli.dev/docs/de/10-hooks"
        );
        assert_eq!(
            online_docs_url("ja", Some("10-hooks")),
            "https://crok.chenli.dev/docs/ja/10-hooks"
        );
        // An unknown language reads the English docs; an empty guide name is the home page.
        assert_eq!(
            online_docs_url("xx", Some("")),
            "https://crok.chenli.dev/docs/en"
        );
    }

    #[test]
    fn title_opens_guide() {
        let models = ModelState::default();
        let mut ctx = make_ctx(&models);
        match DocsCommand.run(&mut ctx, "Getting Started") {
            CommandResult::Action(Action::ShowReleaseNotes { title, content }) => {
                assert_eq!(title, "Getting Started");
                assert!(!content.is_empty());
            }
            other => panic!("expected ShowReleaseNotes, got {other:?}"),
        }
    }

    #[test]
    fn unknown_target_errors() {
        let models = ModelState::default();
        let mut ctx = make_ctx(&models);
        assert!(matches!(
            DocsCommand.run(&mut ctx, "not-a-real-guide"),
            CommandResult::Error(_)
        ));
    }

    #[test]
    fn aliases_and_metadata() {
        let cmd = DocsCommand;
        assert_eq!(cmd.name(), "docs");
        assert_eq!(cmd.aliases(), &["howto", "guides"]);
        assert!(cmd.takes_args());
        assert!(!cmd.args_required());
    }

    #[test]
    fn suggest_args_includes_web_and_titles() {
        let models = ModelState::default();
        let cwd = std::path::Path::new(".");
        let ctx = AppCtx {
            models: &models,
            cwd,
            has_session_announcements: false,
            billing_surface_visible: true,
            usage_command_visible: true,
            workflows_available: true,
            saved_workflows: &[],
            workflow_runs: &[],
            screen_mode: crate::app::ScreenMode::Fullscreen,
            current_title: None,
        };
        let items = DocsCommand.suggest_args(&ctx, "").expect("suggestions");
        assert!(items.iter().any(|i| i.insert_text == "web"));
        assert!(items.iter().any(|i| i.insert_text == "how-to"));
        assert!(items.iter().any(|i| i.insert_text == "Getting Started"));
    }
}
