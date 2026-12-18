/**
 * A guide's Markdown as React, rendered on the server: GitHub-flavoured Markdown (tables, task lists, strikethrough,
 * autolinks, footnotes) through react-markdown and remark-gfm, highlight.js for fenced code (lib/highlight.ts, as in the
 * chat), every heading with the English guide's anchor and a link to itself, links between guides rewritten to the
 * site's pages in the same language, and the guide's screenshots placed after the sections they show.
 *
 * Raw HTML is never rendered as HTML: a placeholder such as `<name>` in a guide shows as its text. Links only open for
 * http(s), mailto, the site's own pages and anchors; anything else is plain text.
 */
import type { Element, ElementContent } from "hast";
import NextLink from "next/link";
import type { ComponentProps, ReactNode } from "react";
import Markdown from "react-markdown";
import type { Components, ExtraProps } from "react-markdown";
import rehypeHighlight from "rehype-highlight";
import remarkGfm from "remark-gfm";
import { CopyButton } from "@/components/docs/CopyButton";
import { HIGHLIGHT } from "@/lib/highlight";
import { translate } from "@/lib/i18n";
import type { Lang } from "@/lib/i18n";
import type { DocPage } from "./content";
import { resolveDocLink } from "./links";
import { githubSlug } from "./structure";

export type MdNode = {
  type: string;
  depth?: number;
  value?: string;
  children?: MdNode[];
  position?: { start: { line: number } };
  data?: Record<string, unknown>;
};

/** Containers of blocks; raw HTML found there becomes a paragraph of text. */
const FLOW = new Set(["root", "blockquote", "listItem", "footnoteDefinition"]);
export const SCREENSHOT_DIR = "/docs/screenshots";

type Shot = DocPage["screenshots"][number];

function figureNode(shot: Shot, openLabel: string): MdNode {
  const src = `${SCREENSHOT_DIR}/${shot.src}`;
  const img: Element = {
    type: "element",
    tagName: "img",
    properties: { src, alt: shot.alt, width: shot.width, height: shot.height, loading: "lazy", decoding: "async" },
    children: [],
  };
  const link: Element = {
    type: "element",
    tagName: "a",
    properties: { href: src, className: ["docs-figure-link"], ariaLabel: openLabel },
    children: [img],
  };
  const caption: Element = { type: "element", tagName: "figcaption", properties: {}, children: [{ type: "text", value: shot.alt }] };
  return { type: "docsFigure", data: { hName: "figure", hProperties: { className: ["docs-figure"] }, hChildren: [link, caption] } };
}

/**
 * The mdast pass: drop the title (the page draws it), give each heading its anchor (by its line in the file, from
 * `anchors`; a heading the outline scan did not see gets GitHub's slug), turn block-level raw HTML into text, and insert
 * the screenshots: each after the first paragraph under the heading named by `after` ("" for the guide's top).
 */
function remarkDocs(options: { anchors: ReadonlyMap<number, string>; shots: readonly Shot[]; openLabel: string }) {
  const { anchors, shots, openLabel } = options;
  return (tree: MdNode) => {
    const root = tree.children ?? [];
    const titleAt = root.findIndex((node) => node.type === "heading" && node.depth === 1);
    if (titleAt >= 0) root.splice(titleAt, 1);

    const walk = (parent: MdNode) => {
      if (!parent.children) return;
      const flow = FLOW.has(parent.type);
      parent.children = parent.children.map((node) => {
        if (node.type === "html") return flow ? { type: "paragraph", children: [{ type: "text", value: node.value ?? "" }] } : { type: "text", value: node.value ?? "" };
        if (node.type === "heading") {
          const line = (node.position?.start.line ?? 0) - 1;
          const id = anchors.get(line) ?? githubSlug(textOfMd(node));
          node.data = { ...node.data, hProperties: { id } };
        }
        walk(node);
        return node;
      });
    };
    walk(tree);

    for (const shot of shots) {
      const children = tree.children ?? [];
      const at = figureIndex(children, shot);
      if (at !== null) children.splice(at, 0, figureNode(shot, openLabel));
    }
  };
}

const idOf = (node: MdNode) => (node.data?.hProperties as { id?: string } | undefined)?.id;

/** A paragraph that ends in a colon introduces the block after it (a command, a list, a table). */
const introduces = (node: MdNode) => node.type === "paragraph" && /[:：]\s*$/.test(textOfMd(node));

/**
 * Where a screenshot goes among the document's top-level nodes: after paragraph `paragraph` (default 1) of the section
 * under the heading `after` ("" for the top), and after the block that paragraph introduces. A section with fewer
 * paragraphs takes it after its last one, or right under the heading; null when there is no such heading.
 */
export function figureIndex(children: readonly MdNode[], shot: Pick<Shot, "after" | "paragraph">): number | null {
  const headingAt = shot.after ? children.findIndex((node) => node.type === "heading" && idOf(node) === shot.after) : -1;
  if (shot.after && headingAt < 0) return null;
  const wanted = Math.max(1, shot.paragraph ?? 1);
  let insertAt = headingAt + 1;
  let seen = 0;
  for (let i = headingAt + 1; i < children.length && children[i].type !== "heading" && seen < wanted; i++) {
    if (children[i].type !== "paragraph") continue;
    seen++;
    insertAt = i + 1;
    const next = children[i + 1];
    if (introduces(children[i]) && next && next.type !== "heading" && next.type !== "paragraph" && next.type !== "thematicBreak") insertAt = i + 2;
  }
  // Keep screenshots after the same paragraph in the manifest's order.
  while (children[insertAt]?.type === "docsFigure") insertAt++;
  return insertAt;
}

