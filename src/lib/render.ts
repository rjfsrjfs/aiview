import { chromium, type Browser } from "playwright-core";
import { LIMITS } from "./limits";
import { assertPublicUrl, isPrivateAddress } from "./url";

export interface RenderResult {
  finalUrl: string;
  status: number | null;
  html: string;
  /** PNG screenshot of the first screen, base64. */
  screenshot: string | null;
  timeMs: number;
  error: string | null;
}

let browserPromise: Promise<Browser> | null = null;

function getBrowser(): Promise<Browser> {
  if (!browserPromise) {
    browserPromise = chromium
      .launch({
        executablePath: process.env.CHROME_PATH || undefined,
        // Optional outbound proxy for the browser (e.g. in locked-down networks).
        proxy: process.env.AIVIEW_BROWSER_PROXY ? { server: process.env.AIVIEW_BROWSER_PROXY } : undefined,
        args: ["--no-sandbox", "--disable-dev-shm-usage"],
      })
      .catch((err) => {
        browserPromise = null;
        throw err;
      });
  }
  return browserPromise;
}

// Small semaphore so the server never runs more than N browser pages at once.
let active = 0;
const waiters: (() => void)[] = [];
async function acquire() {
  if (active < LIMITS.maxConcurrentRenders) {
    active++;
    return;
  }
  await new Promise<void>((resolve) => waiters.push(resolve));
  active++;
}
function release() {
  active--;
  waiters.shift()?.();
}

/**
 * Load the page in headless Chromium with the Googlebot smartphone user agent
 * and return the DOM after JavaScript has run. This approximates Google's Web
 * Rendering Service, which is what Gemini sees through Google's index.
 */
export async function renderPage(url: string, userAgent: string): Promise<RenderResult> {
  const started = Date.now();
  await acquire();
  let context: Awaited<ReturnType<Browser["newContext"]>> | null = null;
  try {
    await assertPublicUrl(new URL(url));
    const browser = await getBrowser();
    context = await browser.newContext({
      userAgent,
      viewport: { width: 412, height: 915 },
      deviceScaleFactor: 1,
      isMobile: true,
      hasTouch: true,
      locale: "en-US",
      serviceWorkers: "block",
    });
    const page = await context.newPage();

    // Block requests to internal addresses that the page itself tries to load.
    await page.route("**/*", (route) => {
      const host = new URL(route.request().url()).hostname.replace(/^\[|\]$/g, "");
      if (process.env.AIVIEW_ALLOW_PRIVATE !== "1" && (host === "localhost" || (/^[\d.:a-f]+$/i.test(host) && isPrivateAddress(host)))) {
        return route.abort();
      }
      return route.continue();
    });

    const response = await page.goto(url, {
      waitUntil: "domcontentloaded",
      timeout: LIMITS.renderTimeoutMs,
    });
    // Give client-side frameworks a chance to fetch and paint, like Google's renderer.
    await page
      .waitForLoadState("networkidle", { timeout: Math.min(10_000, LIMITS.renderTimeoutMs) })
      .catch(() => undefined);

    const html = await page.content();
    const screenshot = await page
      .screenshot({ type: "png", fullPage: false })
      .then((b) => b.toString("base64"))
      .catch(() => null);

    return {
      finalUrl: page.url(),
      status: response?.status() ?? null,
      html,
      screenshot,
      timeMs: Date.now() - started,
      error: null,
    };
  } catch (err) {
    return {
      finalUrl: url,
      status: null,
      html: "",
      screenshot: null,
      timeMs: Date.now() - started,
      error: err instanceof Error ? err.message.split("\n")[0] : String(err),
    };
  } finally {
    await context?.close().catch(() => undefined);
    release();
  }
}
