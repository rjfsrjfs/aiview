/**
 * Hard limits. These protect cost, our servers and the sites we check.
 * Values can be lowered (never raised past the ceiling) with env vars.
 */

function envInt(name: string, fallback: number, ceiling: number): number {
  const raw = process.env[name];
  const n = raw ? Number.parseInt(raw, 10) : NaN;
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(n, ceiling);
}

export const LIMITS = {
  /** Max pages in one whole-site check. */
  maxSitePages: envInt("AIVIEW_MAX_SITE_PAGES", 50, 50),
  /** Max bytes read from any single response. */
  maxResponseBytes: 5 * 1024 * 1024,
  /** Timeout for one plain HTTP fetch. */
  fetchTimeoutMs: 15_000,
  /** Timeout for the rendered (headless browser) fetch. */
  renderTimeoutMs: 25_000,
  /** Max redirects followed. */
  maxRedirects: 5,
  /** Max headless browser pages open at once across the server. */
  maxConcurrentRenders: 2,
} as const;
