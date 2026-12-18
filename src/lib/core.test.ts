import { describe, expect, it } from "vitest";
import { compare } from "./compare";
import { blocksIndexing, directivesFor } from "./directives";
import { extract } from "./extract";
import { evaluateRobots, type RobotsFile } from "./robots";
import { BOTS } from "./bots";
import { isPrivateAddress, normalizeUrl } from "./url";

const robots = (text: string): RobotsFile => ({
  url: "https://example.com/robots.txt", state: "found", status: 200, text, sitemaps: [], note: "",
});
const verdict = (file: RobotsFile, id: string, path = "/page") =>
  evaluateRobots(file, `https://example.com${path}`).find((v) => v.botId === id)!;

describe("robots.txt", () => {
  const file = robots(`User-agent: *\nAllow: /\n\nUser-agent: GPTBot\nDisallow: /\n\nUser-agent: ClaudeBot\nDisallow: /private\n\nUser-agent: Google-Extended\nDisallow: /`);

  it("blocks a bot named explicitly", () => {
    const v = verdict(file, "gptbot");
    expect(v.allowed).toBe(false);
    expect(v.namedExplicitly).toBe(true);
    expect(v.matchedLine?.text).toBe("Disallow: /");
  });
  it("does not confuse OAI-SearchBot with GPTBot", () => {
    expect(verdict(file, "oai-searchbot").allowed).toBe(true);
  });
  it("applies path rules", () => {
    expect(verdict(file, "claudebot").allowed).toBe(true);
    expect(verdict(file, "claudebot", "/private/x").allowed).toBe(false);
  });
  it("Google-Extended is separate from Googlebot", () => {
    expect(verdict(file, "google-extended").allowed).toBe(false);
    expect(verdict(file, "googlebot").allowed).toBe(true);
  });
  it("missing robots.txt allows everything, server errors block everything", () => {
    const missing = evaluateRobots({ ...file, state: "missing" }, "https://example.com/");
    const error = evaluateRobots({ ...file, state: "error" }, "https://example.com/");
    expect(missing.every((v) => v.allowed)).toBe(true);
    expect(error.every((v) => !v.allowed)).toBe(true);
    expect(missing).toHaveLength(BOTS.length);
  });
});

describe("directives", () => {
  it("reads bot-specific X-Robots-Tag", () => {
    expect(blocksIndexing(directivesFor("GPTBot", null, {}, "gptbot: noindex").directives)).toBe(true);
    expect(blocksIndexing(directivesFor("ClaudeBot", null, {}, "gptbot: noindex").directives)).toBe(false);
    expect(blocksIndexing(directivesFor("ClaudeBot", "noindex, follow", {}, undefined).directives)).toBe(true);
  });
});

describe("url", () => {
  it("adds https and rejects other schemes", () => {
    expect(normalizeUrl("example.com/a#b").toString()).toBe("https://example.com/a");
    expect(() => normalizeUrl("ftp://x.com")).toThrow();
  });
  it("detects private addresses", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "192.168.0.1", "169.254.169.254", "::1", "fd00::1", "::ffff:10.0.0.1"]) {
      expect(isPrivateAddress(ip)).toBe(true);
    }
    expect(isPrivateAddress("93.184.216.34")).toBe(false);
  });
});

describe("extract + compare", () => {
  const rawHtml = `<html lang="en"><head><title>Shop</title><meta name="description" content="Desc"></head>
    <body><h1>Widgets</h1><p>We sell very good widgets for every budget.</p><div id="app"></div>
    <script>document.getElementById('app').innerHTML='<h2>Pricing</h2><p>Basic plan costs ten dollars a month.</p>'</script></body></html>`;
  const renderedHtml = rawHtml.replace('<div id="app"></div>', '<div id="app"><h2>Pricing</h2><p>Basic plan costs ten dollars a month.</p><a href="/pricing">See pricing</a></div>');

  it("does not run scripts and finds JS-only content", () => {
    const raw = extract(rawHtml, "https://example.com/");
    const rendered = extract(renderedHtml, "https://example.com/");
    expect(raw.text).not.toContain("Basic plan");
    expect(raw.title).toBe("Shop");
    const c = compare(raw, rendered);
    expect(c.missingBlocks).toContain("Basic plan costs ten dollars a month.");
    expect(c.missingHeadings.map((h) => h.text)).toEqual(["Pricing"]);
    expect(c.missingInternalLinks).toEqual(["https://example.com/pricing"]);
    expect(c.textCoverage).toBeGreaterThan(0.2);
    expect(c.textCoverage).toBeLessThan(0.8);
  });

  it("finds structured data types", () => {
    const e = extract(`<html><head><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"Organization"},{"@type":["Product","Thing"]}]}</script></head><body><p>x</p></body></html>`, "https://example.com/");
    expect(e.structuredData.types.sort()).toEqual(["Organization", "Product", "Thing"]);
  });
});

describe("head metadata", () => {
  it("keeps description, canonical and robots", () => {
    const e = extract(`<html><head><title>T</title><meta name="description" content="D"><meta name="robots" content="noindex"><link rel="canonical" href="https://example.com/c"></head><body><p>x</p></body></html>`, "https://example.com/");
    expect([e.title, e.metaDescription, e.metaRobots, e.canonical]).toEqual(["T", "D", "noindex", "https://example.com/c"]);
  });
});
