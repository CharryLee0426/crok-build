import { expect, test as base } from "@playwright/test";

/**
 * The page fixture every spec uses: requests that leave the dev server are aborted (Clerk's scripts, fonts, anything
 * else), web sockets to other hosts are closed, and uncaught page errors are collected so a spec can assert there
 * were none. The suite therefore never needs, or reaches, a real Clerk or Convex deployment.
 */

/** What blocking Clerk's script causes by design; any other uncaught error is the app's. */
const EXPECTED_OFFLINE = /Clerk: Failed to load Clerk|failed_to_load_clerk/;
export const test = base.extend<{ pageErrors: string[]; blocked: string[] }>({
  blocked: async ({}, use) => {
    await use([]);
  },
  pageErrors: async ({}, use) => {
    await use([]);
  },
  context: async ({ context, baseURL, blocked }, use) => {
    const origin = new URL(baseURL ?? "http://localhost:3107").origin;
    await context.route(
      (url) => url.origin !== origin,
      (route) => {
        blocked.push(route.request().url());
        return route.abort("blockedbyclient");
      },
    );
    await context.routeWebSocket(
      (url) => url.host !== new URL(origin).host,
      (ws) => {
        blocked.push(ws.url());
        ws.close();
      },
    );
    await use(context);
  },
  page: async ({ page, pageErrors }, use) => {
    page.on("pageerror", (error) => {
      if (!EXPECTED_OFFLINE.test(error.message)) pageErrors.push(error.message);
    });
    await use(page);
  },
});

export { expect };

/** Opens a preview screen and waits for it to mount (fixtures render after hydration). */
export async function openPreview(page: import("@playwright/test").Page, screen: string, query = "") {
  await page.goto(`/preview/${screen}${query}`);
  await page.waitForLoadState("domcontentloaded");
}

/**
 * Waits until nothing on the page is moving (spinners and other endless animations aside): the left column's pages
 * slide in, and a scroll or move of a row while its menu opens closes the menu again.
 */
export async function settled(page: import("@playwright/test").Page) {
  await page.waitForFunction(() =>
    document
      .getAnimations()
      .every((a) => a.playState !== "running" || a.effect?.getComputedTiming().iterations === Infinity),
  );
}
