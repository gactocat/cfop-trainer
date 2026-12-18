// Analytics in the checks: every event the app would send, kept in order on
// globalThis.__analyticsEvents instead of going anywhere.
type Sent = { event: string; properties: Record<string, unknown> };
const g = globalThis as { __analyticsEvents?: Sent[] };
g.__analyticsEvents ??= [];

export function track(event: string, properties: Record<string, unknown>) {
  g.__analyticsEvents!.push({ event, properties });
}
export const redact = (text: string) => text;
export const scrub = <T,>(value: T) => value;
export const knownCubeWords: readonly string[] = [];
export const audienceGate = () => 'open';
