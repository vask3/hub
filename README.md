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

