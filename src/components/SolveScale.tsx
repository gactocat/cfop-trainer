'use client';

import { createContext, useContext } from 'react';

// A solve's and a practice's screens (ModeSolve, SolveResult,
// PracticeScreens) grow on a large window (the `large` variant: a tall wide
// window or a tablet held upright): the parts they share (SolveFrame,
// ScrambleHead, DigitsArea) read this to take the sizes there (globals.css,
// --solve-*). Other uses of the parts keep their own.
const SolveScaleContext = createContext(false);
export const SolveScale = SolveScaleContext.Provider;
export const useSolveScale = () => useContext(SolveScaleContext);
