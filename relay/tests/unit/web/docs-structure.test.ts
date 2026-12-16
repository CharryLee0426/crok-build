import { describe, expect, it } from "vitest";
import {
  alignedSlugs,
  compareStructure,
  githubSlug,
  headings,
  headingText,
  inlineCode,
  linkTargets,
  proseLanguage,
  scanLines,
  Slugger,
  tableRows,
} from "@/lib/docs/structure";

/**
 * How the online docs read a guide's shape without a Markdown parser (lib/docs/structure.ts): headings with GitHub's
 * anchors, fenced code, link targets and table rows, the comparison that keeps translations in line with the English
 * guide, and the language a guide's prose is written in.
 */

const md = (...lines: string[]) => lines.join("\n");

describe("githubSlug", () => {
  it.each([
    ["Getting Started", "getting-started"],
    ["MCP & OAuth", "mcp--oauth"],
    ["/rewind (alias: /undo)", "rewind-alias-undo"],
    ["Tasks pane (Ctrl+G)", "tasks-pane-ctrlg"],
    ["config.toml", "configtoml"],
    ["snake_case stays", "snake_case-stays"],
    ["Über Hooks", "über-hooks"],
    ["基本交互", "基本交互"],
    ["入力 / 出力の契約", "入力--出力の契約"],
  ])("%j → %j", (text, slug) => {
    expect(githubSlug(text)).toBe(slug);
  });
});

describe("Slugger", () => {
  it("numbers repeated headings the way GitHub does", () => {
    const slugger = new Slugger();
    expect(["Examples", "Examples", "Examples", "Examples 1"].map((t) => slugger.slug(t))).toEqual([
      "examples",
      "examples-1",
      "examples-2",
      "examples-1-1",
    ]);
  });
});

describe("headingText", () => {
  it("reduces inline Markdown to its words", () => {
    expect(headingText("`/rewind` (alias: `/undo`)")).toBe("/rewind (alias: /undo)");
    expect(headingText("**Bold** and *italic* and _under_")).toBe("Bold and italic and under");
    expect(headingText("[Hooks](10-hooks.md) overview")).toBe("Hooks overview");
    expect(headingText("Press <kbd>Ctrl</kbd>+<kbd>G</kbd>")).toBe("Press Ctrl+G");
  });

  it("keeps placeholders that are not HTML and drops an explicit anchor", () => {
    expect(headingText("`/cd [path]` and <name>")).toBe("/cd [path] and <name>");
    expect(headingText("Réglages {#settings}")).toBe("Réglages");
  });
});

describe("scanLines", () => {
  it("separates prose from fenced code of either kind", () => {
    const { prose, fences } = scanLines(md("intro", "```bash", "# not a heading", "```", "~~~", "x", "~~~", "outro"));
    expect(prose.map((p) => p.text)).toEqual(["intro", "outro"]);
    expect(prose.map((p) => p.line)).toEqual([0, 7]);
    expect(fences).toEqual(["bash\n# not a heading", "\nx"]);
  });

  it("closes a fence only with a marker at least as long as the opening one", () => {
    const { prose, fences } = scanLines(md("````md", "```", "inside", "```", "````", "after"));
    expect(fences).toEqual(["md\n```\ninside\n```"]);
    expect(prose.map((p) => p.text)).toEqual(["after"]);
  });

  it("counts an unclosed fence as code to the end", () => {
    expect(scanLines(md("a", "```", "b")).fences).toEqual(["\nb"]);
  });

  it("reads CRLF files like LF ones", () => {
    expect(scanLines("a\r\n```\r\nb\r\n```\r\nc").prose.map((p) => p.text)).toEqual(["a", "c"]);
  });
});

describe("headings", () => {
  it("lists ATX headings outside code with their depth, line and anchor", () => {
    const list = headings(md("# Title", "", "## First Steps ##", "```", "## inside code", "```", "### `crok -p`", "## First Steps"));
    expect(list).toEqual([
      { depth: 1, text: "Title", slug: "title", line: 0 },
      { depth: 2, text: "First Steps", slug: "first-steps", line: 2 },
      { depth: 3, text: "crok -p", slug: "crok--p", line: 6 },
      { depth: 2, text: "First Steps", slug: "first-steps-1", line: 7 },
    ]);
  });

  it("takes an explicit {#anchor} as written", () => {
    expect(headings("## Démarrage {#first-steps}")[0]).toMatchObject({ text: "Démarrage", slug: "first-steps" });
  });

  it("ignores lines that only look like headings", () => {
    expect(headings(md("#hashtag", "    # indented code", "\\# escaped"))).toEqual([]);
  });
});

