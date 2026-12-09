/**
 * Lazily loaded field help for PlatformSpecificsStep (v2.4.0 U5d-0, bundle headroom).
 *
 * About 134 KB of the step's help prose used to sit in the eager bundle that every workflow downloads at start-up.
 * It now lives in two separate chunks (platformSpecificsCloudHints.js, platformSpecificsOnPremHints.js), both
 * bundled with the app and served by the app's own frontend, so nothing changes for offline or air-gapped use.
 *
 *  - preloadPlatformSpecificsHints() starts the load (the Install workflow calls it when it opens, so the text is
 *    normally resident before the user reaches Platform Specifics). Safe to call any number of times.
 *  - usePlatformSpecificsHints() returns the hint table; until the chunks are resident it returns an empty table, so
 *    fields render without their info icon for that moment, and the component re-renders once the text arrives.
 *    Once loaded, the table is returned synchronously on every later mount.
 *  - A failed load is not cached: the next mount (or preload) tries again.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import { useEffect, useState } from "react";

const EMPTY = Object.freeze({});
let loaded = null;
let pending = null;
const listeners = new Set();

export function preloadPlatformSpecificsHints() {
  if (loaded) return Promise.resolve(loaded);
  if (!pending) {
    pending = Promise.all([import("./platformSpecificsCloudHints.js"), import("./platformSpecificsOnPremHints.js")])
      .then(([cloud, onPrem]) => {
        loaded = Object.freeze({ ...cloud.default, ...onPrem.default });
        listeners.forEach((notify) => notify(loaded));
        return loaded;
      })
      .catch((err) => {
        pending = null;
        throw err;
      });
  }
  return pending;
}

export function usePlatformSpecificsHints() {
  const [hints, setHints] = useState(() => loaded || EMPTY);
  useEffect(() => {
    if (loaded) {
      if (hints !== loaded) setHints(loaded);
      return undefined;
    }
    listeners.add(setHints);
    preloadPlatformSpecificsHints().catch(() => { /* retried on the next mount or preload */ });
    return () => listeners.delete(setHints);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- subscribe once per mount
  }, []);
  return hints;
}
