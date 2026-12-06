// Auto-generated from speedcubedb.com/a/3x3/F2L (Front-Right orientation).
// The first entry of each list is the case's default star, its most widely
// used algorithm (see docs/default-stars.md); the rest are alternative
// solutions, all listed on every case page. Entries scraped
// for the front-left slot lead with the y (y2, y') that turns the slot there,
// so each one solves the case as shown; repeats were dropped.

import type { F2LId } from '@/types/f2l';

export const F2L_PRESET_ALGORITHMS: Record<F2LId, readonly string[]> = {
  'F2L-1': ["U R U' R'", "R' F R F'", "y' r' U' R U M'", "y U F' L F L2 U L", "y F' r U r'", "y F' L F L'"],
  'F2L-2': ["F R' F' R", "y' U' R' U R", "U' F' U F", "y U' L' U L", "y L F' L' F"],
  'F2L-3': ["F' U' F", "y' R' U' R", "y L' U' L", "S U R U' R' S'", "y U2 R' F R U R' F' R"],
  'F2L-4': ["R U R'", "y' f R f'", "y F U F'", "y2 L U L'"],
  'F2L-5': ["U' R U R' U2 R U' R'", "F2 L' U' L U F2", "U' R U R' U' R U2 R'", "U' R U R' U R' F R F'", "y U R' F r U' r' F' R", "y U2 F R U R' U2 F'"],
  'F2L-6': ["U' r U' R' U R U r'", "y' U R' U' R U2 R' U R", "d R' U' R U2 R' U R", "U F' U' F U2 F' U F", "y U L' U' L U2 L' U L", "y F2 R U R' U' F2"],
  'F2L-7': ["U' R U2 R' U' R U2 R'", "M' U' M U2 r U' r'", "U' R U2 R' U2 R U' R'", "U' R U2 R' U R' F R F'", "y F U R U2 R' U F'", "y d' L U2 L' U2 L U' L'"],
  'F2L-8': ["d R' U2 R U R' U2 R", "r' U2 R2 U R2 U r", "y' U R' U2 R U2 R' U R", "y U L' U2 L U2 L' U L", "y U L' U2 L U L' U2 L", "y U r' F2 r U2 r' F r"],
  'F2L-9': ["U' R U' R' U F' U' F", "F R U R' U' F' R U' R'", "U' R U' R' d R' U' R", "d R' U' R U' R' U' R", "y U L' U' L U' L' U' L", "y F2 U R U' R' F2"],
  'F2L-10': ["U' R U R' U R U R'", "U2 R U' R' U' R U R'", "d R' U R d' R U R'", "y' U R' U R U' f R f'", "y U L' U L U' F U F'", "y F U' R U R' U2 F'"],
  'F2L-11': ["U' R U2 R' U F' U' F", "y' R U2 R2 U' R2 U' R'", "U' R U2 R' d R' U' R", "F' U L' U2 L U2 F", "y L' U L U' L' U L U2 L' U L", "y L U2 L2 U' L2 U' L'"],
  'F2L-12': ["R U' R' U R U' R' U2 R U' R'", "R' U2 R2 U R2 U R", "U R U' R' U' R U R' U' R U R'", "R' D' R U2 R' D R2 U R'", "y U L' U2 L U' F U F'", "y U L' U2 L d' L U L'"],
  'F2L-13': ["y' U R' U R U' R' U' R", "M' U' R U R' U2 R U' r'", "d R' U R U' R' U' R", "R U' R' U R' F R F' R U' R'", "y U L' U L U' L' U' L", "R U' R' U2 R U' R' U F' U F"],
  'F2L-14': ["U' R U' R' U R U R'", "R U2 R' U2 R U R' U2 R U' R'", "U' R2 D R' U R D' R2", "U2 R2 U R' U R U2 R2", "y d' L U' L' U L U L'", "y2 U' L U' L' U L U L'"],
  'F2L-15': ["R U R' U2 R U' R' U R U' R'", "R' D' R U' R' D R U R U' R'", "M U r U' r' U' M'", "F' U F U2 R U R'", "y L' U L U2 F U F'", "y F U2 R U R' U F'"],
  'F2L-16': ["R U' R' U2 F' U' F", "R U' R' U2 y' R' U' R", "U M' U R U' r' U' R U R'", "U F U R U' R' F' R U R'", "y F U' R U' R' U2 F'", "y L' U' L U2 L' U L U' L' U L"],
  'F2L-17': ["R U2 R' U' R U R'", "y2 L U2 L' U' L U L'", "R U R' U' R U2 R' U2 R U R'", "y L F' L' F L' U L U' L' U L"],
  'F2L-18': ["y' R' U2 R U R' U' R", "y L' U2 L U L' U' L", "F' U2 F U F' U' F", "R' F R F' R U' R' U R U' R'"],
  'F2L-19': ["U R U2 R' U R U' R'", "U R U2 R2 F R F'", "d f R2 f' U f R' f'", "R U' R' U R U' R' U R U R'", "y U L' U L2 F' L' F L' U L", "y d R U2 R' U R U' R'"],
  'F2L-20': ["y' U' R' U2 R U' R' U R", "U' R U' R2 F R F' R U' R'", "y U' L' U2 L U' L' U L", "U' F' U2 F U' F' U F", "y L' U L U' L' U L U' L' U' L"],
  'F2L-21': ["U2 R U R' U R U' R'", "R U' R' U2 R U R'", "R B U2 B' R'", "y' f R' f' U2 f R f'", "y l' U l U2 l' U' l", "y F R U2 R' F'"],
  'F2L-22': ["r U' r' U2 r U r'", "F' L' U2 L F", "y' U2 R' U' R U' R' U R", "y U2 L' U' L U' L' U L", "y L' U L U2 L' U' L"],
  'F2L-23': ["U R U' R' U' R U' R' U R U' R'", "R U R' U2 R U R' U' R U R'", "U2 R2 U2 R' U' R U' R2", "R U' R2 D' R U2 R' D R", "y F' U' L' U L F L' U L", "y U L' U' L2 F' L' F L' U L"],
  'F2L-24': ["F U R U' R' F' R U' R'", "y' R' U' R U2 R' U' R U R' U' R", "U' R U R2 F R F' R U' R'", "y U' L' U L U L' U L U' L' U L", "y U' F' r U r' U' L' U' L"],
  'F2L-25': ["U' R' F R F' R U R'", "R' F' R U R U' R' F", "U' F' R U R' U' R' F R", "U' F' U F U R U' R'", "y U' L' U L F' r U r'", "y U' L' U L d R U' R'"],
  'F2L-26': ["U R U' R' F R' F' R", "R S' R' U R S R'", "U R U R' U' y L' U' L", "U R U' R' U' F' U F", "y r U r' U' r' F r F'", "y U L F' L' F L' U' L"],
  'F2L-27': ["R U' R' U R U' R'", "F' U' F U2 R U' R'", "y' f R' f' U f R' f'", "y' f R' f' r' U' R U M'", "y L' U' L U F' r U r'", "y L' U' L U F' L F L'"],
  'F2L-28': ["R U R' U' F R' F' R", "y L' U L U' L' U L", "F' U F U' F' U F", "y' R' U R U' R' U R", "y L' U L2 F' L' F"],
  'F2L-29': ["R' F R F' U R U' R'", "y L' U' L U L' U' L", "y' R' U' R U R' U' R", "R' F R F' R' F R F'", "y U L' U2 L U2 L' U' L"],
  'F2L-30': ["R U R' U' R U R'", "U' R U2 R' U2 R U R'", "U' F R' F' R2 U R'", "U2 F' U F R U R'", "y L F' L' F U' L' U L"],
  'F2L-31': ["U' R' F R F' R U' R'", "R U' R' U y' R' U R", "F' U F R U2 R'", "R U' R' U y L' U L", "y U L F' L' F L' U L", "y L' U L U' y L U' L'"],
  'F2L-32': ["U R U' R' U R U' R' U R U' R'", "R U R' U' R U R' U' R U R'", "R2 U R2 U R2 U2 R2", "U' F R' F' R U' R U R'", "y U' L' U L U' L' U L U' L' U L", "y U L' U L U' L' U2 L U L' U' L"],
  'F2L-33': ["U' R U' R' U2 R U' R'", "y R' D R U' R' D' R", "R U R' U' R U' R' U R U' R'", "U' R U' R' U' R U2 R'", "y U L' U2 L U' L' U' L"],
  'F2L-34': ["U R U R' U2 R U R'", "U' R U2 R' U R U R'", "U R' D' R U' R' D R", "y U L' U L U2 L' U L", "y U L' U L U L' U2 L"],
  'F2L-35': ["U' R U R' U F' U' F", "U' R U R' d R' U' R", "U2 R U R' F R' F' R", "U' R U R' U y' R' U' R", "y U2 F U F' U' L' U L", "y U' F R' F R F' U F'"],
  'F2L-36': ["U F' U' F U' R U R'", "U2 R' F R F' U2 R U R'", "R2 u R U R' U' u' R' U R'", "y U L' U' L U' y' R U R'", "y U L' U' L d' L U L'", "y U2 L' U' L F' L F L'"],
  'F2L-37': ["R2 U2 F R2 F' U2 R' U R'", "R' F R F' R U' R' U R U' R' U2 R U' R'", "R U R' U2 R U2 R' U y' R' U' R", "R U2 R' U R U2 R' U F' U' F", "y L2 U2 F' L2 F U2 L U' L", "y L' U2 L U' L' U2 L U' F U F'"],
  'F2L-38': ["R U' R' U' R U R' U2 R U' R'", "R U R' U' R U2 R' U' R U R'", "R2 U2 R' U' R U' R' U2 R'", "R U' R' U' R U R' U' R U2 R'", "y L' U L U' L' U2 L U' L' U L", "y F R U2 R' U' R U R' U2 F'"],
  'F2L-39': ["R U' R' U R U2 R' U R U' R'", "R U2 R U R' U R U2 R2", "R U R' U2 R U' R' U R U R'", "R U2 R' U R U' R' U R U R'", "y L' U' L U L' U2 L U L' U' L", "y F' L F L2 U2 L U L' U' L"],
  'F2L-40': ["r U' r' U2 r U r' R U R'", "F' L' U2 L F R U R'", "R U' R' F R U R' U' F' R U' R'", "R U' R' U' R U' R' U y' R' U' R", "y L' U L F R U2 R' F'", "y L' U L l' U l U2 l' U' l"],
  'F2L-41': ["R U' R' r U' r' U2 r U r'", "R U' R' F' L' U2 L F", "R U R' U' y M U' R' F R U M'", "R U R' U' R U' R' U2 y' R' U' R", "y l' U l U2 l' U' l L' U' L", "y L' U L U L' U L U' y' R U R'"],
};
