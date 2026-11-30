# 03 — Usage

## In a browser

Simply open the address:

```
https://hub.vasko.blog
```

From there, navigate as usual — everything works just like the service's direct address.

## With `curl`

```bash
curl https://hub.vasko.blog/webinar/
```

With query parameters:

```bash
curl "https://hub.vasko.blog/api/items?limit=10"
```

With a body (POST):

```bash
curl -X POST https://hub.vasko.blog/api/items \
  -H "Content-Type: application/json" \
  -d '{"name":"test"}'
```

## From JavaScript

```js
const res = await fetch("https://hub.vasko.blog/api/items");
const data = await res.json();
```

With a body:

```js
await fetch("https://hub.vasko.blog/api/items", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ name: "test" }),
});
```

## WebSocket

It works directly — use the same address with the `wss://` scheme:

```js
const ws = new WebSocket("wss://hub.vasko.blog/stream/live");
```

## What is preserved

Everything you send reaches the service unchanged:

- The method (`GET`, `POST`, `PUT`, `DELETE`, etc.)
- The request body
- Query parameters after `?`
- All headers you set

## Additional headers

The service also sees several headers that tell it where the request came from:

| Header | Meaning |
|---|---|
| `X-Forwarded-Host` | Address opened by the client |
| `X-Forwarded-Proto` | `https` |
| `X-Forwarded-For` | Client IP address |
| `X-Real-IP` | Client IP address |
| `X-Router-Service` | Service name |

## CORS

If you make browser requests to another domain, check whether the service returns `Access-Control-Allow-Origin`. If it is missing, let us know which domain you need.

## Next step

→ [04 — Errors](04-errors.md)
