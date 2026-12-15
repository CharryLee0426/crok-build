/**
 * The LaTeX scanner that runs before Markdown parsing (math.ts), held to the Mac's Markdown math
 * (MarkdownInlineParser.findMathCloser and the block rules) with the cases of MarkdownMathTests. The Mac
 * parses math inside its Markdown parser; here a span becomes a placeholder, inline or display, so each
 * Mac case is stated as the spans it yields. Where the two designs differ (see the end), the case is
 * stated as Windows renders it.
 */
import { describe, expect, it } from "vitest";
import { DISPLAY_CLOSE, DISPLAY_OPEN, extractMath, INLINE_CLOSE, INLINE_OPEN, PLACEHOLDER, restoreMathSource } from "@shared/math";

const I = (tex: string) => ({ tex, display: false });
const D = (tex: string) => ({ tex, display: true });
const spans = (source: string) => extractMath(source).math.map(({ tex, display }) => ({ tex, display }));
const inline = (n: number) => `${INLINE_OPEN}${n}${INLINE_CLOSE}`;
const display = (n: number) => `${DISPLAY_OPEN}${n}${DISPLAY_CLOSE}`;

describe("inline $…$ (MarkdownMathTests)", () => {
  it.each([
    ["$x$", [I("x")]],
    ["$a+b=c$", [I("a+b=c")]],
    ["$\\frac{1}{2}$", [I("\\frac{1}{2}")]],
    ["$E = mc^2$.", [I("E = mc^2")]],
    ["so $x$, $y$ and $z$", [I("x"), I("y"), I("z")]],
    ["$a_1 * b_2 * c$", [I("a_1 * b_2 * c")]],
    ["$\\{x\\}$", [I("\\{x\\}")]],
    ["$*a*$ and _b_", [I("*a*")]],
    ["$[a](b)$", [I("[a](b)")]],
    ["$<b>$", [I("<b>")]],
    ["$a \\\\ b$", [I("a \\\\ b")]],
    ["$a\\$b$", [I("a\\$b")]],
    ["\\$5 and $x$", [I("x")]],
    ["$x$ and `y`", [I("x")]],
  ])("%j", (source, expected) => {
    expect(spans(source)).toEqual(expected);
  });

  it.each([
    "costs $5 and $10",
    "between $5 and $10.",
    "$ 5 dollars $",
    "price: $20",
    "$x $",
    "$$",
    "a $ b",
    "$x$1",
    "$x$2",
    "\\$x\\$",
    "`$x$`",
    "`$` and `$`",
    "$a `b$` c",
    "a $x\n\ny$ b",
  ])("money, code and lone dollars stay text: %j", (source) => {
    expect(extractMath(source)).toEqual({ text: source, math: [] });
  });

  it("lets the first $ after the opener decide, so money does not swallow the math after it", () => {
    expect(spans("$x$1 and $y$")).toEqual([I("y")]);
    expect(extractMath("$x$1 and $y$").text).toBe(`$x$1 and ${inline(0)}`);
    expect(spans("The cost is $5 per unit and the value is $x$.")).toEqual([I("x")]);
    expect(extractMath("The cost is $5 per unit and the value is $x$.").text).toBe(`The cost is $5 per unit and the value is ${inline(0)}.`);
    expect(spans("It costs $5.\nThen $y$ grows.")).toEqual([I("y")]);
    expect(spans("$a $b$")).toEqual([I("b")]);
    expect(spans("costs $5, then $x$")).toEqual([I("x")]);
  });

  it("keeps \\( \\) inline and \\[ \\] display", () => {
    expect(spans("\\(a^2\\) and \\[b^2\\]")).toEqual([I("a^2"), D("b^2")]);
    expect(spans("\\(  x  \\)")).toEqual([I("x")]);
    expect(extractMath("see \\(x").text).toBe("see \\(x");
    expect(spans("\\\\(x\\\\)")).toEqual([]);
  });
});

describe("display $$…$$ (MarkdownMathTests)", () => {
  it.each([
    ["$$\nx = 1\n$$", [D("x = 1")]],
    ["$$\n\\sum_{i=1}^n i\n= \\frac{n(n+1)}{2}\n$$\n", [D("\\sum_{i=1}^n i\n= \\frac{n(n+1)}{2}")]],
    ["$$ x = 1 $$", [D("x = 1")]],
    ["$$x = 1\ny = 2$$", [D("x = 1\ny = 2")]],
    ["   $$\n   a\n   $$", [D("a")]],
    ["The formula is:\n$$\nE = mc^2\n$$\nwhere E is energy.", [D("E = mc^2")]],
    ["1. Compute $x^2$:\n   $$\n   x^2 = 4\n   $$\n2. Done", [I("x^2"), D("x^2 = 4")]],
    ["- item\n\n  $$\n  a+b\n  $$\n- next", [D("a+b")]],
    ["> $$\n> x\n> $$\n> and $y$", [D("x"), I("y")]],
  ])("%j", (source, expected) => {
    expect(spans(source)).toEqual(expected);
  });

  it("puts a display block on a line of its own and keeps the text around it", () => {
    const { text, math } = extractMath("The formula is:\n$$\nE = mc^2\n$$\nwhere E is energy.");
    expect(text).toBe(`The formula is:\n${display(0)}\nwhere E is energy.`);
    expect(math[0].source).toBe("$$\nE = mc^2\n$$");
  });

  it("leaves an unclosed block, or one a blank line cuts, as text", () => {
    for (const source of ["$$\nx = ", "Intro\n\n$$\n\\frac{a}{b}", "$$\nx = 1\n\nNext paragraph"]) {
      expect(extractMath(source)).toEqual({ text: source, math: [] });
    }
  });

  it("reads $$ inside a paragraph as math in the line, keeping its delimiters in the source", () => {
    expect(spans("so $$x^2$$ holds")).toEqual([I("x^2")]);
    expect(spans("$$ a $$ and $$b$$")).toEqual([I("a"), I("b")]);
    expect(spans("The formula $$\nx = 1\n$$ is nice")).toEqual([I("x = 1")]);
    expect(spans("Formula $$x\n$$\nafter")).toEqual([I("x")]);
    expect(extractMath("so $$x^2$$ holds").math[0].source).toBe("$$x^2$$");
  });

  it("strips the quote markers of a quoted block's lines", () => {
    expect(spans("> > $$\n> > a\n> > b\n> > $$")).toEqual([D("a\nb")]);
    expect(extractMath("> $$\n> a\n> $$").text).toBe(`> ${display(0)}`);
  });
});

