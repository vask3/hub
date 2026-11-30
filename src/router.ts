import type { Env } from "./types";
import { BLOCKED_SERVICES, type ServiceRoute } from "./config";

/** Hop-by-hop headers that must not be forwarded (RFC 7230). */
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailer",
  "transfer-encoding",
]);

const BLOCKED = new Set(BLOCKED_SERVICES.map((n) => n.toLowerCase()));

export interface Match {
  route: ServiceRoute;
  /** Path forwarded to the upstream (no query string) */
  path: string;
  mode: "path" | "subdomain";
}

/* ────────────────────────────  Match  ──────────────────────────── */

export function matchRoute(
  url: URL,
  routes: ServiceRoute[],
  routerHost: string,
): Match | null {
  const host = url.hostname.toLowerCase();
  const active = routes.filter((r) => r.enabled !== false);

  // 1) Subdomain mode: <name>.<routerHost>
  if (routerHost && host.endsWith("." + routerHost)) {
    const prefix = host.slice(0, -(routerHost.length + 1));
    const name = prefix.split(".")[0].toLowerCase();

    if (BLOCKED.has(name)) return null;

    const route = active.find((r) => r.name.toLowerCase() === name);
    if (route) {
      // No prefix to strip in subdomain mode - the path passes through as-is.
      return { route, path: url.pathname, mode: "subdomain" };
    }
  }

  // 2) Path mode: /<name> or /<name>/...
  const pathname = url.pathname;
  for (const route of active) {
    const name = route.name.toLowerCase();
    if (BLOCKED.has(name)) continue;

    const base = "/" + route.name;
    if (pathname === base || pathname.startsWith(base + "/")) {
      const rest = pathname.slice(base.length); // "" | "/" | "/..."
      return {
        route,
        path: route.stripPrefix === false ? pathname : rest,
        mode: "path",
      };
    }
  }

  return null;
}

/* ───────────────────────────  Upstream  ────────────────────────── */

export function buildUpstreamUrl(route: ServiceRoute, path: string, search: string): URL {
  const base = new URL(route.target);
  const basePath = base.pathname.replace(/\/+$/, "");

  let finalPath = basePath + path;
  if (!finalPath.startsWith("/")) finalPath = "/" + finalPath;
  if (finalPath === "") finalPath = "/";

  return new URL(base.origin + finalPath + search);
}

function buildHeaders(request: Request, route: ServiceRoute, url: URL): Headers {
  const headers = new Headers();

  for (const [key, value] of request.headers) {
    const lower = key.toLowerCase();
    if (lower === "host") continue;
    if (HOP_BY_HOP.has(lower)) continue;
    headers.set(key, value);
  }

  // WebSocket passthrough
  const upgrade = request.headers.get("Upgrade");
  if (upgrade) {
    headers.set("Upgrade", upgrade);
    headers.set("Connection", "Upgrade");
  }

  // Client identity / original host
  const clientIp = request.headers.get("CF-Connecting-IP");
  const forwardedFor = request.headers.get("X-Forwarded-For");
  if (clientIp) {
    headers.set("X-Forwarded-For", forwardedFor ? `${forwardedFor}, ${clientIp}` : clientIp);
    headers.set("X-Real-IP", clientIp);
  }
  headers.set("X-Forwarded-Host", url.hostname);
  headers.set("X-Forwarded-Proto", url.protocol.replace(":", ""));
  headers.set("X-Router-Service", route.name);

  return headers;
}

/* ────────────────────────────  Proxy  ─────────────────────────── */

/**
 * Rewrite an upstream redirect so the browser stays on the router host.
 * https://webinar.vasko.blog/room/42  ->  https://hub.vasko.blog/webinar/room/42
 */
