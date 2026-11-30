import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { isNativeApp } from '@/lib/native';
import { getSnapshot } from '@/lib/practice-settings-store';

/** The timer's moments a finger feels: held long enough, started, stopped. */
export type TimerHaptic = 'ready' | 'start' | 'stop';

/** A light tap in the iOS app, unless turned off in the settings; nothing on the web. */
export function timerHaptic(moment: TimerHaptic): void {
  if (!isNativeApp() || getSnapshot().haptics === false) return;
  void Haptics.impact({ style: moment === 'stop' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}
