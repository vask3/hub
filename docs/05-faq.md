# 05 — FAQ

**Do I need to change the links I already use?**

No. Direct addresses (`webinar.vasko.blog`, etc.) will continue to work. `hub.vasko.blog` is an additional entry point.

---

**Which address should I use — path or subdomain?**

It does not matter; both lead to the same place. Paths are more convenient for sharing, while subdomains are useful for applications that expect their own domain.

---

**Why does `hub.vasko.blog/meet/` return 404?**

That service is not available through `hub.vasko.blog`. Use its direct address.

---

**Does it work with WebSocket?**

Yes. Use `wss://hub.vasko.blog/<service>/...`.

---

**Is there a limit on how quickly I can make requests?**

The router does not impose its own limits. If the upstream service has limits, you will receive its response.

---

**Is content cached?**

No. The router does not add caching — you see whatever the service returns.

---

**Can I use `hub.vasko.blog` from a mobile app?**

Yes. It is a standard HTTPS address and works anywhere.

---

**How can I tell if the system is running?**

Open `https://hub.vasko.blog/_health`. If it returns `"ok": true`, it is running.

---

**Where do I report a problem?**

See [04 — Errors](04-errors.md) for what to include.
