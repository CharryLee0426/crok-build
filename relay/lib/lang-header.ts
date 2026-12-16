/**
 * The request header the proxy (proxy.ts) sets on a docs page's request: the language its address names, which the
 * root layout then renders in instead of the visitor's own choice. The proxy drops it from any other request.
 */
export const DOCS_LANG_HEADER = "x-crok-docs-lang";
