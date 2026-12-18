/**
 * AI crawler profiles.
 *
 * Bot names, user agents and behaviour change often. Keep this file the single
 * source of truth and re-check it against the vendors' docs:
 *   OpenAI:    https://developers.openai.com/api/docs/bots
 *   Anthropic: https://support.claude.com/en/articles/8896518
 *   Google:    https://developers.google.com/crawling/docs/google-extended
 *              https://developers.google.com/crawling/docs/crawlers-fetchers/google-common-crawlers
 * Last reviewed: 2026-12-18.
 */

export type PlatformId = "chatgpt" | "claude" | "gemini";

/** What the bot is used for. Drives how we word verdicts. */
export type BotRole = "training" | "search" | "user";

export interface BotProfile {
  id: string;
  platform: PlatformId;
  /** Token matched against `User-agent:` lines in robots.txt. */
  robotsToken: string;
  /**
   * User agent sent when we fetch as this bot. `null` means the token is a
   * robots.txt control only and never fetches pages itself (Google-Extended).
   */
  userAgent: string | null;
  role: BotRole;
  /** Whether the real bot executes JavaScript before reading the page. */
  rendersJs: boolean;
  /** Whether the vendor says this bot obeys robots.txt. */
  obeysRobots: "yes" | "may-not" | "no";
  label: string;
  description: string;
  /** True when the user agent string is inferred rather than published. */
  userAgentUnverified?: boolean;
}

export interface Platform {
  id: PlatformId;
  name: string;
  vendor: string;
}

export const PLATFORMS: Platform[] = [
  { id: "chatgpt", name: "ChatGPT", vendor: "OpenAI" },
  { id: "claude", name: "Claude", vendor: "Anthropic" },
  { id: "gemini", name: "Gemini", vendor: "Google" },
];

const GOOGLEBOT_CHROME = "Chrome/131.0.0.0";

export const BOTS: BotProfile[] = [
  // ---- OpenAI ------------------------------------------------------------
  {
    id: "oai-searchbot",
    platform: "chatgpt",
    robotsToken: "OAI-SearchBot",
    userAgent:
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36; compatible; OAI-SearchBot/1.4; +https://openai.com/searchbot",
    role: "search",
    rendersJs: false,
    obeysRobots: "yes",
    label: "OAI-SearchBot",
    description: "Builds the index ChatGPT search uses to show and cite pages.",
  },
  {
    id: "chatgpt-user",
    platform: "chatgpt",
    robotsToken: "ChatGPT-User",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot",
    role: "user",
    rendersJs: false,
    obeysRobots: "may-not",
    label: "ChatGPT-User",
    description: "Fetches a page live when someone asks ChatGPT about it.",
  },
  {
    id: "gptbot",
    platform: "chatgpt",
    robotsToken: "GPTBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; GPTBot/1.4; +https://openai.com/gptbot",
    role: "training",
    rendersJs: false,
    obeysRobots: "yes",
    label: "GPTBot",
    description: "Collects content that may be used to train OpenAI models.",
  },

  // ---- Anthropic ---------------------------------------------------------
  {
    id: "claude-searchbot",
    platform: "claude",
    robotsToken: "Claude-SearchBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-SearchBot/1.0; +Claude-SearchBot@anthropic.com)",
    userAgentUnverified: true,
    role: "search",
    rendersJs: false,
    obeysRobots: "yes",
    label: "Claude-SearchBot",
    description: "Indexes pages so Claude can find and cite them in search.",
  },
  {
    id: "claude-user",
    platform: "claude",
    robotsToken: "Claude-User",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; Claude-User/1.0; +Claude-User@anthropic.com)",
    role: "user",
    rendersJs: false,
    obeysRobots: "yes",
    label: "Claude-User",
    description: "Fetches a page live when someone asks Claude about it.",
  },
  {
    id: "claudebot",
    platform: "claude",
    robotsToken: "ClaudeBot",
    userAgent:
      "Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko; compatible; ClaudeBot/1.0; +claudebot@anthropic.com)",
    userAgentUnverified: true,
    role: "training",
    rendersJs: false,
    obeysRobots: "yes",
    label: "ClaudeBot",
    description: "Collects content that may be used to train Anthropic models.",
  },

  // ---- Google ------------------------------------------------------------
  {
    id: "googlebot",
    platform: "gemini",
    robotsToken: "Googlebot",
    userAgent: `Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) AppleWebKit/537.36 (KHTML, like Gecko) ${GOOGLEBOT_CHROME} Mobile Safari/537.36 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)`,
    role: "search",
    rendersJs: true,
    obeysRobots: "yes",
    label: "Googlebot",
    description:
      "Google's search crawler. Its index feeds AI Overviews, AI Mode and Gemini's Google Search grounding.",
  },
  {
    id: "google-extended",
    platform: "gemini",
    robotsToken: "Google-Extended",
    userAgent: null,
    role: "training",
    rendersJs: true,
    obeysRobots: "yes",
    label: "Google-Extended",
    description:
      "Not a crawler: a robots.txt switch for Gemini training and grounding outside Google Search. It does not affect AI Overviews or AI Mode.",
  },
];

export function botsFor(platform: PlatformId): BotProfile[] {
  return BOTS.filter((b) => b.platform === platform);
}

/** The bot whose fetch best represents what a platform's search sees. */
export function primaryBot(platform: PlatformId): BotProfile {
  const bot = BOTS.find((b) => b.platform === platform && b.role === "search");
  if (!bot) throw new Error(`No search bot configured for ${platform}`);
  return bot;
}
