/**
 * Reads the shared catalog status cards (components/CatalogStatusCard.jsx) the way a person sees them: the catalog
 * name, the badge text, its tone and the detail line. Shared by the Install, Mirroring and Upgrade scan tests
 * (v2.4.0 U5c-2).
 *
 * Developed with AI assistance from Claude (Anthropic).
 */

/** `{ [label]: { status, tone, state, detail } }` for every card inside `scope`. */
export const readCatalogCards = (scope = document) =>
  Object.fromEntries(
    [...scope.querySelectorAll(".catalog-status-card")].map((c) => [
      c.querySelector("strong").textContent,
      {
        status: c.querySelector(".catalog-status-badge").textContent,
        tone: c.querySelector(".catalog-status-badge").dataset.state,
        state: c.dataset.status,
        detail: c.querySelector(".catalog-status-detail")?.textContent || "",
      },
    ])
  );

/** The three Install catalogs, in label order. A helper that found no cards would let a loop pass vacuously. */
export const INSTALL_CATALOG_LABELS = Object.freeze(["Certified", "Community", "Red Hat"]);
