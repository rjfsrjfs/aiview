import { JSDOM, VirtualConsole } from "jsdom";
import { Readability } from "@mozilla/readability";
import TurndownService from "turndown";

export interface Heading {
  level: number;
  text: string;
}

export interface LinkInfo {
  href: string;
  text: string;
  internal: boolean;
  nofollow: boolean;
}

export interface Extraction {
  title: string | null;
  metaDescription: string | null;
  canonical: string | null;
  lang: string | null;
  metaRobots: string | null;
  /** Per-bot meta tags, e.g. <meta name="GPTBot" content="noindex">. */
  botMetaTags: Record<string, string>;
  openGraph: Record<string, string>;
  headings: Heading[];
  links: LinkInfo[];
  images: { total: number; missingAlt: number };
  structuredData: { types: string[]; blocks: number; invalid: number };
  /** Main content as Markdown (reader-mode style). */
  markdown: string;
  /** All visible text, whitespace-normalised. */
  text: string;
  /** Visible text split into blocks (paragraphs, list items, cells...). */
  blocks: string[];
  wordCount: number;
  /** Rough token estimate (about 4 characters per token). */
  approxTokens: number;
}

const BLOCK_SELECTOR = "p, li, h1, h2, h3, h4, h5, h6, td, th, dt, dd, blockquote, figcaption, pre, summary, label, button, a";

export function normalizeText(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

export function countWords(s: string): number {
  const m = s.match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu);
  return m ? m.length : 0;
}

function collectJsonLdTypes(value: unknown, out: Set<string>) {
  if (Array.isArray(value)) {
    value.forEach((v) => collectJsonLdTypes(v, out));
  } else if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const t = obj["@type"];
    if (typeof t === "string") out.add(t);
    if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && out.add(x));
    if (obj["@graph"]) collectJsonLdTypes(obj["@graph"], out);
  }
}

/**
 * Parse HTML without running any scripts and pull out what an AI model would
 * effectively read. Used on both the raw HTML and the rendered DOM so the two
 * can be compared like for like.
 */
export function extract(html: string, pageUrl: string): Extraction {
  const dom = new JSDOM(html, { url: pageUrl, virtualConsole: new VirtualConsole() });
  const doc = dom.window.document;
  const origin = new URL(pageUrl).host;

  const meta = (sel: string) => doc.querySelector(sel)?.getAttribute("content")?.trim() || null;
  // Read head metadata before we strip <meta>/<link> elements below.
  const title = normalizeText(doc.title || "") || null;
  const metaDescription = meta('meta[name="description" i]');
  const metaRobots = meta('meta[name="robots" i]');
  const canonical = doc.querySelector('link[rel="canonical" i]')?.getAttribute("href") ?? null;

  const botMetaTags: Record<string, string> = {};
  for (const name of ["robots", "googlebot", "google-extended", "gptbot", "oai-searchbot", "chatgpt-user", "claudebot", "claude-searchbot", "claude-user"]) {
    const v = doc.querySelector(`meta[name="${name}" i]`)?.getAttribute("content");
    if (v && name !== "robots") botMetaTags[name] = v.trim();
  }

  const openGraph: Record<string, string> = {};
  doc.querySelectorAll('meta[property^="og:"]').forEach((m) => {
    const p = m.getAttribute("property");
    const c = m.getAttribute("content");
    if (p && c) openGraph[p] = c;
  });

  // Structured data
  const types = new Set<string>();
  let blocks = 0;
  let invalid = 0;
  doc.querySelectorAll('script[type="application/ld+json"]').forEach((s) => {
    blocks++;
    try {
      collectJsonLdTypes(JSON.parse(s.textContent || ""), types);
    } catch {
      invalid++;
    }
  });
  doc.querySelectorAll("[itemtype]").forEach((el) => {
    const t = el.getAttribute("itemtype")?.split("/").pop();
    if (t) types.add(t);
  });

  // Strip things no reader sees before measuring text.
  doc.querySelectorAll("script, style, template, svg, iframe, link, meta").forEach((el) => el.remove());

  const headings: Heading[] = Array.from(doc.querySelectorAll("h1, h2, h3, h4, h5, h6"))
    .map((h) => ({ level: Number(h.tagName[1]), text: normalizeText(h.textContent || "") }))
    .filter((h) => h.text);

  const links: LinkInfo[] = [];
  const seen = new Set<string>();
  doc.querySelectorAll("a[href]").forEach((a) => {
    const raw = a.getAttribute("href") || "";
    if (/^(javascript:|mailto:|tel:|#)/i.test(raw)) return;
    let href: string;
    try {
      const u = new URL(raw, pageUrl);
      u.hash = "";
      href = u.toString();
    } catch {
      return;
    }
    if (seen.has(href)) return;
    seen.add(href);
    links.push({
      href,
      text: normalizeText(a.textContent || a.getAttribute("aria-label") || ""),
      internal: new URL(href).host === origin,
      nofollow: /\bnofollow\b/i.test(a.getAttribute("rel") || ""),
    });
  });

  const imgs = Array.from(doc.querySelectorAll("img"));
  const images = { total: imgs.length, missingAlt: imgs.filter((i) => !i.getAttribute("alt")?.trim()).length };

  const blockTexts: string[] = [];
  const seenBlocks = new Set<string>();
  doc.querySelectorAll(BLOCK_SELECTOR).forEach((el) => {
    // Only leaf-ish blocks: skip an element if it contains another block element.
    if (el.querySelector("p, li, h1, h2, h3, h4, h5, h6, td, blockquote, pre")) return;
    const t = normalizeText(el.textContent || "");
    if (t.length < 3 || seenBlocks.has(t)) return;
    seenBlocks.add(t);
    blockTexts.push(t);
  });

  const text = normalizeText(doc.body?.textContent || "");

  // Reader-mode main content. Readability mutates the document, so clone it.
  let markdown = "";
  try {
    const clone = doc.cloneNode(true) as Document;
    const article = new Readability(clone, { charThreshold: 100 }).parse();
    const td = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
    td.remove(["noscript" as keyof HTMLElementTagNameMap]);
    markdown = article?.content ? td.turndown(article.content).trim() : "";
    if (!markdown && doc.body) markdown = td.turndown(doc.body.innerHTML).trim();
  } catch {
    markdown = text;
  }

  const result: Extraction = {
    title,
    metaDescription,
    canonical,
    lang: doc.documentElement.getAttribute("lang"),
    metaRobots,
    botMetaTags,
    openGraph,
    headings,
    links,
    images,
    structuredData: { types: Array.from(types), blocks, invalid },
    markdown,
    text,
    blocks: blockTexts,
    wordCount: countWords(text),
    approxTokens: Math.round(text.length / 4),
  };
  dom.window.close();
  return result;
}
