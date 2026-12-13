// Versions as the App Store numbers them (1.0, 1.1, 1.0.1). Pure.

const VERSION = /^\d{1,4}(?:\.\d{1,4}){0,2}$/;

export const isVersion = (value: unknown): value is string => typeof value === 'string' && VERSION.test(value);

/** Negative when `a` is older than `b`, zero when the same (1.0 is 1.0.0), positive when newer. */
export function compareVersions(a: string, b: string): number {
  const x = a.split('.').map(Number);
  const y = b.split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

export const versionAtLeast = (version: string, least: string) => isVersion(version) && compareVersions(version, least) >= 0;
