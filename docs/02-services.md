# 02 — Services

Complete list of services available through `hub.vasko.blog`.

| Service | Path | Subdomain | Description |
|---|---|---|---|
| `webinar` | `hub.vasko.blog/webinar/` | `webinar.hub.vasko.blog` | Webinars |
| `stream` | `hub.vasko.blog/stream/` | `stream.hub.vasko.blog` | Live video |
| `blog` | `hub.vasko.blog/blog/` | `blog.hub.vasko.blog` | Blog |
| `drop` | `hub.vasko.blog/drop/` | `drop.hub.vasko.blog` | File sharing |
| `solve` | `hub.vasko.blog/solve/` | `solve.hub.vasko.blog` | Solve |
| `api` | `hub.vasko.blog/api/` | `api.hub.vasko.blog` | Main API |

## Examples

**Webinar:**

```
https://hub.vasko.blog/webinar/room/42
```

**Live video:**

```
https://hub.vasko.blog/stream/live
```

**File:**

```
https://hub.vasko.blog/drop/a1b2c3
```

## System endpoints

| Address | Returns |
|---|---|
| `https://hub.vasko.blog/` | List of services |
| `https://hub.vasko.blog/_health` | Whether the system is running |
| `https://hub.vasko.blog/_routes` | Technical list of routes |

## If a service does not open

If you see `404`, the service either does not exist or is not publicly available through `hub.vasko.blog`. Try its direct address.

If you see `502`, the service is temporarily unavailable. Try again in a minute.

→ [04 — Errors](04-errors.md)

## Next step

→ [03 — Usage](03-usage.md)
