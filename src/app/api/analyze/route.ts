import { NextResponse } from "next/server";
import { analyzeUrl } from "@/lib/analyze";
import { UserInputError } from "@/lib/url";

export const runtime = "nodejs";
export const maxDuration = 60;

// Simple per-client hourly cap so one person can't run the tool hot.
// In-memory, so it resets on restart; replace with a shared store when deployed.
const HOURLY_LIMIT = 60;
const hits = new Map<string, number[]>();

function rateLimited(client: string): boolean {
  const now = Date.now();
  const recent = (hits.get(client) ?? []).filter((t) => now - t < 3_600_000);
  if (recent.length >= HOURLY_LIMIT) {
    hits.set(client, recent);
    return true;
  }
  recent.push(now);
  hits.set(client, recent);
  return false;
}

export async function POST(req: Request) {
  const client = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (rateLimited(client)) {
    return NextResponse.json({ error: `Limit reached: ${HOURLY_LIMIT} checks per hour. Try again later.` }, { status: 429 });
  }

  let body: { url?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON like {\"url\": \"https://example.com\"}." }, { status: 400 });
  }
  if (typeof body.url !== "string") {
    return NextResponse.json({ error: "Enter a web address." }, { status: 400 });
  }

  try {
    const report = await analyzeUrl(body.url);
    return NextResponse.json(report);
  } catch (err) {
    if (err instanceof UserInputError) {
      return NextResponse.json({ error: err.message }, { status: 400 });
    }
    console.error("analyze failed", err);
    return NextResponse.json({ error: "Something went wrong while checking that page." }, { status: 500 });
  }
}
