# vasko-router

A single Cloudflare Worker that acts as the **router / API gateway** for the
`vasko.blog` services.

Default hostname: **`hub.vasko.blog`** (change `ROUTER_HOST` and the route in
`wrangler.jsonc` to use a different name).

---

## How it works

Every service in the table is reachable in **two** ways:

| Mode | Example | Goes to |
|---|---|---|
| By path | `https://hub.vasko.blog/webinar/room/42` | `https://webinar.vasko.blog/room/42` |
| By subdomain | `https://webinar.hub.vasko.blog/room/42` | `https://webinar.vasko.blog/room/42` |

Proxying preserves the method, body, query string and headers, adds
`X-Forwarded-*` and `X-Router-Service`, and **passes WebSockets through**
(important for `stream` and `webinar`).

Internal endpoints (router host only):

- `GET /` — index: HTML for browsers, JSON for `curl`
- `GET /_health` — health check
- `GET /_routes` — current route table

---

## Blocked services

These names are **never** routed by this Worker:
meet tv lab mc node panel club ham hi hosting


Both `/<name>/...` and `<name>.hub.vasko.blog/...` return `404`. They are served
by their own DNS records / tunnel and must stay that way.

The list lives in `BLOCKED_SERVICES` in `src/config.ts`. Remove a name from it
only if you actually want the router to take that hostname over.

---

## Structure
vasko-router/ ├── wrangler.jsonc # Worker config, domain, vars ├── package.json ├── tsconfig.json ├── routes.example.json # example KV override ├── .dev.vars.example └── src/ ├── index.ts # entry point, internal endpoints ├── router.ts # match / proxy / index / 404 ├── config.ts # <- add your services here └── types.ts # env types
---

## Setup

```bash
npm install
npx wrangler login
npm run dev          # http://localhost:8787
