//! `/browser-use`, `/computer-use` and `/phone-use`: turn the `browser`, `computer` and `phone` tools on or off.
//!
//! Each saves its `[features]` key (`browser_use`, `computer_use`, `phone_use`) through `Action::SetDeviceFeature`; with no argument
//! the command turns the feature to the opposite of what applies now. Agents latch the key when built, so the change
//! applies to new sessions, as the toast says.

use crate::app::actions::Action;
use crate::slash::command::{CommandExecCtx, CommandResult, SlashCommand, slash_meta};
use xai_grok_i18n::{tl, tlm};
use xai_grok_shell::agent::config::Feature;

const USAGE_ERROR: &str = tlm("Use on or off, or no argument to switch it");

/// `on` / `off` (and their synonyms), or `None` to switch.
fn parse(args: &str) -> Result<Option<bool>, ()> {
    match args.trim().to_ascii_lowercase().as_str() {
        "" | "toggle" => Ok(None),
        "on" | "true" | "yes" | "enable" | "enabled" => Ok(Some(true)),
        "off" | "false" | "no" | "disable" | "disabled" => Ok(Some(false)),
        _ => Err(()),
    }
}

fn run(feature: Feature, ctx: &CommandExecCtx, args: &str) -> CommandResult {
    let Ok(choice) = parse(args) else {
        return CommandResult::Error(tl(USAGE_ERROR).to_owned());
    };
    let current = ctx
        .pager_state
        .device_features
        .get(feature)
        .map(|state| state.resolve().value)
        .unwrap_or(false);
    CommandResult::Action(Action::SetDeviceFeature(
        feature,
        choice.unwrap_or(!current),
    ))
}

pub struct BrowserUseCommand;

impl SlashCommand for BrowserUseCommand {
    slash_meta! {
        name: "browser-use",
        description: tlm("Turn browser use on or off: Crok works in web pages in your own browser"),
        usage: "/browser-use [on|off]",
        arg_placeholder: tlm("on/off"),
    }

    fn run(&self, ctx: &mut CommandExecCtx, args: &str) -> CommandResult {
        run(Feature::BrowserUse, ctx, args)
    }
}

pub struct ComputerUseCommand;

const COMPUTER_USE_HELP: &str = "\
Computer use (Freefall / Skydive mode)
  /computer-use [on|off]                        Turn computer use on or off (no arg toggles)
  /computer-use mode <dry-run|background|drive|guide>
                                                Set input mode (default: dry-run in TUI)
  /computer-use capture <screen|app> [AppName]  Share whole screen or Private single-app capture
  /computer-use target <AppName|clear>          Pin or clear the target app
  /computer-use drive-consent <on|off>          Explicitly allow or revoke Drive (real mouse/keyboard)
  /computer-use tolerance <sensitive|standard|assistive>
                                                Set user-takeover pointer sensitivity
  /computer-use speed <slow|normal|fast>        Set companion cursor flight speed (default: fast)
  /computer-use auto-observe <on|off>           Toggle reactive post-action auto-observe (default: on)
  /computer-use confirm <on|off>                Toggle safety confirmations for risky actions
  /computer-use privacy <on|off>                Toggle automatic Password Manager blackout
  /computer-use live [start|stop|status|backend <auto|gemini|openai|fast>]
                                                Control always-on Live WebSocket or Fast SSE Streaming
  /computer-use notes [list|add <App> <note>|remove <App>|clear]
                                                Manage per-app notes (sent only for that app)
  /computer-use do <request>                    Run zero-LLM instant action, active Live session, or Fast Line-by-Line SSE stream
  /computer-use prompt                          Show the active `<computer_use>` system prompt block
  /computer-use status | doctor                 Show mode, permissions, companion bridge, and safety status
  /computer-use replay                          Show six-clock timing table for recent runs
  /computer-use stop                            Emergency stop (same as Esc×2)";

