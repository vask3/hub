import type { Env } from "./types";
import { DEFAULT_ROUTES, type ServiceRoute } from "./config";
import { corsPreflight, docsPage, indexPage, json, matchRoute, notFound, proxy } from "./router";

const KV_KEY = "routes";
const KV_TTL_MS = 60_000;

let kvCache: { at: number; routes: ServiceRoute[] } | null = null;

/**
 * Routes come from DEFAULT_ROUTES unless a KV binding named `ROUTES` exists
 * with a "routes" key (JSON array). That lets you change services without a
 * redeploy.
 */
async function loadRoutes(env: Env): Promise<ServiceRoute[]> {
  if (!env.ROUTES) return DEFAULT_ROUTES;

  if (kvCache && Date.now() - kvCache.at < KV_TTL_MS) return kvCache.routes;

  try {
    const stored = await env.ROUTES.get(KV_KEY, "json");
    const routes =
      Array.isArray(stored) && stored.length > 0 ? (stored as ServiceRoute[]) : DEFAULT_ROUTES;
    kvCache = { at: Date.now(), routes };
    return routes;
  } catch {
    return DEFAULT_ROUTES;
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const routes = await loadRoutes(env);

    try {
      const url = new URL(request.url);
      const routerHost = (env.ROUTER_HOST || url.hostname).toLowerCase();
      const isRouterHost = url.hostname.toLowerCase() === routerHost;

      // ── Internal endpoints (router host only) ────────────────────────
      if (isRouterHost) {
        if (url.pathname === "/_health") {
          return json({
            ok: true,
            router: routerHost,
            services: routes.filter((r) => r.enabled !== false).length,
            time: new Date().toISOString(),
          });
        }

        if (url.pathname === "/_routes") {
          return json(routes);
        }

        if (request.method === "OPTIONS" && env.CORS_ORIGIN) {
          return corsPreflight(env);
        }
      }

      // ── Documentation ────────────────────────────────────────────────
      if (isRouterHost && (url.pathname === "/docs" || url.pathname === "/docs/")) {
        return docsPage(env, routes, routerHost);
      }

      // ── Index ────────────────────────────────────────────────────────
      if (isRouterHost && (url.pathname === "/" || url.pathname === "")) {
        return indexPage(request, env, routes, routerHost);
      }

      // ── Routing ──────────────────────────────────────────────────────
      const match = matchRoute(url, routes, routerHost);
      if (!match) {
        return notFound(request, env, routes, routerHost, url.pathname);
      }

      return await proxy(request, env, match, url);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return json({ error: "router_failure", message }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
