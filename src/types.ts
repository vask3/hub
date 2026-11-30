/**
 * Environment types for the router Worker.
 * Everything here comes from `vars` / bindings in wrangler.jsonc.
 */
export interface Env {
  /** Primary hostname of the router, e.g. "hub.vasko.blog" */
  ROUTER_HOST: string;

  /** Title shown on the index page */
  INDEX_TITLE?: string;

  /** When set, enables CORS (e.g. "*" or "https://vasko.blog") */
  CORS_ORIGIN?: string;

  /** Optional: KV namespace holding the route table (no redeploy needed) */
  ROUTES?: KVNamespace;
}
