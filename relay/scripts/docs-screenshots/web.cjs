// Screenshots of the web app's preview screens for the online docs: node web.cjs <out-dir> [langs…]
// Needs `next dev` on port 3107 with the e2e environment (see playwright.config.ts).
const { chromium } = require("playwright");
const OUT = process.argv[2];
const LANGS = process.argv.length > 3 ? process.argv.slice(3) : ["en", "zh-Hans", "ja", "es", "fr", "de"];
const SCREENS = [
  { screen: "session", name: "web-session", viewport: { width: 1180, height: 760 } },
  // The devices list is a narrow column; a phone-width window shows it without an empty pane beside it.
  { screen: "profile-devices", name: "web-devices", viewport: { width: 430, height: 860 } },
];
// The previews' fixture models predate Crok's own providers; show the model the other screenshots use.
const TEXT = [["Grok Code Fast 1", "GLM-5.3"]];
(async () => {
  const browser = await chromium.launch();
  for (const { screen, name, viewport } of SCREENS) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1, colorScheme: "light" });
    await context.addCookies([{ name: "__clerk_db_jwt", value: "dvb_e2e", domain: "localhost", path: "/" }]);
    await context.route((url) => url.origin !== "http://localhost:3107", (r) => r.abort());
    const page = await context.newPage();
    for (const lang of LANGS) {
      await page.goto(`http://localhost:3107/preview/${screen}?lang=${lang}&theme=light`, { waitUntil: "networkidle" });
      await page.waitForTimeout(1200);
      await page.evaluate((pairs) => {
        // next dev's overlay (it reports Clerk's script, which an offline run cannot load).
        document.querySelectorAll("nextjs-portal").forEach((node) => node.remove());
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node; node = walker.nextNode())
          for (const [from, to] of pairs) if (node.nodeValue.includes(from)) node.nodeValue = node.nodeValue.replaceAll(from, to);
      }, TEXT);
      await page.screenshot({ path: `${OUT}/${name}.${lang}.png` });
      console.log(lang, screen);
    }
    await context.close();
  }
  await browser.close();
})();
