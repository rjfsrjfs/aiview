import { LIMITS } from "./limits";
import { assertPublicUrl } from "./url";

export interface RawFetchResult {
  requestedUrl: string;
  finalUrl: string;
  status: number | null;
  redirects: { url: string; status: number }[];
  headers: Record<string, string>;
  contentType: string | null;
  body: string;
  bytes: number;
  truncated: boolean;
  timeMs: number;
  error: string | null;
}

async function readCapped(res: Response, maxBytes: number) {
  if (!res.body) return { text: "", bytes: 0, truncated: false };
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  let truncated = false;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      chunks.push(value.subarray(0, value.byteLength - (bytes - maxBytes)));
      truncated = true;
      await reader.cancel();
      break;
    }
    chunks.push(value);
  }
  const text = new TextDecoder("utf-8", { fatal: false }).decode(Buffer.concat(chunks));
  return { text, bytes: Math.min(bytes, maxBytes), truncated };
}

/**
 * Fetch a URL the way a non-rendering crawler does: one HTTP request per hop,
 * no cookies, no JavaScript. Redirects are followed by hand so each hop is
 * recorded and re-checked against the private-address guard.
 */
export async function fetchRaw(
  url: string,
  userAgent: string,
  accept = "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
): Promise<RawFetchResult> {
  const started = Date.now();
  const redirects: RawFetchResult["redirects"] = [];
  let current = new URL(url);
  const base: Omit<RawFetchResult, "timeMs"> = {
    requestedUrl: url,
    finalUrl: url,
    status: null,
    redirects,
    headers: {},
    contentType: null,
    body: "",
    bytes: 0,
    truncated: false,
    error: null,
  };

  try {
    for (let hop = 0; hop <= LIMITS.maxRedirects; hop++) {
      await assertPublicUrl(current);
      const res = await fetch(current, {
        redirect: "manual",
        headers: { "User-Agent": userAgent, Accept: accept, "Accept-Language": "en" },
        signal: AbortSignal.timeout(LIMITS.fetchTimeoutMs),
      });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        redirects.push({ url: current.toString(), status: res.status });
        await res.body?.cancel();
        current = new URL(location, current);
        continue;
      }
      const { text, bytes, truncated } = await readCapped(res, LIMITS.maxResponseBytes);
      return {
        ...base,
        finalUrl: current.toString(),
        status: res.status,
        headers: Object.fromEntries(res.headers.entries()),
        contentType: res.headers.get("content-type"),
        body: text,
        bytes,
        truncated,
        timeMs: Date.now() - started,
      };
    }
    return { ...base, finalUrl: current.toString(), error: "Too many redirects", timeMs: Date.now() - started };
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.name === "TimeoutError"
          ? `Timed out after ${LIMITS.fetchTimeoutMs / 1000}s`
          : err.message
        : String(err);
    return { ...base, finalUrl: current.toString(), error: msg, timeMs: Date.now() - started };
  }
}
