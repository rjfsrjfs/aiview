"use client";

import { useState } from "react";
import type { Report as ReportData } from "@/lib/analyze";
import { Report } from "./Report";

export function Checker() {
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [report, setReport] = useState<ReportData | null>(null);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim() || loading) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
      setReport(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <section className={report ? "hero hero-compact" : "hero"}>
        {!report && (
          <>
            <h1>See your page the way AI sees it</h1>
            <p className="lede">
              Check whether ChatGPT, Claude and Gemini can reach a page, what content they actually receive, and what they
              miss.
            </p>
          </>
        )}
        <form className="url-form" onSubmit={run}>
          <input
            type="text"
            inputMode="url"
            placeholder="https://example.com/page"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            aria-label="Page address"
            autoFocus
          />
          <button type="submit" disabled={loading || !url.trim()}>
            {loading ? "Checking…" : "Check page"}
          </button>
        </form>
        {loading && <p className="hint">Fetching as 7 AI bots and rendering with JavaScript. This takes 10 to 30 seconds.</p>}
        {error && <p className="error">{error}</p>}
      </section>
      {report && <Report report={report} />}
    </>
  );
}
