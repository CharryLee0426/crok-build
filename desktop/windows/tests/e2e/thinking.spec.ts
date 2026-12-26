import { expect, test, type Page } from "@playwright/test";
import { launch, openProject, sendPrompt, waitForIdle, type Launched } from "./app";

let crok: Launched | undefined;

async function start(env?: Record<string, string>): Promise<Launched> {
  crok = await launch(env ? { env } : {});
  await openProject(crok.page);
  return crok;
}

test.afterEach(async () => {
  const running = crok;
  crok = undefined;
  if (!running) return;
  expect(running.errors, "renderer errors").toEqual([]);
  await running.close();
});

/** A theme colour resolved to rgb(), for comparing against computed colours. */
function cssVarColor(page: Page, variable: string): Promise<string> {
  return page.evaluate((name) => {
    const probe = document.createElement("span");
    probe.style.color = `var(${name})`;
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }, variable);
}

test("reasoning streams with the thinking effects and settles when the turn ends", async () => {
  const { page } = await start({ CROK_FIXTURE_THINK_SECONDS: "5" });
  await sendPrompt(page, "fixture:think");
  const thought = page.getByTestId("thought").first();
  await expect(thought).toHaveAttribute("data-streaming", "true", { timeout: 15_000 });
  await expect(thought.getByTestId("thought-title")).toHaveText("Thinking…");

  // The sparkle is filled with the thinking colours and turning.
  const sparkle = thought.getByTestId("thinking-sparkle");
  await expect(sparkle).toHaveAttribute("data-turns", "true");
  await expect(sparkle).toHaveAttribute("data-animated", "true");
  expect(await sparkle.locator("linearGradient").count()).toBe(1);
  expect(await sparkle.locator("path").getAttribute("fill")).toMatch(/^url\(#sparkle-/);
  expect(await sparkle.evaluate((el) => getComputedStyle(el).animationName)).toBe("thinking-turn");
  expect(await sparkle.evaluate((el) => getComputedStyle(el).animationDuration)).toBe("2.8s");

  // The title's still gradient, the card's sweeping wash, glow and rim, and the progress bar.
  const effects = await thought.evaluate((el) => {
    const style = (selector: string) => {
      const node = el.querySelector<HTMLElement>(selector);
      return node ? getComputedStyle(node) : null;
    };
    const layers = [...el.querySelectorAll<HTMLElement>(".thinking-liquid-layer")].map((layer) => ({
      opacity: getComputedStyle(layer).opacity,
      animation: getComputedStyle(layer).animationName,
    }));
    const title = style(".thinking-title-gradient");
    const bar = style('[data-testid="thinking-progress-bar"]');
    return {
      layers,
      titleBackground: title?.backgroundImage ?? "",
      titleClip: title?.webkitBackgroundClip || title?.backgroundClip || "",
      titleColor: title?.color ?? "",
      segmentAnimation: style(".thinking-progress-segment")?.animationName ?? "",
      segmentDuration: style(".thinking-progress-segment")?.animationDuration ?? "",
      gradientAnimation: style(".thinking-progress-gradient")?.animationName ?? "",
      gradientDuration: style(".thinking-progress-gradient")?.animationDuration ?? "",
      barHeight: el.querySelector<HTMLElement>('[data-testid="thinking-progress-bar"]')?.getBoundingClientRect().height ?? 0,
      barAnimated: el.querySelector<HTMLElement>('[data-testid="thinking-progress-bar"]')?.dataset.animated,
      liquidAnimated: el.querySelector<HTMLElement>('[data-testid="thinking-liquid"]')?.dataset.animated,
      running: el.querySelector<HTMLElement>(".thinking-liquid-layer")?.getAnimations().length ?? 0,
      bar: Boolean(bar),
    };
  });
  expect(effects.layers.map((layer) => layer.opacity)).toEqual(["0.13", "0.5", "0.9"]);
  expect(effects.layers.every((layer) => layer.animation === "thinking-sweep")).toBe(true);
  expect(effects.titleBackground).toContain("linear-gradient");
  expect(effects.titleClip).toBe("text");
  expect(effects.titleColor).toBe("rgba(0, 0, 0, 0)");
  expect(effects.liquidAnimated).toBe("true");
  expect(effects.barAnimated).toBe("true");
  expect(effects.segmentAnimation).toBe("thinking-bar-run");
  expect(effects.segmentDuration).toBe("1.25s");
  expect(effects.gradientAnimation).toBe("thinking-bar-sweep");
  expect(effects.gradientDuration).toBe("1.9s");
  expect(effects.bar).toBe(true);
  expect(effects.barHeight).toBeCloseTo(2, 1);
  expect(effects.running).toBeGreaterThan(0);

  // Folded while streaming: a glimpse of the newest reasoning, four lines at most, scrolled to
  // its newest lines, with the top edge fading once it fills.
  const preview = thought.getByTestId("thought-preview");
  await expect(preview).toBeVisible();
  await expect(preview).toContainText("Step", { timeout: 15_000 });
  const box = await preview.boundingBox();
  expect(box?.height ?? 0).toBeLessThanOrEqual(112);
  await expect(preview).toHaveAttribute("data-full", "true", { timeout: 15_000 });
  expect(await preview.evaluate((el) => getComputedStyle(el).maskImage || getComputedStyle(el).webkitMaskImage)).toContain("linear-gradient");
  await expect.poll(() =>
    preview.locator(".thought-preview-scroll").evaluate((el) => el.scrollHeight <= el.clientHeight + 1 || el.scrollTop + el.clientHeight >= el.scrollHeight - 2),
  ).toBe(true);
  await expect(thought.getByTestId("thought-content")).toHaveCount(0);

  // When the turn ends the effect is gone and the block folds back to its muted title.
  await waitForIdle(page);
  await expect(thought).toHaveAttribute("data-streaming", "false");
  await expect(thought.getByTestId("thought-title")).toHaveText("Thinking");
  await expect(thought.getByTestId("thinking-liquid")).toHaveCount(0);
  await expect(thought.getByTestId("thinking-progress-bar")).toHaveCount(0);
  await expect(thought.getByTestId("thought-preview")).toHaveCount(0);
  await expect(sparkle).toHaveAttribute("data-turns", "false");
  await expect(sparkle).toHaveAttribute("data-animated", "false");
  expect(await sparkle.locator("linearGradient").count()).toBe(0);
  expect(await sparkle.locator("path").getAttribute("fill")).toBe("currentColor");
  expect(await sparkle.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");

  await thought.getByTestId("thought-header").click();
  const content = thought.getByTestId("thought-content");
  await expect(content).toBeVisible();
  await expect(content).toContainText("Step");
  expect(await content.locator(".thought-scroll").evaluate((el) => getComputedStyle(el).maxHeight)).toBe("360px");
});

test("a running command shows the blue execution effect and fails cleanly when stopped", async () => {
  const { page } = await start();
  await sendPrompt(page, "fixture:wait");
  const tool = page.getByTestId("tool-call").first();
  await expect(tool).toHaveAttribute("data-tone", "running", { timeout: 15_000 });
  await expect(tool.getByTestId("tool-status")).toHaveText("in progress");
  await expect(tool.getByTestId("tool-title")).toHaveText("Preview desktop fixture");
  const tint = await cssVarColor(page, "--executing-tint");
  expect(await tool.getByTestId("tool-status").evaluate((el) => getComputedStyle(el).color)).toBe(tint);

  // The status icon is replaced by the blue arc spinner.
  const spinner = tool.getByTestId("tool-spinner");
  await expect(spinner).toBeVisible();
  await expect(spinner).toHaveAttribute("data-animated", "true");
  expect(await spinner.evaluate((el) => getComputedStyle(el).animationName)).toBe("thinking-turn");
  expect(await spinner.evaluate((el) => getComputedStyle(el).animationDuration)).toBe("0.9s");
  expect(await spinner.evaluate((el) => getComputedStyle(el).color)).toBe(tint);

  const liquid = tool.getByTestId("executing-liquid");
  await expect(liquid).toBeVisible();
  await expect(liquid).toHaveAttribute("data-kind", "executing");
  expect(await liquid.locator(".thinking-liquid-layer").evaluateAll((layers) => layers.map((layer) => getComputedStyle(layer).animationName)))
    .toEqual(["thinking-sweep", "thinking-sweep", "thinking-sweep"]);
  const gradient = await liquid.evaluate((el) => getComputedStyle(el).getPropertyValue("--thinking-gradient"));
  expect(gradient).toContain("#3366ff");
  expect(gradient).toContain("#47dbfa");

  // Stopping the turn leaves the unfinished call red and folded over its empty output.
  await page.getByTestId("stop-button").click();
  await expect(tool).toHaveAttribute("data-tone", "failed", { timeout: 15_000 });
  await expect(tool.getByTestId("tool-status")).toHaveText("failed");
  const red = await cssVarColor(page, "--c-red");
  expect(await tool.getByTestId("tool-status").evaluate((el) => getComputedStyle(el).color)).toBe(red);
  await expect(tool.getByTestId("tool-spinner")).toHaveCount(0);
  await expect(tool.getByTestId("executing-liquid")).toHaveCount(0);
  expect(await tool.locator(".tool-card").evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");
  await tool.getByTestId("tool-header").click();
  await expect(tool.getByTestId("tool-no-output")).toHaveText("No additional output.");
});

test("a completed command turns green and opens to its output", async () => {
  const { page } = await start();
  await sendPrompt(page, "hello there");
  await waitForIdle(page);
  const tool = page.getByTestId("tool-call").first();
  await expect(tool).toHaveAttribute("data-tone", "completed");
  await expect(tool.getByTestId("tool-status")).toHaveText("completed");
  const green = await cssVarColor(page, "--c-green");
  expect(await tool.getByTestId("tool-status").evaluate((el) => getComputedStyle(el).color)).toBe(green);
  await expect(tool.getByTestId("tool-spinner")).toHaveCount(0);
  await expect(tool.getByTestId("executing-liquid")).toHaveCount(0);
  expect(await tool.locator(".tool-card").evaluate((el) => getComputedStyle(el).boxShadow)).not.toBe("none");

  await tool.getByTestId("tool-header").click();
  const detail = tool.getByTestId("tool-detail");
  await expect(detail).toBeVisible();
  await expect(detail).toContainText("Offline fixture completed");
  expect(await detail.locator("pre").evaluate((el) => getComputedStyle(el).maxHeight)).toBe("260px");
  expect(await detail.locator("pre").evaluate((el) => getComputedStyle(el).whiteSpace)).toBe("pre");
});

test("Reduce Motion keeps the thinking colours still", async () => {
  const { page } = await start({ CROK_FIXTURE_THINK_SECONDS: "5" });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await sendPrompt(page, "fixture:think");
  const thought = page.getByTestId("thought").first();
  await expect(thought).toHaveAttribute("data-streaming", "true", { timeout: 15_000 });
  await expect(thought.getByTestId("thinking-liquid")).toHaveAttribute("data-animated", "false");
  await expect(thought.getByTestId("thinking-progress-bar")).toHaveAttribute("data-animated", "false");
  const sparkle = thought.getByTestId("thinking-sparkle");
  await expect(sparkle).toHaveAttribute("data-turns", "true");
  await expect(sparkle).toHaveAttribute("data-animated", "false");
  expect(await sparkle.locator("linearGradient").count()).toBe(1);

  const animations = await thought.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>(".thinking-liquid-layer, .thinking-progress-segment, .thinking-progress-gradient")]
      .map((node) => getComputedStyle(node).animationName),
  );
  expect(animations.length).toBeGreaterThan(0);
  expect(animations.every((name) => name === "none")).toBe(true);
  const widths = await thought.locator(".thinking-progress-segment").evaluate((el) => ({
    segment: el.getBoundingClientRect().width,
    track: el.parentElement?.getBoundingClientRect().width ?? 0,
  }));
  expect(widths.track).toBeGreaterThan(0);
  expect(widths.segment).toBeCloseTo(widths.track, 0);
});
