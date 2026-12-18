# AIView

See a web page the way AI crawlers see it. AIView checks a URL as ChatGPT's, Claude's and Gemini's bots and shows, in plain language:

- **Can it find and cite this page?** robots.txt rules, HTTP status and noindex/nosnippet for each platform's search crawler.
- **Can it read the content?** ChatGPT's and Claude's bots don't run JavaScript, so AIView compares the raw HTML with the rendered page and lists exactly what they miss.
- **Can it read the page when a user asks?** The live, user-triggered fetchers (ChatGPT-User, Claude-User).
- **Used for AI training?** GPTBot, ClaudeBot and Google-Extended opt-out status.

It also shows an "AI reading view" (the page as clean text, the way an AI tool reads it), a bot-by-bot table, page signals (title, description, structured data, headings, llms.txt) and a list of fixes.

## Bots checked

| Platform | Search / citations | Live user fetch | Training |
|---|---|---|---|
| ChatGPT | OAI-SearchBot | ChatGPT-User | GPTBot |
| Claude | Claude-SearchBot | Claude-User | ClaudeBot |
| Gemini | Googlebot (renders JS) | n/a | Google-Extended (robots.txt token only) |

Bot details live in [`src/lib/bots.ts`](src/lib/bots.ts). Vendors change these often, so re-check that file against their docs.

## Running locally

Requires Node 20+.

```bash
npm install
npx playwright-core install chromium   # or set CHROME_PATH to an installed Chrome
npm run dev
```

Open http://localhost:3000.

### Settings (environment variables)

| Variable | Purpose |
|---|---|
| `CHROME_PATH` | Use an installed Chrome/Chromium for the rendered view instead of Playwright's download. |
| `AIVIEW_BROWSER_PROXY` | Optional outbound proxy for the headless browser. |
| `AIVIEW_MAX_SITE_PAGES` | Page cap for whole-site checks (default and maximum 50). |
| `AIVIEW_ALLOW_PRIVATE` | Set to `1` only for local testing to allow localhost/private addresses. |

## Limits built in

- 50 pages max per site check (site mode is coming in step 2).
- 60 checks per hour per user, at most 2 headless browser pages at once.
- 15s fetch / 25s render timeouts, 5 MB max per response, 5 redirects max.
- Internal and private network addresses are refused.
- The core tool uses no AI APIs, so it costs no AI tokens.

## Deploying

The included `Dockerfile` uses Playwright's official image, so Chromium works out of the box. Deploy it to any container host (Fly.io, Render, Cloud Run, etc.).

## Tests

```bash
npm test          # unit tests
npm run typecheck
```

## Known limits

- Requests come from AIView's servers with each bot's user agent, not from the bots' real IPs. Firewalls that verify bots by IP may treat the real bots differently.
- Google's renderer is approximated with headless Chromium.
- The Claude-SearchBot and ClaudeBot user-agent strings follow Anthropic's published Claude-User pattern but are not published in full.
