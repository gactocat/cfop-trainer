// The iOS app's update check (app-update-store.ts): the versions cfop.app
// asks for (public/app-config.json, docs/app-store/updates.md) against the
// app's own. Older than the minimum, the app is closed off until it is
// updated; older than the latest, a notice says so once for that version.
// Anything unreadable asks for nothing. Pure.

import { compareVersions, isVersion } from '@/lib/app-version';

export interface AppConfig {
  minimumVersion: string;
  latestVersion: string;
}

/** The iOS app's part of app-config.json; null when it is missing or not as written. */
export function parseAppConfig(value: unknown): AppConfig | null {
  if (!value || typeof value !== 'object') return null;
  const ios = (value as { ios?: unknown }).ios;
  if (!ios || typeof ios !== 'object') return null;
  const { minimumVersion, latestVersion } = ios as Record<string, unknown>;
  if (!isVersion(minimumVersion) || !isVersion(latestVersion)) return null;
  return { minimumVersion, latestVersion };
}

export type UpdateNotice = { kind: 'required' } | { kind: 'available'; version: string } | null;

/**
 * What to show for the app at `current`: the update required, a newer
 * version out (unless its notice was closed already: `dismissed`), or
 * nothing.
 */
export function updateNotice(current: string, config: AppConfig | null, dismissed: string | null): UpdateNotice {
  if (!config || !isVersion(current)) return null;
  if (compareVersions(current, config.minimumVersion) < 0) return { kind: 'required' };
  if (compareVersions(current, config.latestVersion) < 0 && dismissed !== config.latestVersion) {
    return { kind: 'available', version: config.latestVersion };
  }
  return null;
}
