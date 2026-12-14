import { afterEach, describe, expect, it, vi } from "vitest";
import { DOODLES } from "@/lib/doodles";
import type { DoodleName } from "@/lib/doodles";
import { DICTIONARIES } from "@/lib/i18n";
import {
  GRADIENT_POINTS,
  gradientCanvas,
  layoutGlyphs,
  paintTheme,
  THEME_NONE,
  THEME_PHOTO,
  themeById,
  THEMES,
  themeVars,
} from "@/lib/themes";

/**
 * Session themes (lib/themes.ts) and their doodles (lib/doodles.ts): every theme is complete and named in the
 * dictionary, its doodles exist and are well-formed path data, the CSS variables follow light and dark, the doodle
 * layout is the same on every load, and the gradient and painter draw onto a canvas (a recording fake here: Node has
 * no canvas).
 */

const HEX = /^#[0-9A-F]{6}$/i;

describe("DOODLES", () => {
  it("are SVG path data: a move first, then only path commands and numbers", () => {
    for (const [name, d] of Object.entries(DOODLES)) {
      expect(d, name).toMatch(/^M/);
      expect(d, name).toMatch(/^[MmLlHhVvCcSsQqTtAaZz0-9.,\s-]+$/);
      expect(d, name).not.toMatch(/NaN|Infinity|undefined/);
    }
  });

  it("round generated numbers to two decimals", () => {
    for (const name of ["hexagon", "octagon", "seal", "ladybug", "pollen"] as const) {
      for (const number of DOODLES[name].match(/-?\d*\.\d+/g) ?? []) {
        expect(number.split(".")[1].length, `${name}: ${number}`).toBeLessThanOrEqual(2);
      }
    }
  });

  it("draws regular polygons with the right number of corners", () => {
    expect(DOODLES.hexagon.match(/[ML]/g)).toHaveLength(6);
    expect(DOODLES.octagon.match(/[ML]/g)).toHaveLength(8);
    // The seal is a 12-point star (24 corners) plus its check mark (one more move, then relative lines).
    expect(DOODLES.seal.match(/[ML]/g)).toHaveLength(24 + 1);
  });
});

describe("THEMES", () => {
  it("has unique ids, No Theme first and Photo last", () => {
    const ids = THEMES.map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids[0]).toBe(THEME_NONE);
    expect(ids[ids.length - 1]).toBe(THEME_PHOTO);
    expect(THEMES).toHaveLength(12);
  });

  it("names every theme in every language", () => {
    for (const theme of THEMES) {
      for (const [lang, dict] of Object.entries(DICTIONARIES)) {
        expect(dict[theme.name], `${lang}: ${theme.name}`).toBeTruthy();
      }
    }
  });

  it("gives every pattern theme light and dark colours and known doodles", () => {
    for (const theme of THEMES.filter((t) => t.kind === "pattern")) {
      expect(theme.emoji, theme.id).not.toBe("");
      expect(theme.glyphs.length, theme.id).toBeGreaterThanOrEqual(10);
      expect(new Set(theme.glyphs).size, theme.id).toBe(theme.glyphs.length);
      for (const glyph of theme.glyphs) expect(DOODLES, `${theme.id}: ${glyph}`).toHaveProperty(glyph);
      for (const variant of [theme.light, theme.dark]) {
        expect(variant, theme.id).toBeDefined();
        expect(variant!.colors).toHaveLength(4);
        for (const color of [...variant!.colors, variant!.out, variant!.outText, variant!.outMeta]) {
          expect(color, theme.id).toMatch(HEX);
        }
      }
    }
  });

  it("leaves No Theme and Photo without colours or doodles", () => {
    for (const id of [THEME_NONE, THEME_PHOTO]) {
      const theme = themeById(id);
      expect(theme.light).toBeUndefined();
      expect(theme.dark).toBeUndefined();
      expect(theme.glyphs).toEqual([]);
    }
  });
});

describe("themeById", () => {
  it("finds a theme, else falls back to No Theme", () => {
    expect(themeById("classic").id).toBe("classic");
    expect(themeById("nope").id).toBe(THEME_NONE);
    expect(themeById(null).id).toBe(THEME_NONE);
    expect(themeById(undefined).id).toBe(THEME_NONE);
  });
});