function rewriteLocation(
  location: string,
  upstreamUrl: URL,
  route: ServiceRoute,
  match: Match,
  routerHost: string,
): string {
  let loc: URL;
  try {
    loc = new URL(location, upstreamUrl);
  } catch {
    return location;
  }

  if (loc.hostname.toLowerCase() !== upstreamUrl.hostname.toLowerCase()) {
    return location;
  }

  const basePath = new URL(route.target).pathname.replace(/\/+$/, "");
  let path = loc.pathname;
  if (basePath && path.startsWith(basePath)) {
    path = path.slice(basePath.length);
  }
  if (!path) path = "/";

  const host = match.mode === "path" ? routerHost : `${route.name}.${routerHost}`;
  const prefix = match.mode === "path" ? `/${route.name}` : "";
  return `https://${host}${prefix}${path}${loc.search}${loc.hash}`;
}

export async function proxy(
  request: Request,
  env: Env,
  match: Match,
  url: URL,
): Promise<Response> {
  const { route } = match;
  const upstreamUrl = buildUpstreamUrl(route, match.path, url.search);

  // Guard against an infinite loop
  if (upstreamUrl.hostname.toLowerCase() === url.hostname.toLowerCase()) {
    return json(
      {
        error: "routing_loop",
        message: `Service "${route.name}" points at the router's own hostname.`,
      },
      508,
    );
  }

  const init: RequestInit = {
    method: request.method,
    headers: buildHeaders(request, route, url),
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = request.body;
  }

  let response: Response;
  try {
    response = await fetch(new Request(upstreamUrl.toString(), init));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return json(
      {
        error: "upstream_unreachable",
        service: route.name,
        upstream: upstreamUrl.origin,
        message,
      },
      502,
    );
  }

  // 101 Switching Protocols (WebSocket) - return untouched
  if (response.status === 101) return response;

  const headers = new Headers(response.headers);
  headers.set("X-Router-Service", route.name);
  headers.set("X-Router-Mode", match.mode);

  if (env.CORS_ORIGIN) {
    headers.set("Access-Control-Allow-Origin", env.CORS_ORIGIN);
    headers.append("Vary", "Origin");
  }

  // Keep the browser on the router host when the upstream redirects to itself.
  if (response.status >= 300 && response.status < 400) {
    const location = headers.get("Location");
    if (location) {
      headers.set("Location", rewriteLocation(location, upstreamUrl, route, match, url.hostname));
    }
  }

  // Cookies set for the upstream domain would be rejected on the router host.
  const cookies = headers.getSetCookie?.() ?? [];
  if (cookies.length) {
    headers.delete("Set-Cookie");
    for (const cookie of cookies) {
      headers.append("Set-Cookie", cookie.replace(/;\s*Domain=[^;]+/i, ""));
    }
  }

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/* ────────────────────────────  Helpers  ───────────────────────── */

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export function corsPreflight(env: Env): Response {
  return new Response(null, {
    status: 204,
    headers: {
      "access-control-allow-origin": env.CORS_ORIGIN || "*",
      "access-control-allow-methods": "GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS",
      "access-control-allow-headers": "*",
      "access-control-max-age": "86400",
    },
  });
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const activeRoutes = (routes: ServiceRoute[]) =>
  routes.filter((r) => r.enabled !== false && !BLOCKED.has(r.name.toLowerCase()));

/* ────────────────────────────  Layout  ────────────────────────── */

const STYLES = `
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 3rem 1.25rem 4rem;
    font: 15px/1.65 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: #0b0d10; color: #e6e8eb;
  }
  .wrap { max-width: 880px; margin: 0 auto; }
  header { margin-bottom: 2.25rem; }
  h1 { font-size: 1.4rem; margin: 0 0 .3rem; letter-spacing: -.015em; }
  h2 { font-size: 1.05rem; margin: 2.5rem 0 .75rem; letter-spacing: -.01em; }
  h3 { font-size: .92rem; margin: 1.75rem 0 .5rem; color: #cfd4da; }
  p { margin: 0 0 1rem; }
  .sub { margin: 0; color: #8b939e; font-size: .9rem; }
  .nav { display: flex; gap: .5rem; flex-wrap: wrap; margin-top: 1.1rem; }
  .btn {
    display: inline-block; padding: .45rem .85rem; border-radius: 6px;
    background: #f6821f; color: #0b0d10; font-weight: 600; font-size: .82rem;
    text-decoration: none;
  }
  .btn:hover { background: #ff9a45; }
  .btn.ghost {
    background: transparent; color: #c9ced5;
    border: 1px solid #262b33;
  }
  .btn.ghost:hover { border-color: #3a414b; color: #fff; }
  table { width: 100%; border-collapse: collapse; margin: .5rem 0 1rem; }
  th, td { text-align: left; padding: .65rem .5rem; border-bottom: 1px solid #1c2027; vertical-align: top; }
  th { font-size: .7rem; text-transform: uppercase; letter-spacing: .08em; color: #6b7480; font-weight: 600; }
  a { color: #f6821f; text-decoration: none; }
  a:hover { text-decoration: underline; }
  .muted { color: #8b939e; font-size: .85rem; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .82rem; }
  code {
    background: #16191f; padding: .12rem .38rem; border-radius: 4px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .84em;
  }
  pre {
    background: #101318; border: 1px solid #1c2027; border-radius: 8px;
    padding: .9rem 1rem; overflow-x: auto; margin: 0 0 1rem;
  }
  pre code { background: none; padding: 0; font-size: .82rem; }
  ul { padding-left: 1.15rem; margin: 0 0 1rem; }
  li { margin-bottom: .35rem; }
  footer { margin-top: 3rem; padding-top: 1.25rem; border-top: 1px solid #1c2027; color: #5c646f; font-size: .78rem; }
  .pill {
    display: inline-block; padding: .1rem .45rem; border-radius: 999px;
    background: #16261a; color: #6ee7a0; font-size: .7rem; font-weight: 600;
    letter-spacing: .04em; text-transform: uppercase;
  }
`;

function shell(opts: { title: string; subtitle: string; body: string; footer: string }): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(opts.title)}</title>
<style>${STYLES}</style>
</head>
<body>
<div class="wrap">
${opts.body}
<footer>${opts.footer}</footer>
</div>
</body>
</html>`;
}

/* ────────────────────────────  Index  ─────────────────────────── */

export function indexPage(
  request: Request,
  env: Env,
  routes: ServiceRoute[],
  routerHost: string,
): Response {
  const active = activeRoutes(routes);
  const accept = request.headers.get("Accept") || "";

  if (!accept.includes("text/html")) {
    return json({
      router: routerHost,
      documentation: `https://${routerHost}/docs`,
      services: active.map((r) => ({
        name: r.name,
        path: `https://${routerHost}/${r.name}/`,
        subdomain: `https://${r.name}.${routerHost}/`,
        target: r.target,
        description: r.description ?? null,
      })),
    });
  }

  const rows = active
    .map(
      (r) => `
      <tr>
        <td><a href="/${escapeHtml(r.name)}/"><strong>${escapeHtml(r.name)}</strong></a></td>
        <td class="muted">${escapeHtml(r.description ?? "")}</td>
        <td class="mono"><a href="/${escapeHtml(r.name)}/">/${escapeHtml(r.name)}/</a></td>
        <td class="mono muted">${escapeHtml(r.name)}.${escapeHtml(routerHost)}</td>
      </tr>`,
    )
    .join("");

  const body = `
<header>
  <h1>${escapeHtml(env.INDEX_TITLE || routerHost)}</h1>
  <p class="sub">One entry point for every service on <span class="mono">${escapeHtml(routerHost)}</span>.</p>
  <nav class="nav">
    <a class="btn" href="/docs">Documentation &rarr;</a>
    <a class="btn ghost" href="/_health">Health</a>
    <a class="btn ghost" href="/_routes">Routes (JSON)</a>
  </nav>
</header>

<h2>Services</h2>
<table>
  <thead>
    <tr><th>Service</th><th>Description</th><th>By path</th><th>By subdomain</th></tr>
  </thead>
  <tbody>${rows}</tbody>
</table>

<h2>How to reach a service</h2>
<p>Every service answers on two addresses. Both go to the same place.</p>
<pre><code>https://${escapeHtml(routerHost)}/webinar/room/42   &larr; by path
https://webinar.${escapeHtml(routerHost)}/room/42   &larr; by subdomain</code></pre>
<p class="muted">Method, body, query string and headers are forwarded unchanged. WebSockets pass through.</p>`;

  const footer = `${active.length} active services &middot; <a href="/docs">docs</a> &middot; <a href="/_health">health</a> &middot; <a href="/_routes">routes</a>`;

  return new Response(
    shell({ title: env.INDEX_TITLE || routerHost, subtitle: "", body, footer }),
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

/* ────────────────────────────  Docs  ──────────────────────────── */

export function docsPage(
  env: Env,
  routes: ServiceRoute[],
  routerHost: string,
): Response {
  const active = activeRoutes(routes);

  const serviceRows = active
    .map(
      (r) => `
      <tr>
        <td class="mono"><strong>${escapeHtml(r.name)}</strong></td>
        <td class="mono"><a href="/${escapeHtml(r.name)}/">/${escapeHtml(r.name)}/</a></td>
        <td class="mono muted">${escapeHtml(r.name)}.${escapeHtml(routerHost)}</td>
        <td class="muted">${escapeHtml(r.description ?? "")}</td>
      </tr>`,
    )
    .join("");

  const commandsSection = `
<h2>Command reference</h2>
<p>Every command below works against the router. Replace <code>&lt;service&gt;</code> with any service name from the Services table.</p>

<h3>Any service</h3>
<table>
  <thead><tr><th>Goal</th><th>Command</th></tr></thead>
  <tbody>
    <tr><td>Open the home page</td><td><code>curl https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Status code only</td><td><code>curl -s -o /dev/null -w "%{http_code}" https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Response headers only</td><td><code>curl -sI https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Full request/response trace</td><td><code>curl -v https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Follow redirects</td><td><code>curl -L https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Send JSON</td><td><code>curl -X POST -H "Content-Type: application/json" -d '{"k":"v"}' https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Send form data</td><td><code>curl -X POST -F "name=value" https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Upload a file</td><td><code>curl -F "file=@photo.jpg" https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Download to disk</td><td><code>curl -O https://${escapeHtml(routerHost)}/&lt;service&gt;/file.zip</code></td></tr>
    <tr><td>Bearer token</td><td><code>curl -H "Authorization: Bearer $TOKEN" https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Basic auth</td><td><code>curl -u user:pass https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Custom header</td><td><code>curl -H "X-Custom: value" https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Query string</td><td><code>curl "https://${escapeHtml(routerHost)}/&lt;service&gt;/?limit=10&amp;page=2"</code></td></tr>
    <tr><td>Compressed response</td><td><code>curl --compressed https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>Timeout</td><td><code>curl --max-time 10 https://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
    <tr><td>WebSocket</td><td><code>wscat -c wss://${escapeHtml(routerHost)}/&lt;service&gt;/</code></td></tr>
  </tbody>
</table>

<h3>Webinar</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/webinar/
curl https://${escapeHtml(routerHost)}/webinar/room/42
curl -sI https://${escapeHtml(routerHost)}/webinar/
wscat -c wss://${escapeHtml(routerHost)}/webinar/room/42</code></pre>

<h3>Stream</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/stream/
curl https://${escapeHtml(routerHost)}/stream/live
curl -sI https://${escapeHtml(routerHost)}/stream/
wscat -c wss://${escapeHtml(routerHost)}/stream/live</code></pre>

<h3>Blog</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/blog/
curl https://${escapeHtml(routerHost)}/blog/post/hello
curl -s -o /dev/null -w "%{http_code}" https://${escapeHtml(routerHost)}/blog/</code></pre>

<h3>Drop</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/drop/
curl -F "file=@photo.jpg" https://${escapeHtml(routerHost)}/drop/upload
curl -O https://${escapeHtml(routerHost)}/drop/a1b2c3</code></pre>

<h3>Solve</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/solve/
curl -X POST -H "Content-Type: application/json" -d '{"input":"test"}' https://${escapeHtml(routerHost)}/solve/</code></pre>

<h3>API</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/api/
curl "https://${escapeHtml(routerHost)}/api/items?limit=10"
curl -X POST https://${escapeHtml(routerHost)}/api/items
curl -X DELETE https://${escapeHtml(routerHost)}/api/items/42
curl -H "Authorization: Bearer $TOKEN" https://${escapeHtml(routerHost)}/api/me</code></pre>

<h3>Diagnostics</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/_health
curl https://${escapeHtml(routerHost)}/_routes
curl -sI https://${escapeHtml(routerHost)}/webinar/ | grep -i x-router</code></pre>

<h3>Test every service at once</h3>
<pre><code>for service in webinar stream blog drop solve api; do
  printf '%s: ' "$service"
  curl -s -o /dev/null -w '%{http_code}\\n' "https://${escapeHtml(routerHost)}/$service/"
done</code></pre>`;

  const body = `
<header>
  <h1>Documentation</h1>
  <p class="sub">Everything you need to use <span class="mono">${escapeHtml(routerHost)}</span>.</p>
  <nav class="nav">
    <a class="btn ghost" href="/">&larr; Back to services</a>
  </nav>
</header>

<h2>Overview</h2>
<p>
  <span class="mono">${escapeHtml(routerHost)}</span> is a single entry point in front of every
  service. Instead of remembering a different hostname per service, you use one.
</p>
<p>Each service is reachable in two ways, and both lead to the same place:</p>
<pre><code>https://${escapeHtml(routerHost)}/webinar/room/42   &larr; by path
https://webinar.${escapeHtml(routerHost)}/room/42   &larr; by subdomain</code></pre>

<h2>Services</h2>
<table>
  <thead>
    <tr><th>Service</th><th>By path</th><th>By subdomain</th><th>Description</th></tr>
  </thead>
  <tbody>${serviceRows}</tbody>
</table>

<h2>Endpoints</h2>
<table>
  <thead><tr><th>Endpoint</th><th>Returns</th></tr></thead>
  <tbody>
    <tr><td class="mono">GET /</td><td>Service index &mdash; HTML in a browser, JSON for <code>curl</code></td></tr>
    <tr><td class="mono">GET /docs</td><td>This page</td></tr>
    <tr><td class="mono">GET /_health</td><td>Health check as JSON</td></tr>
    <tr><td class="mono">GET /_routes</td><td>Current route table as JSON</td></tr>
  </tbody>
</table>

<h2>Usage</h2>

<h3>Browser</h3>
<p>Open <span class="mono">https://${escapeHtml(routerHost)}</span> and pick a service. Everything behaves exactly as on the service's own address.</p>

<h3>curl</h3>
<pre><code>curl https://${escapeHtml(routerHost)}/webinar/

curl "https://${escapeHtml(routerHost)}/api/items?limit=10"

curl -X POST https://${escapeHtml(routerHost)}/api/items \\
  -H "Content-Type: application/json" \\
  -d '{"name":"test"}'</code></pre>

<h3>JavaScript</h3>
<pre><code>const res = await fetch("https://${escapeHtml(routerHost)}/api/items");
const data = await res.json();</code></pre>

<h3>WebSocket</h3>
<p>Same address, <code>wss://</code> scheme:</p>
<pre><code>const ws = new WebSocket("wss://${escapeHtml(routerHost)}/stream/live");</code></pre>

<h2>What is preserved</h2>
<ul>
  <li>HTTP method (<code>GET</code>, <code>POST</code>, <code>PUT</code>, <code>DELETE</code>, &hellip;)</li>
  <li>Request body</li>
  <li>Query string</li>
  <li>All client headers</li>
  <li>WebSocket connections</li>
</ul>

<h2>Headers added</h2>
<table>
  <thead><tr><th>Header</th><th>Value</th></tr></thead>
  <tbody>
    <tr><td class="mono">X-Forwarded-Host</td><td>Hostname the client opened</td></tr>
    <tr><td class="mono">X-Forwarded-Proto</td><td><code>https</code></td></tr>
    <tr><td class="mono">X-Forwarded-For</td><td>Client IP</td></tr>
    <tr><td class="mono">X-Real-IP</td><td>Client IP</td></tr>
    <tr><td class="mono">X-Router-Service</td><td>Service name</td></tr>
  </tbody>
</table>

<h2>Errors</h2>
<p>Failures return JSON with an <code>error</code> field.</p>
<table>
  <thead><tr><th>Code</th><th>Error</th><th>Meaning</th></tr></thead>
  <tbody>
    <tr><td class="mono">404</td><td class="mono">unknown_service</td><td>The service does not exist or is not public here</td></tr>
    <tr><td class="mono">502</td><td class="mono">upstream_unreachable</td><td>The service exists but is not responding</td></tr>
    <tr><td class="mono">508</td><td class="mono">routing_loop</td><td>Misconfiguration &mdash; the service points at the router itself</td></tr>
    <tr><td class="mono">500</td><td class="mono">router_failure</td><td>Unexpected error</td></tr>
  </tbody>
</table>

<h3>Example</h3>
<pre><code>{
  "error": "unknown_service",
  "path": "/meet/",
  "available": [${active.map((r) => `"${r.name}"`).join(", ")}]
}</code></pre>

${commandsSection}

<h2>FAQ</h2>

<h3>Do I need to change links I already use?</h3>
<p>No. Direct service addresses keep working. This is an additional entry point, not a replacement.</p>

<h3>Path or subdomain &mdash; which should I use?</h3>
<p>Either. Path is easier to share; subdomain suits apps that expect their own hostname.</p>

<h3>Is content cached?</h3>
<p>No. The router adds no caching &mdash; you see exactly what the service returns.</p>

<h3>Are there rate limits?</h3>
<p>The router imposes none. If the service behind it has limits, you get its response.</p>

<h3>How do I check whether the system is up?</h3>
<p>Open <a href="/_health">/_health</a>. If it returns <code>"ok": true</code>, it is running.</p>`;

  const footer = `<span class="pill">live</span> &middot; ${active.length} services &middot; <a href="/">home</a> &middot; <a href="/_health">health</a> &middot; <a href="/_routes">routes</a>`;

  return new Response(
    shell({ title: `Documentation — ${env.INDEX_TITLE || routerHost}`, subtitle: "", body, footer }),
    { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

/* ────────────────────────────  404  ───────────────────────────── */

export function notFound(
  request: Request,
  env: Env,
  routes: ServiceRoute[],
  routerHost: string,
  pathname: string,
): Response {
  const active = activeRoutes(routes);
  const accept = request.headers.get("Accept") || "";

  if (!accept.includes("text/html")) {
    return json(
      {
        error: "unknown_service",
        path: pathname,
        available: active.map((r) => r.name),
      },
      404,
    );
  }

  const list = active
    .map((r) => `<li><a href="/${escapeHtml(r.name)}/">${escapeHtml(r.name)}</a></li>`)
    .join("");

  const body = `
<header>
  <h1>Unknown service</h1>
  <p class="sub"><span class="mono">${escapeHtml(pathname)}</span> does not match any route.</p>
  <nav class="nav">
    <a class="btn ghost" href="/">&larr; Back to services</a>
    <a class="btn ghost" href="/docs">Documentation</a>
  </nav>
</header>

<h2>Available services</h2>
<ul>${list}</ul>`;

  const footer = `<a href="/">home</a> &middot; <a href="/docs">docs</a> &middot; <a href="/_health">health</a>`;

  return new Response(
    shell({ title: `404 — ${routerHost}`, subtitle: "", body, footer }),
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
