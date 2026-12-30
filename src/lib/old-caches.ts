/**
 * Runs in <head> before any other script, on the website only. Deletes the
 * caches of the service workers from before 2026-12-13 (pll-manager-v1 to
 * v11). A device that has not been back since still has such a worker, and it
 * answers the first page's prefetches with the payloads of an earlier build,
 * whose modules then run in a tab of this one: /f2l threw on 2026-12-29
 * (docs/deploys.md, An earlier worker outlives its fix). With nothing in its
 * cache it asks the network.
 *
 * Offline nothing is deleted: such a worker has no other copy. The caches of
 * the worker of now (public/sw.js) are never touched. Nothing waits for it, and
 * where it fails the page is as it was without it.
 *
 * It can go once a device last here before 2026-12-13 no longer matters.
 */
export const OLD_CACHES_SCRIPT = `(function () {
  try {
    if (!window.caches || !navigator.onLine) return;
    caches.keys().then(function (names) {
      return Promise.all(names.map(function (name) {
        return /^pll-manager-v([1-9]|1[01])$/.test(name) && caches.delete(name);
      }));
    }).catch(function () {});
  } catch (e) {}
})();`;
