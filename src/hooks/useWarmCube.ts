import { useEffect } from 'react';
import { warmCube3D } from '@/lib/cube-colors';

/** On a screen that shows a 3D cube, starts loading its 3D code as the screen mounts (warmCube3D). */
export function useWarmCube(on = true) {
  useEffect(() => {
    if (on) warmCube3D();
  }, [on]);
}