fn parse_bool_flag(raw: &str) -> Option<bool> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "on" | "true" | "yes" | "enable" | "enabled" => Some(true),
        "off" | "false" | "no" | "disable" | "disabled" => Some(false),
        _ => None,
    }
}

fn parse_computer_subcommand(
    args: &str,
) -> Result<crate::app::actions::ComputerUseSubcommand, String> {
    use crate::app::actions::ComputerUseSubcommand as Cmd;
    use xai_grok_tools::implementations::grok_build::computer_use::{
        CaptureMode, CompanionSpeed, InputMode, LiveBackendKind, PointerTolerance,
    };

    let trimmed = args.trim();
    let (head, rest) = match trimmed.split_once(char::is_whitespace) {
        Some((h, r)) => (h.to_ascii_lowercase(), r.trim()),
        None => (trimmed.to_ascii_lowercase(), ""),
    };

    match head.as_str() {
        "mode" => {
            let mode = InputMode::parse(rest).ok_or_else(|| {
                "Use `/computer-use mode <dry-run|background|drive|guide>`".to_owned()
            })?;
            Ok(Cmd::SetMode(mode))
        }
        "capture" => {
            let (scope, app) = match rest.split_once(char::is_whitespace) {
                Some((s, a)) => (s, Some(a.trim().to_owned()).filter(|s| !s.is_empty())),
                None => (rest, None),
            };
            let capture = CaptureMode::parse(scope)
                .ok_or_else(|| "Use `/computer-use capture <screen|app> [AppName]`".to_owned())?;
            Ok(Cmd::SetCapture {
                mode: capture,
                target_app: app,
            })
        }
        "target" | "app" => {
            if rest.is_empty() {
                return Err("Use `/computer-use target <AppName|clear>`".to_owned());
            }
            if matches!(
                rest.to_ascii_lowercase().as_str(),
                "clear" | "none" | "off" | "-"
            ) {
                Ok(Cmd::SetTargetApp(None))
            } else {
                Ok(Cmd::SetTargetApp(Some(rest.to_owned())))
            }
        }
        "drive-consent" | "consent" => {
            let flag = parse_bool_flag(rest)
                .ok_or_else(|| "Use `/computer-use drive-consent <on|off>`".to_owned())?;
            Ok(Cmd::SetDriveConsent(flag))
        }
        "tolerance" => {
            let tol = PointerTolerance::parse(rest).ok_or_else(|| {
                "Use `/computer-use tolerance <sensitive|standard|assistive>`".to_owned()
            })?;
            Ok(Cmd::SetPointerTolerance(tol))
        }
        "speed" => {
            let speed = CompanionSpeed::parse(rest)
                .ok_or_else(|| "Use `/computer-use speed <slow|normal|fast>`".to_owned())?;
            Ok(Cmd::SetCompanionSpeed(speed))
        }
        "auto-observe" | "auto_observe" => {
            let flag = parse_bool_flag(rest)
                .ok_or_else(|| "Use `/computer-use auto-observe <on|off>`".to_owned())?;
            Ok(Cmd::SetAutoObserve(flag))
        }
        "confirm" | "confirmations" => {
            let flag = parse_bool_flag(rest)
                .ok_or_else(|| "Use `/computer-use confirm <on|off>`".to_owned())?;
            Ok(Cmd::SetConfirmations(flag))
        }
        "privacy" | "hide-passwords" => {
            let flag = parse_bool_flag(rest)
                .ok_or_else(|| "Use `/computer-use privacy <on|off>`".to_owned())?;
            Ok(Cmd::SetPrivacy(flag))
        }
        "live" => {
            if rest.is_empty() || rest.eq_ignore_ascii_case("status") {
                return Ok(Cmd::LiveStatus);
            }
            let (sub, tail) = rest
                .split_once(char::is_whitespace)
                .map(|(a, t)| (a.to_ascii_lowercase(), t.trim()))
                .unwrap_or_else(|| (rest.to_ascii_lowercase(), ""));
            match sub.as_str() {
                "start" | "on" | "connect" => Ok(Cmd::LiveStart),
                "stop" | "off" | "disconnect" => Ok(Cmd::LiveStop),
                "status" => Ok(Cmd::LiveStatus),
                "backend" => {
                    let kind = LiveBackendKind::parse(tail).ok_or_else(|| {
                        "Use `/computer-use live backend <auto|gemini|openai|fast>`".to_owned()
                    })?;
                    Ok(Cmd::SetLiveBackend(kind))
                }
                _ => Err(
                    "Use `/computer-use live [start|stop|status|backend <auto|gemini|openai|fast>]`"
                        .to_owned(),
                ),
            }
        }
        "notes" | "note" => {
            if rest.is_empty() || rest.eq_ignore_ascii_case("list") {
                return Ok(Cmd::NotesList);
            }
            if rest.eq_ignore_ascii_case("clear") {
                return Ok(Cmd::NotesClear);
            }
            let (action, tail) = rest
                .split_once(char::is_whitespace)
                .map(|(a, t)| (a.to_ascii_lowercase(), t.trim()))
                .unwrap_or_else(|| (rest.to_ascii_lowercase(), ""));
            match action.as_str() {
                "add" => {
                    let (app, note) = tail
                        .split_once(char::is_whitespace)
                        .ok_or_else(|| "Use `/computer-use notes add <App> <note>`".to_owned())?;
                    let note = note.trim();
                    if app.trim().is_empty() || note.is_empty() {
                        return Err("Use `/computer-use notes add <App> <note>`".to_owned());
                    }
                    Ok(Cmd::NotesAdd {
                        app: app.trim().to_owned(),
                        note: note.to_owned(),
                    })
                }
                "remove" | "rm" | "delete" => {
                    if tail.is_empty() {
                        return Err("Use `/computer-use notes remove <App>`".to_owned());
                    }
                    Ok(Cmd::NotesRemove(tail.to_owned()))
                }
                _ => Err(
                    "Use `/computer-use notes [list|add <App> <note>|remove <App>|clear]`"
                        .to_owned(),
                ),
            }
        }
        "do" | "instant" => {
            if rest.is_empty() {
                return Err("Use `/computer-use do <request>` (instant command or fast-streamed desktop task)".to_owned());
            }
            Ok(Cmd::Instant(rest.to_owned()))
        }
        "prompt" => Ok(Cmd::ShowPrompt),
        "status" | "doctor" => Ok(Cmd::Status),
        "replay" | "timings" => Ok(Cmd::Replay),
        "stop" | "abort" => Ok(Cmd::Stop),
        _ => Err(format!(
            "{} — or run `/computer-use help` for Freefall/Skydive subcommands",
            tl(USAGE_ERROR)
        )),
    }
}

