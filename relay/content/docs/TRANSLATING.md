# Translating the online docs

The online docs (crok.chenli.dev/docs, `relay/app/docs`) serve the Crok Build user guides in the six languages
the apps speak: English (`en`), Simplified Chinese (`zh-Hans`), Japanese (`ja`), Spanish (`es`), French (`fr`) and
German (`de`).

- `en/` is a copy of `crates/codegen/xai-grok-pager/docs/user-guide/`, the guides `crok` ships. Change a guide
  there, then run `node scripts/sync-docs.mjs`. Never edit `en/` by hand.
- `<lang>/<file>.md` is the translation of `en/<file>.md`, with the same file name. A guide that has no translation
  yet is shown in English with a notice, so a translation can land one guide at a time.
- Screenshots are not part of the Markdown: `screenshots.json` places them after a heading, with a caption in each
  language, so the TUI and Crok Desktop, which read the same guides, never show a missing picture.

## The rules a translation must keep

`node scripts/check-docs.mjs <lang> <file>` checks the first four; the unit tests run it over every translation.

1. **The same outline.** Every heading of the English guide, in the same order and at the same level (`#`, `##`,
   `###`…), and no other heading. A translated heading takes the English heading's anchor, so links such as
   `10-hooks.md#matchers` land on the same section in every language. Translate the heading text itself.
2. **Code exactly as it is.** Fenced code blocks are copied byte for byte, comments included. Inline code
   (`` `crok -p` ``, `` `[agent] name` ``, `` `Ctrl+B` ``) is never translated.
3. **The same link targets, in order.** Translate the link text, keep the target: `[Hooks](10-hooks.md#matchers)`
   becomes `[钩子](10-hooks.md#matchers)`. Bare URLs stay as they are.
4. **The same tables.** The same rows and columns; translate the prose in the cells, keep the code in them.
5. **Names stay names.** Crok, Crok Build, Crok Desktop, crok, and product, company, command, file, setting, tool,
   environment variable, model and key names (OpenRouter, MCP, `config.toml`, `CROK_HOME`, Ctrl, Shift, Enter, Esc,
   Tab) stay in English. A placeholder such as `<name>` or `<id>` stays as written.
6. **The app's own words.** When a guide quotes something the TUI, Crok Desktop or the web app shows (a menu, a
   button, a setting, a message), use the wording the app itself uses in that language. Look it up in
   `crates/codegen/xai-grok-i18n/src/catalog.rs` (the TUI: `en`, `zh`, `ja`, `es`, `fr`, `de`),
   `desktop/windows/src/shared/l10n-tables.json` (Crok Desktop) and `relay/lib/i18n.ts` (the web app). Keep the
   bold or quotes the English uses around it.
7. **The house voice.** Plain, direct and friendly, like the release notes in `release/notes/<version>/<lang>.md`:
   - `zh-Hans`: 简体中文，称呼读者为“你”；agent 译作“智能体”，subagent “子智能体”，session “会话”，
     slash command “斜杠命令”，hook “钩子”，skill “技能”，plugin “插件”，worktree “工作树”，plan mode
     “计划模式”，prompt “提示词”。中文标点；中文与英文或数字之间不加空格以外的多余空格。
   - `ja`: です・ます調。agent は「エージェント」、subagent は「サブエージェント」、session は「セッション」、
     slash command は「スラッシュコマンド」、hook は「フック」、skill は「スキル」、plugin は「プラグイン」。
   - `es`: tú, as the apps do. agent «agente», subagent «subagente», session «sesión», slash command «comando de
     barra», hook «hook», skill «skill», plugin «plugin», worktree «worktree».
   - `fr`: vous. agent « agent », subagent « sous-agent », session « session », slash command « commande slash »,
     hook « hook », skill « skill », plugin « plugin », worktree « worktree ». French spacing before `:;?!`.
   - `de`: Sie. agent „Agent“, subagent „Subagent“, session „Sitzung“, slash command „Slash-Befehl“, hook „Hook“,
     skill „Skill“, plugin „Plugin“, worktree „Worktree“.
8. **Everything translated.** Every sentence, list item, table cell, blockquote and link text that is prose, in the
   whole file, from the first line to the last. Nothing summarised, shortened or left out.
