"use client";

import { useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import type { Level, PlatformResult, Report as ReportData, View } from "@/lib/analyze";

const LEVEL_LABEL: Record<Level, string> = { good: "Good", warn: "Needs attention", bad: "Problem", info: "Info" };

function overall(p: PlatformResult): Level {
  const levels = p.checks.filter((c) => c.level !== "info").map((c) => c.level);
  if (levels.includes("bad")) return "bad";
  if (levels.includes("warn")) return "warn";
  return "good";
}

function Dot({ level }: { level: Level }) {
  return <span className={`dot dot-${level}`} aria-label={LEVEL_LABEL[level]} />;
}

function PlatformCard({ p }: { p: PlatformResult }) {
  const lvl = overall(p);
  return (
    <article className={`card platform platform-${lvl}`}>
      <header>
        <div>
          <h3>{p.name}</h3>
          <span className="muted">{p.vendor}</span>
        </div>
        <span className={`pill pill-${lvl}`}>{LEVEL_LABEL[lvl]}</span>
      </header>
      <ul className="checks">
        {p.checks.map((c) => (
          <li key={c.id}>
            <Dot level={c.level} />
            <div>
              <strong>{c.label}</strong>
              <p>{c.summary}</p>
            </div>
          </li>
        ))}
      </ul>
    </article>
  );
}

type Tab = "reading" | "missing" | "bots" | "signals";

function ReadingView({ report }: { report: ReportData }) {
  const options = report.platforms
    .filter((p) => p.viewId)
    .map((p) => ({ key: p.id, label: `${p.name} sees`, viewId: p.viewId! }));
  const [sel, setSel] = useState(options[0]?.key);
  const chosen = options.find((o) => o.key === sel) ?? options[0];
  const view: View | undefined = report.views.find((v) => v.id === chosen?.viewId);
  if (!view) return <p className="muted">No readable content was received.</p>;
  const e = view.extraction;
  return (
    <div className="reading">
      <div className="segmented" role="tablist">
        {options.map((o) => (
          <button key={o.key} role="tab" aria-selected={o.key === chosen?.key} onClick={() => setSel(o.key)}>
            {o.label}
          </button>
        ))}
      </div>
      <p className="muted small">
        {view.label} · {e.wordCount.toLocaleString()} words · about {e.approxTokens.toLocaleString()} tokens
      </p>
      <div className="reader">
        <h2 className="reader-title">{e.title ?? "(no title)"}</h2>
        {e.metaDescription && <p className="reader-desc">{e.metaDescription}</p>}
        {e.markdown ? (
          <ReactMarkdown remarkPlugins={[remarkGfm]} components={{ img: () => null }}>
            {e.markdown}
          </ReactMarkdown>
        ) : (
          <p className="muted">No main content could be extracted. The bot sees an essentially empty page.</p>
        )}
      </div>
    </div>
  );
}

function Missing({ report }: { report: ReportData }) {
  const c = report.comparison;
  if (!c) return <p className="muted">We couldn't compare the raw and rendered page{report.render.error ? `: ${report.render.error}` : "."}</p>;
  return (
    <div className="missing">
      <div className="meter-row">
        <div>
          <div className="big">{Math.round(c.textCoverage * 100)}%</div>
          <div className="muted small">of the visible text is readable without JavaScript</div>
        </div>
        <div className="meter" aria-hidden>
          <div className="meter-fill" style={{ width: `${Math.round(c.textCoverage * 100)}%` }} />
        </div>
        <div className="muted small">
          {c.rawWords.toLocaleString()} words in HTML · {c.renderedWords.toLocaleString()} after JavaScript
        </div>
      </div>
      {c.missingBlocks.length === 0 ? (
        <p>Nothing important is hidden behind JavaScript. ChatGPT and Claude get the same text Google does.</p>
      ) : (
        <>
          <h4>Text only visible after JavaScript ({c.missingBlocks.length} blocks)</h4>
          <p className="muted small">ChatGPT and Claude can't see any of this.</p>
          <ul className="missing-list">
            {c.missingBlocks.slice(0, 200).map((b, i) => (
              <li key={i}>{b}</li>
            ))}
          </ul>
        </>
      )}
      {c.missingHeadings.length > 0 && (
        <>
          <h4>Headings only visible after JavaScript</h4>
          <ul className="missing-list">
            {c.missingHeadings.map((h, i) => (
              <li key={i}>
                <span className="tag">H{h.level}</span> {h.text}
              </li>
            ))}
          </ul>
        </>
      )}
      {c.missingInternalLinks.length > 0 && (
        <>
          <h4>Internal links only visible after JavaScript ({c.missingInternalLinks.length})</h4>
          <ul className="missing-list mono">
            {c.missingInternalLinks.slice(0, 100).map((l) => (
              <li key={l}>{l}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

function Bots({ report }: { report: ReportData }) {
  return (
    <div className="bots">
      <p className="muted small">{report.robots.note}</p>
      <table>
        <thead>
          <tr>
            <th>Bot</th>
            <th>Purpose</th>
            <th>robots.txt</th>
            <th>HTTP</th>
            <th>JavaScript</th>
          </tr>
        </thead>
        <tbody>
          {report.platforms.flatMap((p) =>
            p.bots.map((b) => (
              <tr key={b.bot.id}>
                <td>
                  <strong>{b.bot.label}</strong>
                  <div className="muted small">{p.name}</div>
                </td>
                <td className="small">{b.bot.description}</td>
                <td className="small">
                  <Dot level={b.robots.allowed ? "good" : "bad"} /> {b.robots.allowed ? "Allowed" : "Blocked"}
                  {b.robots.matchedLine && <code className="block">{b.robots.matchedLine.text}</code>}
                  {!b.robots.namedExplicitly && report.robots.state === "found" && <div className="muted">via the * rules</div>}
                  {b.bot.obeysRobots === "may-not" && <div className="muted">May ignore robots.txt</div>}
                </td>
                <td className="small">
                  {b.http ? (
                    b.http.error ? (
                      <span className="text-bad">{b.http.error}</span>
                    ) : (
                      <>
                        <Dot level={b.http.status && b.http.status < 300 ? "good" : "bad"} /> {b.http.status}
                        {b.http.redirects.length > 0 && <div className="muted">{b.http.redirects.length} redirect(s)</div>}
                      </>
                    )
                  ) : (
                    <span className="muted">Doesn&apos;t fetch</span>
                  )}
                  {b.directives.length > 0 && <div className="muted">{b.directives.join(", ")}</div>}
                </td>
                <td className="small">{b.bot.rendersJs ? "Runs it" : "Doesn't run it"}</td>
              </tr>
            )),
          )}
        </tbody>
      </table>
      {report.robots.state === "found" && (
        <details>
          <summary>Show robots.txt</summary>
          <pre className="code">{report.robots.text}</pre>
        </details>
      )}
    </div>
  );
}

function Signals({ report }: { report: ReportData }) {
  const view = report.views.find((v) => v.id === "rendered") ?? report.views[0];
  if (!view) return <p className="muted">No page content to inspect.</p>;
  const e = view.extraction;
  const rows: [string, React.ReactNode][] = [
    ["Title", e.title ?? <span className="text-bad">Missing</span>],
    ["Meta description", e.metaDescription ?? <span className="text-bad">Missing</span>],
    ["Canonical", e.canonical ?? <span className="muted">None</span>],
    ["Language", e.lang ?? <span className="muted">Not set</span>],
    ["Meta robots", e.metaRobots ?? <span className="muted">None</span>],
    ["Bot-specific meta tags", Object.keys(e.botMetaTags).length ? Object.entries(e.botMetaTags).map(([k, v]) => `${k}: ${v}`).join("; ") : <span className="muted">None</span>],
    ["Structured data", e.structuredData.types.length ? e.structuredData.types.join(", ") : <span className="text-warn">None found</span>],
    ["llms.txt", report.llmsTxt.found ? <a href={report.llmsTxt.url} target="_blank" rel="noreferrer">Found</a> : <span className="muted">Not found</span>],
    ["Images", `${e.images.total} total, ${e.images.missingAlt} without alt text`],
    ["Links", `${e.links.filter((l) => l.internal).length} internal, ${e.links.filter((l) => !l.internal).length} external`],
  ];
  return (
    <div className="signals">
      <table className="kv">
        <tbody>
          {rows.map(([k, v]) => (
            <tr key={k}>
              <th>{k}</th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h4>Heading outline</h4>
      {e.headings.length === 0 ? (
        <p className="muted">No headings.</p>
      ) : (
        <ul className="outline">
          {e.headings.slice(0, 100).map((h, i) => (
            <li key={i} style={{ paddingLeft: `${(h.level - 1) * 16}px` }}>
              <span className="tag">H{h.level}</span> {h.text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Report({ report }: { report: ReportData }) {
  const [tab, setTab] = useState<Tab>("reading");
  const tabs: [Tab, string][] = [
    ["reading", "AI reading view"],
    ["missing", "What's missing"],
    ["bots", "Bots & robots.txt"],
    ["signals", "Page signals"],
  ];
  return (
    <section className="report">
      <div className="report-head">
        <div>
          <a className="report-url" href={report.finalUrl} target="_blank" rel="noreferrer">
            {report.finalUrl}
          </a>
          <div className="muted small">
            Checked {new Date(report.checkedAt).toLocaleString()} in {(report.durationMs / 1000).toFixed(1)}s
          </div>
        </div>
      </div>

      <div className="platforms">
        {report.platforms.map((p) => (
          <PlatformCard key={p.id} p={p} />
        ))}
      </div>

      {report.recommendations.length > 0 && (
        <div className="card recs">
          <h3>What to fix</h3>
          <ul>
            {report.recommendations.map((r, i) => (
              <li key={i}>
                <Dot level={r.level} />
                <div>
                  <strong>{r.title}</strong>
                  <p>{r.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="main-grid">
        <div className="card">
          <nav className="tabs" role="tablist">
            {tabs.map(([id, label]) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>
                {label}
              </button>
            ))}
          </nav>
          <div className="tab-body">
            {tab === "reading" && <ReadingView report={report} />}
            {tab === "missing" && <Missing report={report} />}
            {tab === "bots" && <Bots report={report} />}
            {tab === "signals" && <Signals report={report} />}
          </div>
        </div>
        <aside className="card shot">
          <h4>What a person sees</h4>
          {report.render.screenshot ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={`data:image/png;base64,${report.render.screenshot}`} alt="Screenshot of the rendered page on a phone" />
          ) : (
            <p className="muted small">No screenshot{report.render.error ? `: ${report.render.error}` : ""}</p>
          )}
        </aside>
      </div>

      <details className="caveats">
        <summary>How this check works and its limits</summary>
        <ul>
          {report.caveats.map((c, i) => (
            <li key={i}>{c}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
