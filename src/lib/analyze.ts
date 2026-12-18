import { createHash } from "node:crypto";
import { BOTS, PLATFORMS, botsFor, primaryBot, type BotProfile, type PlatformId } from "./bots";
import { compare, type Comparison } from "./compare";
import { blocksIndexing, blocksSnippets, directivesFor } from "./directives";
import { extract, type Extraction } from "./extract";
import { fetchRaw, type RawFetchResult } from "./fetchRaw";
import { renderPage } from "./render";
import { evaluateRobots, fetchRobots, type RobotsFile, type RobotsVerdict } from "./robots";
import { assertPublicUrl, normalizeUrl } from "./url";

export type Level = "good" | "warn" | "bad" | "info";

export interface Check {
  id: "access" | "read" | "live" | "training";
  label: string;
  level: Level;
  summary: string;
}

export interface BotResult {
  bot: Pick<BotProfile, "id" | "label" | "role" | "description" | "rendersJs" | "obeysRobots" | "userAgent" | "userAgentUnverified">;
  robots: RobotsVerdict;
  http: Pick<RawFetchResult, "status" | "finalUrl" | "redirects" | "contentType" | "bytes" | "truncated" | "timeMs" | "error"> | null;
  directives: string[];
  /** Index into report.views for what this bot receives. */
  viewId: string | null;
}

export interface PlatformResult {
  id: PlatformId;
  name: string;
  vendor: string;
  checks: Check[];
  bots: BotResult[];
  /** Which view best represents what this platform reads. */
  viewId: string | null;
}

export type ViewExtraction = Omit<Extraction, "text" | "blocks">;

export interface View {
  id: string;
  label: string;
  rendered: boolean;
  extraction: ViewExtraction;
}

export interface Recommendation {
  level: Exclude<Level, "good" | "info">;
  title: string;
  detail: string;
}

export interface Report {
  url: string;
  finalUrl: string;
  checkedAt: string;
  durationMs: number;
  platforms: PlatformResult[];
  views: View[];
  comparison: Comparison | null;
  robots: RobotsFile;
  llmsTxt: { found: boolean; url: string; status: number | null };
  render: { ok: boolean; error: string | null; status: number | null; screenshot: string | null; timeMs: number };
  /** True when bots got different HTTP status codes, a sign of UA-based blocking. */
  inconsistentResponses: boolean;
  recommendations: Recommendation[];
  caveats: string[];
}

const pct = (n: number) => `${Math.round(n * 100)}%`;

function stripView(e: Extraction): ViewExtraction {
  const { text: _t, blocks: _b, ...rest } = e;
  return { ...rest, links: rest.links.slice(0, 300) };
}

function isOk(status: number | null | undefined) {
  return status != null && status >= 200 && status < 300;
}

function isHtml(ct: string | null | undefined) {
  return !ct || /html|xml/i.test(ct);
}

