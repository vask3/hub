# 04 — Errors

## What you see

If something goes wrong, the response is JSON:

```json
{
  "error": "unknown_service",
  "path": "/meet/",
  "available": ["webinar", "stream", "blog", "drop", "solve", "api"]
}
```

The `error` field tells you what happened. The `available` field lists the services that exist.

## Error codes

### `404 — unknown_service`

The service does not exist or is not public.

**What to do:** check the `available` list or open `https://hub.vasko.blog/`.

---

### `502 — upstream_unreachable`

The service exists but is not responding right now.

**What to do:** wait a minute and try again. If the problem continues, the service is down; the address is not the issue.

---

### `508 — routing_loop`

A configuration error — the service points to itself.

**What to do:** there is nothing you can do on your end. Report the issue.

---

### `500 — router_failure`

An unexpected error.

**What to do:** try again. If it keeps happening, report the address you opened.

## What to include when reporting a problem

1. The exact address you opened
2. The approximate time
3. What you expected to see
4. What you saw

## Next step

→ [05 — FAQ](05-faq.md)