impl SlashCommand for ComputerUseCommand {
    slash_meta! {
        name: "computer-use",
        description: tlm("Control computer use: toggle on/off, live realtime/fast-stream mode, speed, auto-observe, capture scope, notes, instant actions, doctor, or stop (macOS)"),
        usage: "/computer-use [on|off|mode|live|speed|auto-observe|capture|target|drive-consent|tolerance|confirm|privacy|notes|do|prompt|status|doctor|replay|stop|help]",
        arg_placeholder: tlm("on/off/mode/live/..."),
    }

    fn run(&self, ctx: &mut CommandExecCtx, args: &str) -> CommandResult {
        let trimmed = args.trim();
        if trimmed.eq_ignore_ascii_case("help") || trimmed == "?" {
            return CommandResult::Message(COMPUTER_USE_HELP.to_owned());
        }
        if parse(trimmed).is_ok() {
            return run(Feature::ComputerUse, ctx, trimmed);
        }
        match parse_computer_subcommand(trimmed) {
            Ok(cmd) => CommandResult::Action(Action::ComputerUseSubcommand(cmd)),
            Err(err) => CommandResult::Error(err),
        }
    }
}

pub struct PhoneUseCommand;

impl SlashCommand for PhoneUseCommand {
    slash_meta! {
        name: "phone-use",
        description: tlm("Turn phone use on or off: Crok uses your iPhone (through iPhone Mirroring) or Android phone (over adb)"),
        usage: "/phone-use [on|off]",
        arg_placeholder: tlm("on/off"),
    }

