/**
 * Runs in <head> before React. A browser's page translation (Chrome's,
 * Edge's) swaps the page's text nodes for its own `<font>` elements, so a
 * text node React later removes, or inserts before, is no longer where React
 * left it, and the DOM call throws (NotFoundError), which stops the whole
 * page (facebook/react#11538). Visitors whose language the app does not
 * offer read it that way, so both calls are made to forgive a node that has
 * moved: a removed node is taken from wherever it is now, and a node put
 * before one that has gone is added at the end instead. Text that must not be
 * translated (moves, scrambles, the timer) is marked translate="no" as well.
 */
export const TRANSLATION_GUARD_SCRIPT = `(function () {
  if (typeof Node !== 'function' || !Node.prototype) return;
  var remove = Node.prototype.removeChild;
  var insert = Node.prototype.insertBefore;
  Node.prototype.removeChild = function (child) {
    if (child && child.parentNode !== this) {
      if (child.parentNode && this.contains(child)) return remove.call(child.parentNode, child);
      return child;
    }
    return remove.apply(this, arguments);
  };
  Node.prototype.insertBefore = function (node, before) {
    if (before && before.parentNode !== this) {
      if (before.parentNode && this.contains(before)) {
        var at = before;
        while (at.parentNode !== this) at = at.parentNode;
        return insert.call(this, node, at);
      }
      return this.appendChild(node);
    }
    return insert.apply(this, arguments);
  };
})();`;
