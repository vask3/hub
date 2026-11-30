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

export function indexPage(
  request: Request,
  env: Env,
  routes: ServiceRoute[],
  routerHost: string,
): Response {
  const active = routes.filter((r) => r.enabled !== false && !BLOCKED.has(r.name.toLowerCase()));
  const accept = request.headers.get("Accept") || "";

  if (!accept.includes("text/html")) {
    return json({
      router: routerHost,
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
        <td><a href="/${escapeHtml(r.name)}/">${escapeHtml(r.name)}</a></td>
        <td class="muted">${escapeHtml(r.description ?? "")}</td>
        <td class="muted mono">${escapeHtml(r.target)}</td>
      </tr>`,
    )
    .join("");

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(env.INDEX_TITLE || routerHost)}</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body {
    margin: 0; padding: 3rem 1.25rem;
    font: 15px/1.6 ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif;
    background: #0b0d10; color: #e6e8eb;
  }
  main { max-width: 820px; margin: 0 auto; }
  h1 { font-size: 1.35rem; margin: 0 0 .25rem; letter-spacing: -.01em; }
  p.sub { margin: 0 0 2rem; color: #8b939e; font-size: .9rem; }
  table { width: 100%; border-collapse: collapse; }
  th, td { text-align: left; padding: .7rem .5rem; border-bottom: 1px solid #1c2027; }
  th { font-size: .72rem; text-transform: uppercase; letter-spacing: .08em; color: #6b7480; font-weight: 600; }
  a { color: #f6821f; text-decoration: none; font-weight: 600; }
  a:hover { text-decoration: underline; }
  .muted { color: #8b939e; font-size: .85rem; }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .8rem; }
  footer { margin-top: 2rem; color: #5c646f; font-size: .78rem; }
</style>
</head>
<body>
<main>
  <h1>${escapeHtml(env.INDEX_TITLE || routerHost)}</h1>
  <p class="sub">Router for <span class="mono">${escapeHtml(routerHost)}</span> &mdash; reachable by path or by subdomain.</p>
  <table>
    <thead><tr><th>Service</th><th>Description</th><th>Upstream</th></tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <footer>${active.length} active services &middot; <a href="/_routes">/_routes</a> &middot; <a href="/_health">/_health</a></footer>
</main>
</body>
</html>`;

  return new Response(html, {
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

export function notFound(
  request: Request,
  env: Env,
  routes: ServiceRoute[],
  routerHost: string,
  pathname: string,
): Response {
  const active = routes.filter((r) => r.enabled !== false && !BLOCKED.has(r.name.toLowerCase()));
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

  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8">
<title>404 &mdash; ${escapeHtml(routerHost)}</title>
<style>body{margin:0;padding:3rem 1.25rem;font:15px/1.6 ui-sans-serif,system-ui,sans-serif;background:#0b0d10;color:#e6e8eb}
main{max-width:640px;margin:0 auto}h1{font-size:1.2rem}a{color:#f6821f;text-decoration:none;font-weight:600}
code{background:#16191f;padding:.15rem .4rem;border-radius:4px;font-size:.85em}ul{padding-left:1.1rem}</style>
</head><body><main>
<h1>Unknown service</h1>
<p><code>${escapeHtml(pathname)}</code> does not match any route.</p>
<p>Available services:</p><ul>${list}</ul>
</main></body></html>`,
    { status: 404, headers: { "content-type": "text/html; charset=utf-8" } },
  );
}