describe("themeVars", () => {
  it("sets nothing for No Theme", () => {
    expect(themeVars(themeById(THEME_NONE), false)).toEqual({});
    expect(themeVars(themeById(THEME_NONE), true)).toEqual({});
  });

  it("sets the person's bubble and the service capsules for a pattern theme", () => {
    const classic = themeById("classic");
    expect(themeVars(classic, false)).toEqual({
      "--service-bg": "rgb(0 0 0 / 0.22)",
      "--service-fg": "#ffffff",
      "--bubble-user": classic.light!.out,
      "--bubble-user-fg": classic.light!.outText,
      "--bubble-user-meta": classic.light!.outMeta,
    });
    expect(themeVars(classic, true)).toMatchObject({
      "--service-bg": "rgb(0 0 0 / 0.4)",
      "--bubble-user": classic.dark!.out,
      "--bubble-user-fg": "#FFFFFF",
    });
  });

  it("sets only the service capsules for the photo", () => {
    expect(themeVars(themeById(THEME_PHOTO), true)).toEqual({ "--service-bg": "rgb(0 0 0 / 0.4)", "--service-fg": "#ffffff" });
  });
});

describe("layoutGlyphs", () => {
  const classic = themeById("classic");

  it("is empty for a theme without doodles", () => {
    expect(layoutGlyphs(themeById(THEME_NONE), 400, 800)).toEqual([]);
  });

  it("is the same on every call (seeded by the theme id)", () => {
    expect(layoutGlyphs(classic, 400, 800)).toEqual(layoutGlyphs(classic, 400, 800));
    expect(layoutGlyphs(classic, 400, 800)).not.toEqual(layoutGlyphs(themeById("home"), 400, 800));
  });

  it("covers the area with a jittered grid one cell beyond each edge", () => {
    const glyphs = layoutGlyphs(classic, 400, 800);
    expect(glyphs).toHaveLength((Math.ceil(400 / 62) + 1) * (Math.ceil(800 / 62) + 1));
    for (const glyph of glyphs) {
      expect(classic.glyphs).toContain(glyph.name);
      expect(glyph.size).toBeGreaterThanOrEqual(22);
      expect(glyph.size).toBeLessThan(30);
      expect(Math.abs(glyph.angle)).toBeLessThanOrEqual((25 * Math.PI) / 180);
    }
    const first = glyphs[0];
    expect(Math.abs(first.x)).toBeLessThanOrEqual(12);
    expect(Math.abs(first.y - 31)).toBeLessThanOrEqual(12);
  });

  it("uses many different doodles", () => {
    const names = new Set(layoutGlyphs(classic, 800, 800).map((g) => g.name));
    expect(names.size).toBeGreaterThan(classic.glyphs.length / 2);
  });

  it("shrinks everything with the scale (theme cards)", () => {
    const full = layoutGlyphs(classic, 124, 124);
    const half = layoutGlyphs(classic, 62, 62, 0.5);
    expect(half).toHaveLength(full.length);
    half.forEach((glyph, i) => {
      expect(glyph.name).toBe(full[i].name);
      expect(glyph.size).toBeCloseTo(full[i].size / 2, 6);
      expect(glyph.x).toBeCloseTo(full[i].x / 2, 6);
      expect(glyph.angle).toBeCloseTo(full[i].angle, 6);
    });
  });
});

