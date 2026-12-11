'use client';

import { useEffect } from 'react';
import { startPressFeedback } from '@/lib/press-feedback';

/** Draws a press on whatever acts, on every page (lib/press-feedback.ts). Renders nothing. */
export function PressFeedback() {
  useEffect(() => startPressFeedback(), []);
  return null;
}