export async function analyzeUrl(input: string): Promise<Report> {
  const started = Date.now();
  const url = normalizeUrl(input);
  await assertPublicUrl(url);
  const pageUrl = url.toString();

  const fetchingBots = BOTS.filter((b) => b.userAgent);
  const googlebot = BOTS.find((b) => b.id === "googlebot")!;

  const [robotsFile, llms, rawResults, rendered] = await Promise.all([
    fetchRobots(url),
    fetchRaw(new URL("/llms.txt", url).toString(), primaryBot("chatgpt").userAgent!, "text/plain,text/markdown,*/*;q=0.5"),
    Promise.all(fetchingBots.map((b) => fetchRaw(pageUrl, b.userAgent!).then((r) => [b.id, r] as const))),
    renderPage(pageUrl, googlebot.userAgent!),
  ]);
  const raw = new Map(rawResults);
  const robotVerdicts = new Map(evaluateRobots(robotsFile, pageUrl).map((v) => [v.botId, v]));

  // Extract each distinct raw body once (bots usually get identical HTML).
  const views: View[] = [];
  const viewByHash = new Map<string, { id: string; extraction: Extraction }>();
  const viewForBot = new Map<string, { id: string; extraction: Extraction }>();
  for (const bot of fetchingBots) {
    const r = raw.get(bot.id)!;
    if (r.error || !isOk(r.status) || !isHtml(r.contentType) || !r.body) continue;
    const hash = createHash("sha1").update(r.body).digest("hex");
    let v = viewByHash.get(hash);
    if (!v) {
      v = { id: `raw-${viewByHash.size + 1}`, extraction: extract(r.body, r.finalUrl) };
      viewByHash.set(hash, v);
      views.push({ id: v.id, label: "Raw HTML (no JavaScript)", rendered: false, extraction: stripView(v.extraction) });
    }
    viewForBot.set(bot.id, v);
  }
  if (views.length > 1) {
    views.forEach((v, i) => {
      const who = fetchingBots.filter((b) => viewForBot.get(b.id)?.id === v.id).map((b) => b.label);
      views[i] = { ...v, label: `Raw HTML as ${who.join(", ")}` };
    });
  }

  let renderedExtraction: Extraction | null = null;
  if (!rendered.error && rendered.html) {
    renderedExtraction = extract(rendered.html, rendered.finalUrl);
    views.push({ id: "rendered", label: "Rendered (after JavaScript, as Googlebot)", rendered: true, extraction: stripView(renderedExtraction) });
  }

  const nonJsView = viewForBot.get(primaryBot("chatgpt").id) ?? viewForBot.get(primaryBot("claude").id) ?? [...viewByHash.values()][0];
  const comparison = nonJsView && renderedExtraction ? compare(nonJsView.extraction, renderedExtraction) : null;

  const statuses = new Set(fetchingBots.map((b) => raw.get(b.id)?.status ?? "error"));
  const inconsistentResponses = statuses.size > 1;

  // ---- Per bot -------------------------------------------------------------
  const botResult = (bot: BotProfile): BotResult => {
    const r = raw.get(bot.id);
    const v = bot.rendersJs && !bot.userAgent ? null : viewForBot.get(bot.id);
    const ext = bot.id === "googlebot" || bot.id === "google-extended" ? renderedExtraction : v?.extraction;
    const headerSource = r ?? raw.get("googlebot");
    const { directives } = directivesFor(
      bot.robotsToken,
      ext?.metaRobots ?? null,
      ext?.botMetaTags ?? {},
      headerSource?.headers["x-robots-tag"],
    );
    return {
      bot: {
        id: bot.id,
        label: bot.label,
        role: bot.role,
        description: bot.description,
        rendersJs: bot.rendersJs,
        obeysRobots: bot.obeysRobots,
        userAgent: bot.userAgent,
        userAgentUnverified: bot.userAgentUnverified,
      },
      robots: robotVerdicts.get(bot.id)!,
      http: r
        ? { status: r.status, finalUrl: r.finalUrl, redirects: r.redirects, contentType: r.contentType, bytes: r.bytes, truncated: r.truncated, timeMs: r.timeMs, error: r.error }
        : null,
      directives,
      viewId: bot.id === "googlebot" ? (renderedExtraction ? "rendered" : null) : (v?.id ?? null),
    };
  };

  const platforms: PlatformResult[] = PLATFORMS.map((p) => {
    const bots = botsFor(p.id).map(botResult);
    const search = bots.find((b) => b.bot.role === "search")!;
    const user = bots.find((b) => b.bot.role === "user");
    const training = bots.find((b) => b.bot.role === "training")!;
    const checks: Check[] = [];

    // 1. Can its search crawler get in?
    {
      const reasons: string[] = [];
      let level: Level = "good";
      if (!search.robots.allowed) {
        level = "bad";
        reasons.push(`robots.txt blocks ${search.bot.label}${search.robots.matchedLine ? ` (line ${search.robots.matchedLine.number}: "${search.robots.matchedLine.text}")` : ""}`);
      }
      if (search.http?.error) {
        level = "bad";
        reasons.push(`the request failed: ${search.http.error}`);
      } else if (search.http && !isOk(search.http.status)) {
        level = "bad";
        reasons.push(`the server answered ${search.http.status} to ${search.bot.label}`);
      }
      if (blocksIndexing(search.directives)) {
        level = "bad";
        reasons.push("the page says noindex");
      } else if (blocksSnippets(search.directives)) {
        if (level === "good") level = "warn";
        reasons.push("the page says nosnippet, which limits quoting");
      }
      checks.push({
        id: "access",
        label: "Can it find and cite this page?",
        level,
        summary:
          level === "good"
            ? `${search.bot.label} is allowed and gets the page.`
            : `${reasons.join("; ")}.`.replace(/^./, (c) => c.toUpperCase()),
      });
    }

    // 2. Can it read the content?
    if (p.id === "gemini") {
      if (renderedExtraction) {
        const words = renderedExtraction.wordCount;
        checks.push({
          id: "read",
          label: "Can it read the content?",
          level: words < 50 ? "warn" : "good",
          summary:
            words < 50
              ? `Google renders JavaScript, but only ${words} words were visible after rendering.`
              : `Google renders JavaScript, so it sees the full page (${words.toLocaleString()} words).`,
        });
      } else {
        checks.push({ id: "read", label: "Can it read the content?", level: "warn", summary: `We couldn't render the page (${rendered.error}), so this is unknown.` });
      }
    } else if (comparison) {
      const c = comparison.textCoverage;
      const level: Level = c >= 0.85 ? "good" : c >= 0.5 ? "warn" : "bad";
      checks.push({
        id: "read",
        label: "Can it read the content?",
        level,
        summary:
          level === "good"
            ? `${p.name}'s bots don't run JavaScript, but ${pct(c)} of the page's text is in the HTML anyway.`
            : `${p.name}'s bots don't run JavaScript and only ${pct(c)} of the visible text is in the HTML. ${comparison.missingWords.toLocaleString()} words are invisible to them.`,
      });
    } else {
      const v = viewForBot.get(search.bot.id);
      checks.push({
        id: "read",
        label: "Can it read the content?",
        level: v ? "warn" : "bad",
        summary: v
          ? `The HTML has ${v.extraction.wordCount.toLocaleString()} words. We couldn't render the page to compare.`
          : "Its bots didn't receive a readable HTML page.",
      });
    }

    // 3. Live fetch when a user asks
    if (user) {
      const ok = isOk(user.http?.status) && !user.http?.error;
      const robotsBlocks = !user.robots.allowed;
      let level: Level = ok ? "good" : "bad";
      let summary = ok
        ? `When someone asks ${p.name} about this page, ${user.bot.label} can fetch it.`
        : `${user.bot.label} got ${user.http?.error ?? `status ${user.http?.status}`}, so ${p.name} can't read this page when a user asks about it.`;
      if (ok && robotsBlocks) {
        level = "warn";
        summary =
          user.bot.obeysRobots === "may-not"
            ? `robots.txt blocks ${user.bot.label}, but OpenAI says user-triggered fetches may ignore robots.txt.`
            : `robots.txt blocks ${user.bot.label}, so ${p.name} won't read this page when users ask about it.`;
      }
      checks.push({ id: "live", label: "Can it read the page when a user asks?", level, summary });
    }

    // 4. Training (informational, not good or bad)
    checks.push({
      id: "training",
      label: "Used for AI training?",
      level: "info",
      summary: training.robots.allowed
        ? `Allowed: ${training.bot.label} is not blocked, so content may be used to train ${p.vendor} models.`
        : `Opted out: robots.txt blocks ${training.bot.label}.`,
    });

    const viewId = p.id === "gemini" ? (renderedExtraction ? "rendered" : null) : (viewForBot.get(search.bot.id)?.id ?? null);
    return { id: p.id, name: p.name, vendor: p.vendor, checks, bots, viewId };
  });

  // ---- Recommendations -----------------------------------------------------
  const recommendations: Recommendation[] = [];
  if (comparison && comparison.textCoverage < 0.85) {
    recommendations.push({
      level: comparison.textCoverage < 0.5 ? "bad" : "warn",
      title: "Put key content in the HTML, not only in JavaScript",
      detail: `${comparison.missingWords.toLocaleString()} words only appear after JavaScript runs, so ChatGPT and Claude can't see them. Use server-side rendering or static generation for this content.`,
    });
  }
  if (comparison && comparison.missingInternalLinks.length > 0) {
    recommendations.push({
      level: "warn",
      title: "Make navigation links plain HTML",
      detail: `${comparison.missingInternalLinks.length} internal links only exist after JavaScript, so non-rendering AI crawlers can't follow them to discover other pages.`,
    });
  }
  for (const p of platforms) {
    const access = p.checks.find((c) => c.id === "access");
    if (access?.level === "bad") {
      recommendations.push({ level: "bad", title: `${p.name} can't cite this page`, detail: access.summary });
    }
  }
  if (inconsistentResponses) {
    recommendations.push({
      level: "warn",
      title: "Different bots get different answers",
      detail: "Some AI bots received a different HTTP status than others. A firewall or CDN bot rule (for example Cloudflare's AI bot blocking) may be treating them differently.",
    });
  }
  const ext = renderedExtraction ?? nonJsView?.extraction;
  if (ext && !ext.metaDescription) {
    recommendations.push({ level: "warn", title: "Add a meta description", detail: "AI tools often use it as a summary of the page." });
  }
  if (ext && ext.structuredData.types.length === 0) {
    recommendations.push({ level: "warn", title: "Add structured data", detail: "No JSON-LD or microdata found. Schema.org markup helps machines understand what the page is about." });
  }
  if (comparison && comparison.structuredDataOnlyRendered.length > 0) {
    recommendations.push({
      level: "warn",
      title: "Structured data is injected by JavaScript",
      detail: `${comparison.structuredDataOnlyRendered.join(", ")} only appears after rendering, so non-rendering crawlers miss it.`,
    });
  }
  if (ext && ext.headings.filter((h) => h.level === 1).length === 0) {
    recommendations.push({ level: "warn", title: "Add an H1 heading", detail: "A clear main heading helps AI understand the page's topic." });
  }

  const llmsOk = isOk(llms.status) && !/html/i.test(llms.contentType ?? "");

  return {
    url: pageUrl,
    finalUrl: rendered.finalUrl || pageUrl,
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    platforms,
    views,
    comparison,
    robots: robotsFile,
    llmsTxt: { found: llmsOk, url: llms.requestedUrl, status: llms.status },
    render: { ok: !rendered.error, error: rendered.error, status: rendered.status, screenshot: rendered.screenshot, timeMs: rendered.timeMs },
    inconsistentResponses,
    recommendations,
    caveats: [
      "Requests come from AIView's servers with each bot's user agent, not from the bots' real IP addresses. Firewalls that verify bots by IP may treat the real bots differently.",
      "Google's rendering is approximated with headless Chrome. Gemini answers grounded in Google Search use Google's index of the rendered page.",
      "How each AI chooses which passages to use is not public. The reading view shows what the bot receives, cleaned up the way reader tools do.",
    ],
  };
}