describe("tables, fences and code", () => {
  it("finds math in table cells and leaves money there (testMathInTables)", () => {
    const source = "| f | value |\n|---|---|\n| $x^2$ | $\\frac{1}{2}$ |\n| cost | $5 |";
    expect(spans(source)).toEqual([I("x^2"), I("\\frac{1}{2}")]);
    expect(extractMath(source).text).toBe(`| f | value |\n|---|---|\n| ${inline(0)} | ${inline(1)} |\n| cost | $5 |`);
    expect(spans("| $a|b$ | c |")).toEqual([I("a|b")]);
  });

  it("copies fenced code untouched, in lists and quotes, with tilde fences and longer closers", () => {
    for (const source of ["```\n$y$\n```", "- item\n  ```sh\n  echo $x$\n  ```\n", "> ```\n> $a$\n> ```", "```latex\n$$\nx\n$$\n```"]) {
      expect(extractMath(source)).toEqual({ text: source, math: [] });
    }
    expect(spans("~~~\n$a$\n~~~\n$b$")).toEqual([I("b")]);
    expect(spans("````\n```\n$a$\n````\n$b$")).toEqual([I("b")]);
    expect(spans("```x``` then $y$")).toEqual([I("y")]);
  });

  it("keeps code spans whole, even double-backtick ones and unclosed ticks", () => {
    expect(spans("``a ` $x$ `` and $y$")).toEqual([I("y")]);
    expect(spans("an unclosed ` tick then $z$")).toEqual([I("z")]);
    expect(spans("$a `b` c$")).toEqual([]);
  });
});

describe("placeholders", () => {
  it("numbers each span in order and keeps its source", () => {
    const { text, math } = extractMath("Area $\\pi r^2$ and\n$$\nE = mc^2\n$$\n");
    expect(text).toBe(`Area ${inline(0)} and\n${display(1)}\n`);
    expect(math).toEqual([
      { tex: "\\pi r^2", display: false, source: "$\\pi r^2$" },
      { tex: "E = mc^2", display: true, source: "$$\nE = mc^2\n$$" },
    ]);
    expect([...text.matchAll(PLACEHOLDER)].map((m) => [m[1], m[2]])).toEqual([["0", undefined], [undefined, "1"]]);
  });

  it("reads CRLF and CR line ends as LF", () => {
    expect(extractMath("a\r\n$x$\rb").text).toBe(`a\n${inline(0)}\nb`);
    expect(spans("$$\r\nx\r\n$$")).toEqual([D("x")]);
  });

  it("keeps a trailing backslash and backslash escapes", () => {
    expect(extractMath("ends with \\").text).toBe("ends with \\");
    expect(extractMath("line \\\nnext").text).toBe("line \\\nnext");
    expect(extractMath("\\*not em\\*").text).toBe("\\*not em\\*");
  });

  it("restores each placeholder's source, where math cannot render", () => {
    const { text, math } = extractMath("url https://x.dev/$a$b and $$\ny\n$$");
    expect(restoreMathSource(text, math)).toBe("url https://x.dev/$a$b and $$\ny\n$$");
    expect(restoreMathSource("plain", [])).toBe("plain");
    expect(restoreMathSource(`a ${inline(5)}`, [{ tex: "x", display: false, source: "$x$" }])).toBe(`a ${inline(5)}`);
  });

  it("round-trips every source", () => {
    const sources = [
      "Euler: $e^{i\\pi}+1=0$.",
      "\\(a^2\\) and \\[b^2\\]",
      "> $$\n> a\n> $$",
      "| $a|b$ | c |",
      "mixed $x$ `code $y$` and $$z$$",
      "$x$1 and $y$",
      "The cost is $5 per unit and the value is $x$.",
      "1. Compute $x^2$:\n   $$\n   x^2 = 4\n   $$\n2. Done",
    ];
    for (const source of sources) {
      const { text, math } = extractMath(source);
      expect(restoreMathSource(text, math)).toBe(source);
    }
  });
});

describe("where Windows and the Mac differ by design", () => {
  // The Mac's inline parser lets `$…$` run onto the next line of a paragraph; the shared scanner keeps
  // inline math on one line, as the web, iOS and Android apps do.
  it("keeps inline $…$ on one line", () => {
    expect(spans("where $a +\nb$ holds")).toEqual([]);
  });
});
