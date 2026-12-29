'use client';

import { useEffect } from 'react';
import { watchKeyboard } from '@/lib/keyboard';

/** Notes the first key pressed, for the key hints (lib/keyboard.ts). Renders nothing. */
export function KeyboardWatch() {
  useEffect(() => watchKeyboard(), []);
  return null;
}
