# Screenshots for the online docs

The docs at `/docs` show screenshots of the TUI, Crok Desktop and the web app, one file per interface language:
`public/docs/screenshots/<name>.<lang>.png`. `content/docs/screenshots.json` places them in the guides and holds their
captions (`{lang}` in `src` becomes the page's language). Every shot is taken offline against a fake model, so no
account or network is needed, and none of them shows a real path, account or key.

Retake them after a visible change to a screen they show. Run everything from the repository root, then compress the
results and check them:

```bash
pngquant --quality=80-95 --speed 1 --strip --force --ext .png -- relay/public/docs/screenshots/*.png
(cd relay && npx vitest run --project unit tests/unit/docs)
```

## Crok Desktop

`desktop-*.png`: a Playwright spec drives the built Electron app with the offline ACP fixture
(`desktop/macOS/Tests/Fixtures/mock-grok.py`, which `CROK_FIXTURE_DOCS=<lang>` switches to realistic names and replies).

```bash
cd desktop/windows
npm run build
xvfb-run -a npm run screenshots:docs                         # every language
DOCS_SCREENSHOT_LANGS=ja xvfb-run -a npm run screenshots:docs  # one language
```

## TUI

`tui-*.png`: `tui-run.py` runs a crok build in a pseudo-terminal (118×34) against a local OpenAI-compatible server that
streams the replies in `tui-answers.json`, follows `tui-script.json` (type a prompt, open `/`, `/agents`, `/theme `,
`/dashboard`) and records the terminal's bytes at each shot. `tui-render.cjs` plays each recording back in xterm.js
and saves it framed as a terminal window. Needs Python's `pyte` (`pip install pyte`) and a CJK monospace font
(`fonts-wqy-zenhei`) for the Chinese and Japanese screens.

```bash
cargo build -p xai-grok-pager
mkdir -p /tmp/crok-tui
for lang in en zh-Hans ja es fr de; do
  python3 relay/scripts/docs-screenshots/tui-run.py target/debug/xai-grok-pager "$lang" /tmp/crok-tui \
    relay/scripts/docs-screenshots/tui-script.json
done
NODE_PATH=relay/node_modules node relay/scripts/docs-screenshots/tui-render.cjs /tmp/crok-tui \
  relay/public/docs/screenshots desktop/windows/node_modules/@xterm/xterm
```

## Web

`web-*.png`: the web app's preview screens (`/preview/session`, `/preview/profile-devices`) in each language, from
`next dev` with the end-to-end tests' offline environment.

```bash
cd relay
# Start next dev the way playwright.config.ts does (its webServer command and env), on port 3107, then:
node scripts/docs-screenshots/web.cjs public/docs/screenshots
```
