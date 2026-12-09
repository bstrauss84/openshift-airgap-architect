/**
 * On-demand loading of the shared catalog status cards (v2.4.0 U5c-2).
 *
 * Every workflow imports the cards through this file, never CatalogStatusCard.jsx directly. Because no module
 * imports the card statically, the bundler gives it its own small chunk: Install's eager bundle carries only this
 * wrapper, and opening Install never downloads the Mirroring or Upgrade workflow code. Until the chunk arrives the
 * fallback says the status is loading, in words.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React, { Suspense, lazy } from "react";

const load = () => import("./CatalogStatusCard.jsx");
const List = lazy(load);
const Announcer = lazy(() => load().then((m) => ({ default: m.CatalogStatusAnnouncer })));

export function LazyCatalogStatusList(props) {
  return (
    <Suspense fallback={<p className="subtle catalog-status-loading">Loading catalog status…</p>}>
      <List {...props} />
    </Suspense>
  );
}

export function LazyCatalogStatusAnnouncer(props) {
  return (
    <Suspense fallback={null}>
      <Announcer {...props} />
    </Suspense>
  );
}