function textOfMd(node: MdNode): string {
  if (typeof node.value === "string") return node.value;
  return (node.children ?? []).map(textOfMd).join("");
}

function textOf(node: ElementContent | Element | undefined): string {
  if (!node) return "";
  if (node.type === "text") return node.value;
  if (node.type === "element") return node.children.map(textOf).join("");
  return "";
}

function components(lang: Lang): Components {
  const t = (key: Parameters<typeof translate>[1]) => translate(lang, key);

  const heading =
    (Tag: "h2" | "h3" | "h4" | "h5" | "h6") =>
    ({ id, children }: ComponentProps<"h2"> & ExtraProps) => {
      // The footnotes' own heading (remark-gfm) is for screen readers only and takes no anchor link.
      if (id?.includes("footnote-label")) return <Tag id={id}>{children}</Tag>;
      return (
        <Tag id={id} className="docs-heading">
          {children}
          {id ? (
            <a href={`#${id}`} className="docs-anchor" aria-label={t("docs_anchor")}>
              #
            </a>
          ) : null}
        </Tag>
      );
    };

  const Link = ({ href, title, className, children, node: _node, ...rest }: ComponentProps<"a"> & ExtraProps) => {
    if (typeof className === "string" && className.includes("docs-figure-link")) {
      return (
        <a href={href} className={className} target="_blank" rel="noopener" aria-label={rest["aria-label"]}>
          {children}
        </a>
      );
    }
    // Footnote references and back-references (remark-gfm) are anchors on this page.
    if (href?.startsWith("#") && (rest as Record<string, unknown>)["data-footnote-ref"] !== undefined) {
      return (
        <a href={href} className={className} id={rest.id} aria-describedby={rest["aria-describedby"]} data-footnote-ref>
          {children}
        </a>
      );
    }
    const target = resolveDocLink(href, lang);
    if (!target) return <span>{children}</span>;
    if (target.external) {
      return (
        <a href={target.href} title={title} target="_blank" rel="noopener noreferrer" className="docs-external">
          {children}
        </a>
      );
    }
    if (target.href.startsWith("#")) {
      return (
        <a href={target.href} title={title} className={className} aria-label={rest["aria-label"]} {...pickData(rest)}>
          {children}
        </a>
      );
    }
    return (
      <NextLink href={target.href} title={title}>
        {children}
      </NextLink>
    );
  };

  const CodeBlock = ({ node, children }: ComponentProps<"pre"> & ExtraProps) => {
    const code = node?.children.find((child): child is Element => child.type === "element" && child.tagName === "code");
    const classes = code?.properties.className;
    const language = Array.isArray(classes)
      ? classes.map(String).find((name) => name.startsWith("language-"))?.slice("language-".length)
      : undefined;
    return (
      <div className="md-code">
        <div className="md-code-head">
          <span className="md-code-lang">{language ?? ""}</span>
          <CopyButton text={textOf(code).replace(/\n$/, "")} label={t("docs_copy_code")} copiedLabel={t("copied")} />
        </div>
        <pre>{children}</pre>
      </div>
    );
  };

  const Table = ({ children }: ComponentProps<"table"> & ExtraProps) => (
    <div className="md-table">
      <table>{children}</table>
    </div>
  );

  // A Markdown image in a guide: shown when it is on the site or the web, its alt text otherwise.
  const Image = ({ src, alt, width, height }: ComponentProps<"img"> & ExtraProps) => {
    const url = typeof src === "string" ? src.trim() : "";
    if (!(url.startsWith("/") || /^https:\/\//i.test(url))) return <span>{alt}</span>;
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={url} alt={alt ?? ""} width={width} height={height} loading="lazy" decoding="async" />;
  };

  const Input = ({ node: _node, ...rest }: ComponentProps<"input"> & ExtraProps) => {
    if (rest.type !== "checkbox") return <input {...rest} />;
    return <span className="md-task">{rest.checked ? "☑" : "☐"}</span>;
  };

  return {
    a: Link,
    h2: heading("h2"),
    h3: heading("h3"),
    h4: heading("h4"),
    h5: heading("h5"),
    h6: heading("h6"),
    img: Image,
    input: Input,
    pre: CodeBlock,
    table: Table,
  } as Components;
}

function pickData(props: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(props).filter(([key]) => key.startsWith("data-")));
}

/** The guide's body (its title left to the page) as React. */
export function renderDoc(page: DocPage): ReactNode {
  return (
    <Markdown
      remarkPlugins={[remarkGfm, [remarkDocs, { anchors: page.anchors, shots: page.screenshots, openLabel: translate(page.lang, "docs_screenshot_open") }]]}
      rehypePlugins={[[rehypeHighlight, HIGHLIGHT]]}
      remarkRehypeOptions={{ footnoteLabel: translate(page.lang, "docs_footnotes"), footnoteBackLabel: translate(page.lang, "docs_footnote_back") }}
      components={components(page.lang)}
    >
      {page.markdown}
    </Markdown>
  );
}