describe("alignedSlugs", () => {
  const english = headings(md("# Hooks", "## Matchers", "### Examples"));

  it("gives a translation with the same outline the English anchors", () => {
    expect(alignedSlugs(english, headings(md("# フック", "## マッチャー", "### 例")))).toEqual(["hooks", "matchers", "examples"]);
  });

  it("keeps the translation's own anchors when the outline differs", () => {
    expect(alignedSlugs(english, headings(md("# フック", "## マッチャー")))).toEqual(["フック", "マッチャー"]);
    expect(alignedSlugs(english, headings(md("# フック", "### マッチャー", "### 例")))).toEqual(["フック", "マッチャー", "例"]);
  });
});

describe("linkTargets, tableRows and inlineCode", () => {
  const text = md(
    "See [Hooks](10-hooks.md#matchers) and ![shot](img/a.png \"title\").",
    "Not `[code](x.md)`, and <https://example.com> is an autolink.",
    "| a | b |",
    "|---|---|",
    "| [c](<11-custom-models.md>) | `d` |",
    "```",
    "[fenced](y.md) | row",
    "```",
  );

  it("finds link and image targets in prose, in order", () => {
    expect(linkTargets(text)).toEqual(["10-hooks.md#matchers", "img/a.png", "11-custom-models.md"]);
  });

  it("counts table rows outside code", () => {
    expect(tableRows(text)).toBe(3);
  });

  it("lists inline code spans", () => {
    expect(inlineCode(text)).toEqual(["[code](x.md)", "d"]);
    expect(inlineCode("Use `` a`b `` here")).toEqual([" a`b "]);
  });
});

describe("compareStructure", () => {
  const english = md(
    "# Hooks",
    "Intro with [a link](10-hooks.md).",
    "## Setup",
    "```toml",
    "[hooks]",
    "```",
    "| key | value |",
    "|---|---|",
  );

  it("accepts a translation with the same shape", () => {
    const french = md("# Hooks", "Intro avec [un lien](10-hooks.md).", "## Mise en place", "```toml", "[hooks]", "```", "| clé | valeur |", "|---|---|");
    expect(compareStructure(english, french)).toEqual([]);
  });

  it("reports a heading at another level", () => {
    const problems = compareStructure(english, english.replace("## Setup", "### Setup"));
    expect(problems.map((p) => p.kind)).toEqual(["headings"]);
    expect(problems[0].detail).toContain("first difference at heading 2");
  });

  it("reports a missing or extra heading", () => {
    expect(compareStructure(english, english.replace("## Setup\n", "")).map((p) => p.kind)).toEqual(["headings"]);
    expect(compareStructure(english, `${english}\n## Extra`).map((p) => p.kind)).toEqual(["headings"]);
  });

  it("reports changed or missing code", () => {
    expect(compareStructure(english, english.replace("[hooks]", "[crochets]")).map((p) => p.kind)).toEqual(["code"]);
    expect(compareStructure(english, english.replace("```toml\n[hooks]\n```\n", "")).map((p) => p.kind)).toEqual(["code"]);
  });

  it("reports a changed link target and a lost table row", () => {
    expect(compareStructure(english, english.replace("10-hooks.md", "10-hooks.md#setup")).map((p) => p.kind)).toEqual(["links"]);
    expect(compareStructure(english, english.replace("|---|---|", "")).map((p) => p.kind)).toEqual(["tables"]);
  });
});

describe("proseLanguage", () => {
  it.each([
    ["en", "When you run the command, the agent reads your files and asks before it can edit them for you."],
    ["es", "Cuando ejecutas el comando, el agente lee los archivos y te pregunta antes de editar para que puedas revisar los cambios con calma."],
    ["fr", "Lorsque vous lancez la commande, l'agent lit les fichiers et vous demande avant de les modifier pour que vous puissiez vérifier."],
    ["de", "Wenn Sie den Befehl ausführen, liest der Agent die Dateien und fragt, bevor er sie ändert, damit Sie die Änderungen prüfen können."],
  ] as const)("tells %s from its common words", (lang, sentence) => {
    expect(proseLanguage(sentence)).toBe(lang);
  });

  it("tells Japanese by its kana and Chinese by Han characters without kana", () => {
    expect(proseLanguage("コマンドを実行すると、エージェントはファイルを読み、編集する前に確認します。変更はいつでも元に戻せます。")).toBe("ja");
    expect(proseLanguage("运行命令后，智能体会读取你的文件，并在编辑之前先询问你。你可以随时查看并撤销这些更改，也可以在设置里调整权限。")).toBe("zh-Hans");
  });

  it("leaves code, inline code and link targets out", () => {
    const chinese = md(
      "运行命令后，智能体会读取你的文件，并在编辑之前先询问你。你可以随时查看并撤销这些更改，也可以在设置里调整权限。",
      "```bash",
      "the and to of is you for that with it this are when your can or an be on from",
      "```",
      "参见 [the and to of](the-and-to-of.md) 和 `the and to of is you`。",
    );
    expect(proseLanguage(chinese)).toBe("zh-Hans");
  });
});
