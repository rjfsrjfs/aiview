import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export class UserInputError extends Error {}

/** Normalise what a person typed into an absolute http(s) URL. */
export function normalizeUrl(input: string): URL {
  let s = input.trim();
  if (!s) throw new UserInputError("Enter a web address.");
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(s)) s = `https://${s}`;
  let url: URL;
  try {
    url = new URL(s);
  } catch {
    throw new UserInputError("That doesn't look like a web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new UserInputError("Only http and https addresses can be checked.");
  }
  if (url.username || url.password) {
    throw new UserInputError("Addresses with a username or password aren't supported.");
  }
  url.hash = "";
  return url;
}

function isPrivateV4(ip: string): boolean {
  const [a, b] = ip.split(".").map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 100 && b >= 64 && b <= 127) ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 198 && (b === 18 || b === 19)) ||
    a >= 224
  );
}

function isPrivateV6(ip: string): boolean {
  const s = ip.toLowerCase();
  if (s === "::" || s === "::1") return true;
  if (s.startsWith("fc") || s.startsWith("fd")) return true; // unique local
  if (/^fe[89ab]/.test(s)) return true; // link local
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateV4(mapped[1]);
  return false;
}

export function isPrivateAddress(ip: string): boolean {
  const v = isIP(ip);
  if (v === 4) return isPrivateV4(ip);
  if (v === 6) return isPrivateV6(ip);
  return true;
}

/**
 * Refuse URLs that point at internal networks, so the tool can't be used to
 * probe our own infrastructure. Set AIVIEW_ALLOW_PRIVATE=1 for local testing.
 */
export async function assertPublicUrl(url: URL): Promise<void> {
  if (process.env.AIVIEW_ALLOW_PRIVATE === "1") return;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) {
    throw new UserInputError("Internal addresses can't be checked.");
  }
  const addresses = isIP(host)
    ? [{ address: host }]
    : await lookup(host, { all: true }).catch(() => {
        throw new UserInputError(`Couldn't find the site "${host}". Check the address.`);
      });
  if (addresses.some((a) => isPrivateAddress(a.address))) {
    throw new UserInputError("Internal addresses can't be checked.");
  }
}
