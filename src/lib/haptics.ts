import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { isNativeApp } from '@/lib/native';

/** The timer's moments a finger feels: held long enough, started, stopped. */
export type TimerHaptic = 'ready' | 'start' | 'stop';

/** A light tap in the iOS app; nothing on the web. */
export function timerHaptic(moment: TimerHaptic): void {
  if (!isNativeApp()) return;
  void Haptics.impact({ style: moment === 'stop' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}

let selectionStarted = false;

/**
 * A choice made by hand (a switch, a segment, a star, a case ticked, a
 * colour, a slider's next stop): iOS's selection tick, as its pickers give;
 * nothing on the web. Call it from the person's own tap or drag only, once
 * per change, never when a value arrives from elsewhere (the account).
 */
export function selectionHaptic(): void {
  if (!isNativeApp()) return;
  // The plugin's generator exists only after selectionStart; kept from then on.
  if (!selectionStarted) {
    selectionStarted = true;
    void Haptics.selectionStart().catch(() => {});
  }
  void Haptics.selectionChanged().catch(() => {});
}

/** After the timer's stop tap, so the two are felt apart. */
const SUCCESS_AFTER_MS = 250;

/** A personal best on a result: iOS's success notification, once, just after the stop's tap; nothing on the web. */
export function successHaptic(): void {
  if (!isNativeApp()) return;
  setTimeout(() => { void Haptics.notification({ type: NotificationType.Success }).catch(() => {}); }, SUCCESS_AFTER_MS);
}
