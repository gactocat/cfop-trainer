import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { isNativeApp } from '@/lib/native';

/** The timer's moments a finger feels: held long enough, started, stopped. */
export type TimerHaptic = 'ready' | 'start' | 'stop';

/** A light tap in the iOS app; nothing on the web. */
export function timerHaptic(moment: TimerHaptic): void {
  if (!isNativeApp()) return;
  void Haptics.impact({ style: moment === 'stop' ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
}
