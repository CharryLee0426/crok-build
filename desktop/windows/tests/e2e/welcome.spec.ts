// The welcome page's greeting, as on macOS: a formal script hand (the bundled Pinyon Script, standing in for
// Snell Roundhand), sized by the room the conversation has and kept on one line.
import { expect, test, type Page } from "@playwright/test";
import { launch, type Launched } from "./app";

let crok: Launched;
test.beforeEach(async () => { crok = await launch(); });
test.afterEach(async () => { await crok.close(); });

async function setWindowSize(width: number, height: number): Promise<void> {
  await crok.app.evaluate(({ BrowserWindow }, [w, h]) => {
    const window = BrowserWindow.getAllWindows()[0];
    window.setContentSize(w, h);
  }, [width, height] as const);
}

function greetingFontSize(page: Page): Promise<number> {
  return page.getByTestId("greeting").evaluate((element) => parseFloat(getComputedStyle(element).fontSize));
}

test("the greeting is set in the bundled script hand", async () => {
  const { page } = crok;
  const greeting = page.getByTestId("greeting");
  await expect(greeting).toHaveText(/^Good (morning|afternoon|evening|night)$/);
  expect(await greeting.evaluate((element) => getComputedStyle(element).fontFamily)).toMatch(/^"?Pinyon Script"?,/);
  // The face loads from the app itself, which the page's content security policy allows.
  await expect.poll(() => page.evaluate(() =>
    [...document.fonts].some((face) => face.family.replace(/"/g, "") === "Pinyon Script" && face.status === "loaded"),
  )).toBe(true);
  expect(crok.errors.filter((error) => /font|Content Security Policy/i.test(error))).toEqual([]);
});

test("the greeting follows the room and stays on one line", async () => {
  const { page } = crok;
  // With a project the starters show under the greeting, as most people see it.
  await page.getByTestId("open-first-project").click();
  await page.getByTestId("starter").first().waitFor();
  const greeting = page.getByTestId("greeting");
  await setWindowSize(1600, 1000);
  await expect.poll(() => greetingFontSize(page)).toBe(72);
  await setWindowSize(880, 560);
  await expect.poll(() => greetingFontSize(page)).toBeLessThan(72);
  const small = await greetingFontSize(page);
  expect(small).toBeGreaterThanOrEqual(34 * 0.5);
  const fits = await greeting.evaluate((element) => {
    const page = element.closest("[data-testid=welcome]") as HTMLElement;
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight) || parseFloat(getComputedStyle(element).fontSize) * 1.6;
    return { oneLine: element.getBoundingClientRect().height < lineHeight * 1.5 + 2, inside: element.scrollWidth <= page.clientWidth };
  });
  expect(fits).toEqual({ oneLine: true, inside: true });
});
