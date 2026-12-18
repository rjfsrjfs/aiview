import robotsParser from "robots-parser";
import { BOTS, type BotProfile } from "./bots";
import { fetchRaw } from "./fetchRaw";

export type RobotsFileState = "found" | "missing" | "error" | "unreachable";

export interface RobotsFile {
  url: string;
  state: RobotsFileState;
  status: number | null;
  /** Raw text, capped, for display. */
  text: string;
  sitemaps: string[];
  note: string;
}

export interface RobotsVerdict {
  botId: string;
  token: string;
  allowed: boolean;
  /** The robots.txt line that decided it, if any. */
  matchedLine: { number: number; text: string } | null;
  /** True when the file has a group naming this bot (not just `*`). */
  namedExplicitly: boolean;
  crawlDelay: number | null;
}

const ROBOTS_DISPLAY_CAP = 50_000;

/**
 * Fetch robots.txt once. We send the Googlebot user agent: the real bots each
 * fetch it with their own UA, but servers almost never vary robots.txt by UA.
 */
export async function fetchRobots(pageUrl: URL): Promise<RobotsFile> {
  const url = new URL("/robots.txt", pageUrl).toString();
  const googlebot = BOTS.find((b) => b.id === "googlebot")!;
  const res = await fetchRaw(url, googlebot.userAgent!, "text/plain,*/*;q=0.5");

  if (res.error || res.status === null) {
    return {
      url,
      state: "unreachable",
      status: null,
      text: "",
      sitemaps: [],
      note: `robots.txt couldn't be fetched (${res.error ?? "no response"}). Crawlers usually treat this as "don't crawl anything" until it works again.`,
    };
  }
  if (res.status >= 500) {
    return {
      url,
      state: "error",
      status: res.status,
      text: "",
      sitemaps: [],
      note: `robots.txt returned a server error (${res.status}). Google and most crawlers treat this as "don't crawl anything".`,
    };
  }
  if (res.status >= 400) {
    return {
      url,
      state: "missing",
      status: res.status,
      text: "",
      sitemaps: [],
      note: `No robots.txt (${res.status}), so all crawlers are allowed everywhere.`,
    };
  }
  const text = res.body.slice(0, ROBOTS_DISPLAY_CAP);
  const parsed = robotsParser(url, res.body);
  return {
    url,
    state: "found",
    status: res.status,
    text,
    sitemaps: parsed.getSitemaps(),
    note: "robots.txt found.",
  };
}

function hasNamedGroup(robotsText: string, token: string): boolean {
  const t = token.toLowerCase();
  return robotsText
    .split(/\r?\n/)
    .some((line) => {
      const m = line.replace(/#.*$/, "").match(/^\s*user-agent\s*:\s*(.+?)\s*$/i);
      return m ? m[1].toLowerCase() === t : false;
    });
}

export function evaluateRobots(file: RobotsFile, pageUrl: string, bots: BotProfile[] = BOTS): RobotsVerdict[] {
  if (file.state !== "found") {
    const allowed = file.state === "missing";
    return bots.map((b) => ({
      botId: b.id,
      token: b.robotsToken,
      allowed,
      matchedLine: null,
      namedExplicitly: false,
      crawlDelay: null,
    }));
  }
  const parsed = robotsParser(file.url, file.text);
  const lines = file.text.split(/\r?\n/);
  return bots.map((b) => {
    const allowed = parsed.isAllowed(pageUrl, b.robotsToken) ?? true;
    const n = parsed.getMatchingLineNumber(pageUrl, b.robotsToken);
    return {
      botId: b.id,
      token: b.robotsToken,
      allowed,
      matchedLine: n > 0 ? { number: n, text: (lines[n - 1] ?? "").trim() } : null,
      namedExplicitly: hasNamedGroup(file.text, b.robotsToken),
      crawlDelay: parsed.getCrawlDelay(b.robotsToken) ?? null,
    };
  });
}