    fn run(&self, ctx: &mut CommandExecCtx, args: &str) -> CommandResult {
        run(Feature::PhoneUse, ctx, args)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::acp::model_state::ModelState;
    use crate::app::actions::ComputerUseSubcommand as Cmd;
    use crate::app::bundle::BundleState;
    use crate::settings::PagerLocalSnapshot;
    use xai_grok_tools::implementations::grok_build::computer_use::{
        CaptureMode, InputMode, PointerTolerance,
    };

    fn ctx<'a>(models: &'a ModelState, bundle: &'a BundleState) -> CommandExecCtx<'a> {
        CommandExecCtx {
            models,
            session_id: None,
            bundle_state: bundle,
            screen_mode: crate::app::ScreenMode::Inline,
            billing_surface_visible: true,
            usage_command_visible: true,
            pager_state: PagerLocalSnapshot::default(),
        }
    }

    #[test]
    fn no_argument_switches_and_on_off_set() {
        let (models, bundle) = (ModelState::default(), BundleState::default());
        let mut ctx = ctx(&models, &bundle);
        assert!(matches!(
            BrowserUseCommand.run(&mut ctx, ""),
            CommandResult::Action(Action::SetDeviceFeature(Feature::BrowserUse, true))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "off"),
            CommandResult::Action(Action::SetDeviceFeature(Feature::ComputerUse, false))
        ));
        assert!(matches!(
            BrowserUseCommand.run(&mut ctx, "maybe"),
            CommandResult::Error(_)
        ));
        // Phone use is on by default, so a bare command turns it off
        assert!(matches!(
            PhoneUseCommand.run(&mut ctx, ""),
            CommandResult::Action(Action::SetDeviceFeature(Feature::PhoneUse, false))
        ));
    }

    #[test]
    fn computer_use_subcommands_parse_cleanly() {
        let (models, bundle) = (ModelState::default(), BundleState::default());
        let mut ctx = ctx(&models, &bundle);

        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "mode background"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetMode(
                InputMode::Background
            )))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "mode guide"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetMode(
                InputMode::Guide
            )))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "capture app Safari"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetCapture {
                mode: CaptureMode::App,
                target_app: Some(ref app)
            })) if app == "Safari"
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "target clear"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetTargetApp(None)))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "drive-consent on"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetDriveConsent(true)))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "tolerance assistive"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetPointerTolerance(
                PointerTolerance::Assistive
            )))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "confirm off"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetConfirmations(false)))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "privacy on"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetPrivacy(true)))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "notes add Slack use cmd+k to switch channels"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::NotesAdd { ref app, ref note }))
                if app == "Slack" && note == "use cmd+k to switch channels"
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "notes remove Slack"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::NotesRemove(ref app)))
                if app == "Slack"
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "do scroll down"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::Instant(ref s)))
                if s == "scroll down"
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "live start"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::LiveStart))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "live stop"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::LiveStop))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "live"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::LiveStatus))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "live backend gemini"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetLiveBackend(
                xai_grok_tools::implementations::grok_build::computer_use::LiveBackendKind::Gemini
            )))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "speed fast"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetCompanionSpeed(
                xai_grok_tools::implementations::grok_build::computer_use::CompanionSpeed::Fast
            )))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "auto-observe off"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::SetAutoObserve(false)))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "prompt"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::ShowPrompt))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "doctor"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::Status))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "replay"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::Replay))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "stop"),
            CommandResult::Action(Action::ComputerUseSubcommand(Cmd::Stop))
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "help"),
            CommandResult::Message(ref msg) if msg.contains("Freefall / Skydive")
        ));
        assert!(matches!(
            ComputerUseCommand.run(&mut ctx, "mode invalid"),
            CommandResult::Error(_)
        ));
    }
}
