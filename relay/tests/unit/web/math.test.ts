import { describe, expect, it } from "vitest";
import {
  DISPLAY_CLOSE,
  DISPLAY_OPEN,
  extractMath,
  INLINE_CLOSE,
  INLINE_OPEN,
  restoreMathSource,
} from "@/lib/math";

/**
 * The LaTeX scanner that runs before Markdown parsing (lib/math.ts), with the test vectors the iOS and Android apps
 * share: what counts as inline and display math, what stays text (money, shell variables, code, fences, escapes), and
 * how placeholders go back to their source where math cannot render.
 */

const I = (tex: string) => ({ tex, display: false });
const D = (tex: string) => ({ tex, display: true });
const spans = (source: string) => extractMath(source).math.map(({ tex, display }) => ({ tex, display }));
const inline = (n: number) => `${INLINE_OPEN}${n}${INLINE_CLOSE}`;
const display = (n: number) => `${DISPLAY_OPEN}${n}${DISPLAY_CLOSE}`;

describe("extractMath: the shared test vectors", () => {
  it.each([
    ["Euler: $e^{i\\pi}+1=0$.", [I("e^{i\\pi}+1=0")]],
    ["costs $5 and $10", []],
    ["echo $HOME and $PATH", []],
    ["$ x $", []],
    ["$x$5", []],
    ["the $x$-axis", [I("x")]],
    ["\\$5 and \\$6", []],
    ["`$x$` and\n\n```\n$y$\n```", []],
    ["\\(a^2\\) and \\[b^2\\]", [I("a^2"), D("b^2")]],
    ["$$\n\\int_0^1 x\\,dx\n$$", [D("\\int_0^1 x\\,dx")]],
    ["a $$x$$ b", [I("x")]],
    ["> $$\n> a\n> $$", [D("a")]],
    ["| $a|b$ | c |", [I("a|b")]],
    ["$$\n\\frac{a}{", []],
  ])("%j", (source, expected) => {
    expect(spans(source)).toEqual(expected);
  });

  it.each(["costs $5 and $10", "echo $HOME and $PATH", "$ x $", "\\$5 and \\$6", "`$x$` and\n\n```\n$y$\n```", "$$\n\\frac{a}{"])(
    "leaves text without math unchanged: %j",
    (source) => {
      expect(extractMath(source).text).toBe(source);
    },
  );
});

describe("extractMath: placeholders", () => {
  it("replaces each span with a numbered placeholder and keeps the source", () => {
    const { text, math } = extractMath("Area $\\pi r^2$ and\n$$\nE = mc^2\n$$\n");
    expect(text).toBe(`Area ${inline(0)} and\n${display(1)}\n`);
    expect(math).toEqual([
      { tex: "\\pi r^2", display: false, source: "$\\pi r^2$" },
      { tex: "E = mc^2", display: true, source: "$$\nE = mc^2\n$$" },
    ]);
  });

  it("keeps display math inside a quote in the quote", () => {
    expect(extractMath("> $$\n> a\n> $$").text).toBe(`> ${display(0)}`);
  });

  it("normalizes CRLF line ends first", () => {
    expect(extractMath("a\r\n$x$\rb").text).toBe(`a\n${inline(0)}\nb`);
  });

  it("trims the TeX and skips spans that are empty after trimming", () => {
    expect(spans("\\(  x  \\)")).toEqual([I("x")]);
    expect(spans("\\(   \\) and $$ $$")).toEqual([]);
  });
});

describe("extractMath: what stays text", () => {
  it("copies fences inside list items and quotes untouched", () => {
    const fenced = "- item\n  ```sh\n  echo $x$\n  ```\n";
    expect(extractMath(fenced).text).toBe(fenced);
    const quoted = "> ```\n> $a$\n> ```";
    expect(extractMath(quoted).text).toBe(quoted);
  });

  it("knows tilde fences and needs a long enough closing fence", () => {
    expect(spans("~~~\n$a$\n~~~\n$b$")).toEqual([I("b")]);
    expect(spans("````\n```\n$a$\n````\n$b$")).toEqual([I("b")]);
  });

  it("reads ```x``` on one line as a code span, not a fence", () => {
    expect(spans("```x``` then $y$")).toEqual([I("y")]);
  });

  it("keeps code spans whole, including double-backtick spans", () => {
    expect(spans("``a ` $x$ `` and $y$")).toEqual([I("y")]);
    expect(spans("an unclosed ` tick then $z$")).toEqual([I("z")]);
  });

  it("does not run inline math across a code span", () => {
    expect(spans("$a `b` c$")).toEqual([]);
  });

  it("treats \\\\( as an escaped backslash", () => {
    expect(spans("\\\\(x\\\\)")).toEqual([]);
  });

  it("never spans a blank line", () => {
    expect(spans("$$\na\n\nb\n$$")).toEqual([]);
    expect(spans("\\(a\n\nb\\)")).toEqual([]);
    expect(spans("\\(a\n>\nb\\)")).toEqual([]);
  });

  it("leaves an unclosed \\( literal", () => {
    expect(extractMath("see \\(x").text).toBe("see \\(x");
  });

  it("does not close inline math before a digit or after a space", () => {
    expect(spans("$a $b$")).toEqual([I("a $b")]);
    expect(spans("$5 to $6")).toEqual([]);
  });

  it("allows an escaped dollar inside inline math", () => {
    expect(spans("$a\\$b$")).toEqual([I("a\\$b")]);
  });

  it("keeps a trailing backslash", () => {
    expect(extractMath("ends with \\").text).toBe("ends with \\");
    expect(extractMath("line \\\nnext").text).toBe("line \\\nnext");
  });

  it("reads $$ in the middle of a line as inline, and display only on a line of its own", () => {
    expect(spans("1. $$x$$")).toEqual([D("x")]);
    expect(spans("$$x$$ tail")).toEqual([I("x")]);
    expect(spans("- $$\n  y\n  $$")).toEqual([D("y")]);
  });

  it("strips continuation quote markers from display math", () => {
    expect(spans("> > $$\n> > a\n> > b\n> > $$")).toEqual([D("a\nb")]);
  });
});

describe("restoreMathSource", () => {
  it("puts each placeholder's source back", () => {
    const { text, math } = extractMath("url https://x.dev/$a$b and $$\ny\n$$");
    expect(restoreMathSource(text, math)).toBe("url https://x.dev/$a$b and $$\ny\n$$");
  });

  it("returns the text unchanged without math or placeholders", () => {
    expect(restoreMathSource("plain", [])).toBe("plain");
    expect(restoreMathSource("plain", [{ tex: "x", display: false, source: "$x$" }])).toBe("plain");
  });

  it("keeps a placeholder whose span is unknown", () => {
    expect(restoreMathSource(`a ${inline(5)}`, [{ tex: "x", display: false, source: "$x$" }])).toBe(`a ${inline(5)}`);
  });

  it("round-trips any source", () => {
    const sources = [
      "Euler: $e^{i\\pi}+1=0$.",
      "\\(a^2\\) and \\[b^2\\]",
      "> $$\n> a\n> $$",
      "| $a|b$ | c |",
      "mixed $x$ `code $y$` and $$z$$",
    ];
    for (const source of sources) {
      const { text, math } = extractMath(source);
      expect(restoreMathSource(text, math)).toBe(source);
    }
  });
});
