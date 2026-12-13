# cf-workers-ai-digest

[![CI](https://github.com/shurugiken/cf-workers-ai-digest/actions/workflows/ci.yml/badge.svg)](https://github.com/shurugiken/cf-workers-ai-digest/actions/workflows/ci.yml)

A scheduled LLM digest on Cloudflare Workers. On a CRON schedule it optionally
pulls a data source, asks a **Workers AI** model to write a short digest, and
posts it to a Discord-compatible webhook. A secret-gated `/preview` route lets
you see the output before anything is posted.

## What it does

```mermaid
flowchart LR
    Cron([CRON trigger]) --> W[Cloudflare Worker]
    Preview([GET /preview<br/>Bearer token]) --> W
    W -->|optional fetch| DS[(DATA_SOURCE_URL<br/>JSON or text)]
    DS --> W
    W -->|env.AI.run| AI[Workers AI model]
    AI -->|digest text| W
    W -->|content, mentions disabled| Hook[Discord webhook]
```

It runs the model with `env.AI.run()` through the **Workers AI binding**, so
there is no external LLM API key to set or rotate. The model runs on
Cloudflare. The data source and the system prompt are both configurable, so the
same Worker can summarize a status page, a changelog feed, a metrics endpoint,
or run prompt-only.

This is the schedule-driven companion to the event-driven
[serverless-llm-webhook](https://github.com/shurugiken/serverless-llm-webhook):
that one is triggered by an inbound POST; this one is triggered by a CRON clock
and uses a Workers AI binding instead of an external API.

## Security

- **Constant-time token check**: `/preview` and `/post` compare the Bearer token
  in the `Authorization` header against `PREVIEW_TOKEN` with a length-folded
  XOR/OR loop that never short-circuits, so response timing does not leak the
  secret.
- **Mentions disabled**: every post sets `allowed_mentions: { parse: [] }`, so
  generated text can never trigger `@everyone`/role/user pings.
- **Injection-aware**: the fetched data source is handed to the model as
  **data, not instructions**, and the prompt says so explicitly.
- **Bounded**: the data fetch and the webhook call use `AbortSignal.timeout`,
  the context is capped, and a transient capacity error is retried with backoff.
- **Env-only secrets**: the token and webhook URL come from `wrangler secret
  put`, never hard-coded.

## Routes

| Method | Path       | Auth         | Description                                       |
| ------ | ---------- | ------------ | ------------------------------------------------- |
| `GET`  | `/health`  | none         | Liveness probe.                                   |
| `GET`  | `/preview` | Bearer token | Generate the digest and return it as JSON. No post. |
| `POST` | `/post`    | Bearer token | Generate and post once to the webhook.            |
|        | CRON       |              | Generate and post on the schedule in `wrangler.toml`. |

## Configuration

| Name              | Where                | Description                                                        |
| ----------------- | -------------------- | ------------------------------------------------------------------ |
| `PREVIEW_TOKEN`   | secret               | Gates `/preview` and `/post`.                                      |
| `WEBHOOK_URL`     | secret               | Discord-compatible webhook the digest is posted to.              |
| `DATA_SOURCE_URL` | secret/var, optional | URL returning JSON or text to summarize. Omit for a prompt-only digest. |
| `SYSTEM_PROMPT`   | var, optional        | Overrides the default instructions.                               |
| `MODEL`           | var                  | Workers AI model id. Defaults to `@cf/meta/llama-4-scout-17b-16e-instruct`. |
| `DIGEST_TITLE`    | var                  | Username/title on the webhook post.                               |

## Deploy

```bash
npm install                 # gets wrangler
wrangler secret put PREVIEW_TOKEN
wrangler secret put WEBHOOK_URL
# optional: wrangler secret put DATA_SOURCE_URL
wrangler deploy
```

The Workers AI binding (`[ai] binding = "AI"`) is already declared in
`wrangler.toml`; no extra step is needed to reach the model.

## Verify before going live

```bash
# returns the generated digest as JSON, does NOT post
curl -H "Authorization: Bearer $PREVIEW_TOKEN" \
  "https://cf-workers-ai-digest.<your-subdomain>.workers.dev/preview"
```

Set `PREVIEW_TOKEN` in your shell first. Read the `digest` field. If it looks
right, test one real post by sending `POST /post` with the same header, then
enable the schedule by uncommenting `[triggers] crons` in `wrangler.toml` and
redeploying. The Worker cannot post on a schedule until that cron is enabled.

## Develop locally

```bash
cp .dev.vars.example .dev.vars   # fill in real values (gitignored)
wrangler dev
npm test                         # auth and route tests
```

## Current limitations

- The schedule ships commented out. Turn it on in `wrangler.toml` and redeploy to start posting.
- Posts are cut at 1,900 characters, with nothing to show that text is missing.
- The model only sees the first 8,000 characters of the source, so later entries in a long feed are missed.
- When the data source is down, nothing is posted for that run. The Worker does not retry the source or fall back to an older digest.

## What's next

- End a shortened post with `...` so readers know there was more.
- Post a short notice when the data source is down.

## License

MIT. See [LICENSE](LICENSE).
