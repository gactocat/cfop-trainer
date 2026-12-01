'use client';

import { createContext, useContext } from 'react';

// A solve's screens (ModeSolve, SolveResult) scale to a tall wide window
// (the `tall-wide` variant): the parts they share with practice
// (SolveFrame, ScrambleHead, TimerHead) read this to take the solve's sizes
// there (globals.css, --solve-*), so a practice keeps its own.
const SolveScaleContext = createContext(false);
export const SolveScale = SolveScaleContext.Provider;
export const useSolveScale = () => useContext(SolveScaleContext);
