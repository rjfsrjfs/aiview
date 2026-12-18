/**
 * Indexing directives from <meta> tags and the X-Robots-Tag header.
 * Both can target all crawlers ("noindex") or one bot ("GPTBot: noindex").
 */

export interface DirectiveHit {
  source: "meta" | "header";
  value: string;
}

function parseHeader(value: string, token: string): string[] {
  // Header values can be comma separated, with optional "botname:" prefixes.
  // e.g. "googlebot: noindex, nofollow" or "noindex" or "otherbot: none".
  const out: string[] = [];
  let currentBot: string | null = null;
  for (const part of value.split(",")) {
    const m = part.trim().match(/^([a-z0-9_-]+)\s*:\s*(.*)$/i);
    if (m && !/^(max-|unavailable_after)/i.test(m[1])) {
      currentBot = m[1].toLowerCase();
      out.push(`${currentBot}:${m[2].trim().toLowerCase()}`);
    } else {
      out.push(`${currentBot ?? "*"}:${part.trim().toLowerCase()}`);
    }
  }
  return out
    .filter((d) => d.startsWith("*:") || d.startsWith(`${token.toLowerCase()}:`))
    .map((d) => d.slice(d.indexOf(":") + 1));
}

/** Directives that apply to the given robots token. */
export function directivesFor(
  token: string,
  metaRobots: string | null,
  botMeta: Record<string, string>,
  xRobotsTag: string | undefined,
): { directives: string[]; hits: DirectiveHit[] } {
  const hits: DirectiveHit[] = [];
  const directives: string[] = [];
  const add = (source: DirectiveHit["source"], v: string) => {
    for (const d of v.split(",").map((x) => x.trim().toLowerCase()).filter(Boolean)) {
      directives.push(d);
      hits.push({ source, value: d });
    }
  };
  if (metaRobots) add("meta", metaRobots);
  const own = botMeta[token.toLowerCase()];
  if (own) add("meta", own);
  if (xRobotsTag) for (const d of parseHeader(xRobotsTag, token)) add("header", d);
  return { directives, hits };
}

export function blocksIndexing(directives: string[]): boolean {
  return directives.some((d) => d === "noindex" || d === "none");
}

export function blocksSnippets(directives: string[]): boolean {
  return directives.some((d) => d === "nosnippet" || d === "max-snippet:0");
}
