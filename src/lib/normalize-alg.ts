// Canonical spelling used to compare move sequences: trimmed, single spaces,
// and `2'` written as `2` (a double turn is its own inverse).
export function normalizeAlg(algorithm: string): string {
  return straightPrimes(algorithm)
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((t) => t.replace(/2'$/, '2'))
    .join(' ');
}

/**
 * An algorithm as typed, with a plain apostrophe for every prime: iPhone and
 * iPad keyboards turn a typed ' into ’ (Smart Punctuation), and one copied
 * from a page may have ′. Neither cubing.js nor the app's own reader takes them.
 */
export function straightPrimes(algorithm: string): string {
  return algorithm.replace(/[\u2018\u2019\u2032\u00B4\u0060\u02BC\uFF07]/g, "'");
}
