// Renders recorded terminal output (tui-run.py's .bin files) with xterm.js in Chromium and saves each screen as a PNG,
// framed like a terminal window. Usage: node tui-render.cjs <in-dir> <out-dir> <xterm-package-dir>
const { chromium } = require("playwright");
const fs = require("fs");
const path = require("path");
const [inDir, outDir, xtermDir] = process.argv.slice(2);
const COLS = 118, ROWS = 34;
(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1200, height: 800 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
    ${fs.readFileSync(path.join(xtermDir, "css/xterm.css"), "utf8")}
    html, body { margin: 0; background: #ffffff; }
    #frame { display: inline-block; margin: 0; background: #16161e; border-radius: 10px; overflow: hidden; }
    #bar { height: 30px; display: flex; align-items: center; gap: 8px; padding: 0 12px; background: #24252f; }
    #bar span { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }
    #bar b { flex: 1; text-align: center; color: #9aa0b4; font: 12px -apple-system, "Segoe UI", sans-serif; margin-right: 52px; }
    #term { padding: 10px 12px 12px; }
    .xterm .xterm-viewport { overflow: hidden !important; background: #16161e !important; }
  </style></head><body><div id="frame"><div id="bar"><span style="background:#ff5f57"></span><span style="background:#febc2e"></span><span style="background:#28c840"></span><b>crok — ~/web-app</b></div><div id="term"></div></div></body></html>`);
  await page.addScriptTag({ path: path.join(xtermDir, "lib/xterm.js") });
  await page.evaluate(() => document.fonts.ready);
  const files = fs.readdirSync(inDir).filter((f) => f.endsWith(".bin")).sort();
  for (const file of files) {
    const data = fs.readFileSync(path.join(inDir, file)).toString("base64");
    await page.evaluate(async ({ data, cols, rows }) => {
      const host = document.getElementById("term");
      host.innerHTML = "";
      const term = new window.Terminal({
        cols, rows, fontSize: 13, lineHeight: 1.15, allowProposedApi: true, convertEol: false, scrollback: 0,
        fontFamily: "'JetBrains Mono', 'DejaVu Sans Mono', 'WenQuanYi Zen Hei Mono', monospace",
        theme: { background: "#16161e", foreground: "#c0caf5", cursor: "#16161e", cursorAccent: "#16161e" },
      });
      term.open(host);
      const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
      await new Promise((resolve) => term.write(bytes, resolve));
      window.__term = term;
    }, { data, cols: COLS, rows: ROWS });
    await page.waitForTimeout(250);
    const name = file.replace(/\.bin$/, ".png");
    await page.locator("#frame").screenshot({ path: path.join(outDir, name) });
    console.log(name);
  }
  await browser.close();
})();
