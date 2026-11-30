# vasko-router

A single Cloudflare Worker that acts as the **router / API gateway** for the
`vasko.blog` services.

Default hostname: **`hub.vasko.blog`** (change `ROUTER_HOST` and the route in
`wrangler.jsonc` to use a different name).

## How it works

The configured services are reachable in **two** ways:

| Mode | Example | Goes to |
|---|---|---|
| By path | `https://hub.vasko.blog/webinar/room/42` | `https://webinar.vasko.blog/room/42` |
| By subdomain | `https://webinar.hub.vasko.blog/room/42` | `https://webinar.vasko.blog/room/42` |

| Service | Upstream |
|---|---|
| `webinar` | `https://webinar.vasko.blog` |
| `stream` | `https://stream.vasko.blog` |
| `blog` | `https://vasko.blog` |
| `drop` | `https://drop.vasko.blog` |
| `solve` | `https://solve.vasko.blog` |
| `api` | `https://vaskoai.grackiglas.workers.dev` |

Proxying preserves the method, body, query string and headers, adds
`X-Forwarded-*` and `X-Router-Service`, and **passes WebSockets through**
(important for `stream` and `webinar`).

Internal endpoints (router host only):

- `GET /` — index: HTML for browsers, JSON for `curl`
- `GET /_health` — health check
- `GET /_routes` — current route table

## Blocked services

These names are **never** routed by this Worker:

`meet`, `tv`, `lab`, `mc`, `node`, `panel`, `club`, `ham`, `hi`, `hosting`

Both `/<name>/...` and `<name>.hub.vasko.blog/...` return `404`. They are served
by their own DNS records / tunnel and must stay that way.

The list lives in `BLOCKED_SERVICES` in `src/config.ts`. Remove a name from it
only if you actually want the router to take that hostname over.

## Structure

```text
vasko-router/
├── wrangler.jsonc       # Worker config, custom domain, and variables
├── package.json
├── tsconfig.json
├── routes.example.json  # Example KV route override
├── .dev.vars.example    # Example local environment variables
└── src/
    ├── index.ts         # Worker entry point and internal endpoints
    ├── config.ts        # Default services and blocked hostnames
    └── types.ts         # Environment types
```

## Setup

```bash
npm install
npx wrangler login
npm run dev          # http://localhost:8787
```

For local configuration, copy `.dev.vars.example` to `.dev.vars` and adjust the
values as needed.

## Deploy

```bash
npm run deploy
```

The deployment is controlled by `wrangler.jsonc`. The `hub.vasko.blog` custom
domain and route variables can be changed there before deploying.
