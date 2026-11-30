/**
 * Service table.
 *
 * Every service is reachable in TWO ways:
 *   1) by path:       https://hub.vasko.blog/webinar/room/42 -> https://webinar.vasko.blog/room/42
 *   2) by subdomain:  https://webinar.hub.vasko.blog/room/42 -> https://webinar.vasko.blog/room/42
 *
 * To add a service, add an entry to DEFAULT_ROUTES.
 * To disable one temporarily, set enabled: false.
 */
export interface ServiceRoute {
  /** Name: path prefix (/webinar/...) and subdomain label (webinar.hub.vasko.blog) */
  name: string;

  /** Upstream origin WITHOUT a trailing slash, e.g. "https://webinar.vasko.blog" */
  target: string;

  /** Short description shown on the index page */
  description?: string;

  /**
   * true (default) - strip /<name> from the path before proxying.
   * false - forward the path exactly as received.
   */
  stripPrefix?: boolean;

  /** false - the service is disabled and returns 404 */
  enabled?: boolean;
}

/**
 * Services that must NEVER be routed through this Worker.
 *
 * These hostnames are served by their own DNS records / tunnel, so the router
 * answers 404 for both /<name>/... and <name>.<ROUTER_HOST>/... instead of
 * proxying them. Remove a name from this list only if you really want the
 * router to take it over.
 */
export const BLOCKED_SERVICES: readonly string[] = [
  "meet",
  "tv",
  "lab",
  "mc",
  "node",
  "panel",
  "club",
  "ham",
  "hi",
  "hosting",
];

export const DEFAULT_ROUTES: ServiceRoute[] = [
  {
    name: "webinar",
    target: "https://webinar.vasko.blog",
    description: "Webinars",
  },
  {
    name: "stream",
    target: "https://stream.vasko.blog",
    description: "Video streaming",
  },
  {
    name: "blog",
    target: "https://vasko.blog",
    description: "The blog",
  },
  {
    name: "drop",
    target: "https://drop.vasko.blog",
    description: "File drop",
  },
  {
    name: "solve",
    target: "https://solve.vasko.blog",
    description: "Solve",
  },
  {
    name: "api",
    target: "https://vaskoai.grackiglas.workers.dev",
    description: "Main API (vaskoai Worker)",
  },
];