/** A canvas whose 2D context records what was drawn. */
function fakeCanvas() {
  const calls: string[] = [];
  const ctx = {
    calls,
    createImageData: (w: number, h: number) => ({ width: w, height: h, data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: vi.fn(),
    drawImage: vi.fn(() => calls.push("drawImage")),
    fillRect: vi.fn(() => calls.push("fillRect")),
    setTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    translate: vi.fn(),
    rotate: vi.fn(),
    scale: vi.fn(),
    stroke: vi.fn(() => calls.push("stroke")),
  } as Record<string, unknown> & { calls: string[] };
  const canvas = { width: 0, height: 0, getContext: vi.fn(() => ctx) };
  return { canvas, ctx };
}

describe("gradientCanvas and paintTheme", () => {
  let made: ReturnType<typeof fakeCanvas>[] = [];

  function stubDom(withContext = true) {
    made = [];
    vi.stubGlobal("document", {
      createElement: (tag: string) => {
        expect(tag).toBe("canvas");
        const fake = fakeCanvas();
        if (!withContext) fake.canvas.getContext = vi.fn(() => null as never);
        made.push(fake);
        return fake.canvas;
      },
    });
    vi.stubGlobal(
      "Path2D",
      class {
        constructor(public d: string) {}
      },
    );
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("mixes the four colours, nearest point strongest, fully opaque", () => {
    stubDom();
    const colors = ["#FF0000", "#00FF00", "#0000FF", "#FFFFFF"];
    const canvas = gradientCanvas(colors, 48, 64);
    expect(canvas.width).toBe(48);
    expect(canvas.height).toBe(64);
    const put = made[0].ctx.putImageData as ReturnType<typeof vi.fn>;
    expect(put).toHaveBeenCalledOnce();
    const image = put.mock.calls[0][0] as { data: Uint8ClampedArray; width: number };
    const pixel = (x: number, y: number) => {
      const col = Math.round(x * 47);
      const row = Math.round(y * 63);
      const at = (row * 48 + col) * 4;
      return Array.from(image.data.slice(at, at + 4));
    };
    for (let i = 0; i < image.data.length; i += 4) expect(image.data[i + 3]).toBe(255);
    const [rx, ry] = GRADIENT_POINTS[0];
    const red = pixel(rx, ry);
    expect(red[0]).toBeGreaterThan(200);
    expect(red[1]).toBeLessThan(60);
    const [bx, by] = GRADIENT_POINTS[2];
    const blue = pixel(bx, by);
    expect(blue[2]).toBeGreaterThan(200);
    expect(blue[0]).toBeLessThan(60);
  });

  it("returns a blank canvas when there is no 2D context", () => {
    stubDom(false);
    const canvas = gradientCanvas(["#000000", "#000000", "#000000", "#000000"]);
    expect(canvas.width).toBe(48);
  });

  it("paints light: the gradient, then the doodles stroked over it", () => {
    stubDom();
    const target = fakeCanvas();
    paintTheme(target.canvas as unknown as HTMLCanvasElement, themeById("classic"), false, 100, 200, 2);
    expect(target.canvas.width).toBe(200);
    expect(target.canvas.height).toBe(400);
    expect(target.ctx.calls[0]).toBe("drawImage");
    expect(target.ctx.calls.filter((c) => c === "stroke")).toHaveLength(layoutGlyphs(themeById("classic"), 100, 200).length);
    expect(target.ctx.strokeStyle).toBe("rgb(0 0 0 / 0.12)");
  });

  it("paints dark: a near-black base, the dim gradient, then the glowing doodles", () => {
    stubDom();
    const target = fakeCanvas();
    paintTheme(target.canvas as unknown as HTMLCanvasElement, themeById("game"), true, 50, 50, 1);
    expect(target.ctx.calls).toEqual(["fillRect", "drawImage", "drawImage"]);
    expect(target.ctx.fillStyle).toBe("#0B0D10");
    expect(target.ctx.globalAlpha).toBe(1);
    const glow = made.find((m) => m.ctx.calls.includes("stroke"));
    expect(glow?.ctx.strokeStyle).toBe("#ffffff");
    expect(glow?.ctx.globalCompositeOperation).toBe("source-in");
  });

  it("paints nothing for a theme without colours or an empty area", () => {
    stubDom();
    for (const [theme, w, h] of [
      [themeById(THEME_NONE), 100, 100],
      [themeById("classic"), 0, 100],
      [themeById("classic"), 100, 0.5],
    ] as const) {
      const target = fakeCanvas();
      paintTheme(target.canvas as unknown as HTMLCanvasElement, theme, false, w, h, 1);
      expect(target.ctx.calls).toEqual([]);
      expect(target.canvas.width).toBe(0);
    }
  });

  it("only resizes the canvas when its size changes", () => {
    stubDom();
    const target = fakeCanvas();
    let width = 30;
    let writes = 0;
    Object.defineProperty(target.canvas, "width", {
      get: () => width,
      set: (value: number) => {
        writes++;
        width = value;
      },
    });
    target.canvas.height = 40;
    paintTheme(target.canvas as unknown as HTMLCanvasElement, themeById("tulip"), false, 30, 40, 1);
    expect(writes).toBe(0);
    paintTheme(target.canvas as unknown as HTMLCanvasElement, themeById("tulip"), false, 31, 40, 1);
    expect(writes).toBe(1);
    expect(width).toBe(31);
  });

  it("looks up every doodle a theme uses", () => {
    stubDom();
    for (const theme of THEMES.filter((t) => t.kind === "pattern")) {
      const used = new Set(layoutGlyphs(theme, 600, 600).map((g) => g.name as DoodleName));
      for (const name of used) expect(typeof DOODLES[name]).toBe("string");
    }
  });
});
