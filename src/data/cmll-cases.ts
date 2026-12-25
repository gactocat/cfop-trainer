// The 42 CMLL cases (Roux's last four corners, the edges and the centres
// left out): seven sets by how the corners are turned, and in each its cases
// by name. The names are Kian Mansour's, as most Roux solvers use them and as
// Ruwix gives his list
// (https://ruwix.com/the-rubiks-cube/different-rubiks-cube-solving-methods/roux-method/),
// the same in every language. One of its algorithms for each case, without
// its first turn of the top, is here only to tie the name to a state
// (lib/solve/cmll-case.ts); none is shown.

/** The sets, by their names in the list (S and As written out). */
export const CMLL_SETS = ['O', 'H', 'Pi', 'U', 'T', 'Sune', 'Antisune', 'L'] as const;
export type CmllSet = (typeof CMLL_SETS)[number];

export const CMLL_CASES: Record<CmllSet, Readonly<Record<string, string>>> = {
  O: {
    'Adjacent Swap': "R U R' F' R U R' U' R' F R2 U' R'",
    'Diagonal Swap': "F R U' R' U' R U R' F' R U R' U' R' F R F'",
  },
  H: {
    Columns: "R U2 R' U' R U R' U' R U' R'",
    Rows: "F R U R' U' R U R' U' R U R' U' F'",
    Column: "R U2 R2 F R F' U2 R' F R F'",
    Row: "r U' r2 D' r U' r' D r2 U r'",
  },
  Pi: {
    'Right Bar': "F R U R' U' R U R' U' F'",
    'Back Slash': "F R' F' R U2 R U' R' U R U2 R'",
    'X Checkerboard': "R' F R U F U' R U R' U' F'",
    'Forward Slash': "R U2 R' U' R U R' U2 R' F R F'",
    Columns: "r U' r2 D' r U r' D r2 U r'",
    'Left Bar': "R' U' R' F R F' R U' R' U2 R",
  },
  U: {
    'Forward Slash': "R2 D R' U2 R D' R' U2 R'",
    'Back Slash': "R2 D' R U2 R' D R U2 R",
    'Front Row': "R2 F U' F U F2 R2 U' R' F R",
    Rows: "F R2 D R' U R D' R2 U' F'",
    'X Checkerboard': "r U' r' U r' D' r U' r' D r",
    'Back Row': "F R U R' U' F'",
  },
  T: {
    'Left Bar': "R U R' U' R' F R F'",
    'Right Bar': "L' U' L U L F' L' F",
    Rows: "F R' F R2 U' R' U' R U R' F2",
    'Front Row': "r' U r U2 R2 F R F' R",
    'Back Row': "r' D' r U r' D r U' r U r'",
    Columns: "r2 D' r U r' D r2 U' r' U' r",
  },
  Sune: {
    'Left Bar': "R U R' U R U2 R'",
    'X Checkerboard': "L' U2 L U2 L F' L' F",
    'Forward Slash': "F R' F' R U2 R U2 R'",
    Columns: "R U R' U' R' F R F' R U R' U R U2 R'",
    'Right Bar': "R U R' U R' F R F' R U2 R'",
    'Back Slash': "R U' L' U R' U' L",
  },
  Antisune: {
    'Right Bar': "R' U' R U' R' U2 R",
    Columns: "R2 D R' U R D' R' U R' U' R U' R'",
    'Back Slash': "F' L F L' U2 L' U2 L",
    'X Checkerboard': "R U2 R' U2 R' F R F'",
    'Forward Slash': "L' U R U' L U R'",
    'Left Bar': "R' U' R U' R' U R' F R F' U R",
  },
  L: {
    Mirror: "F R U' R' U' R U R' F'",
    Inverse: "F R' F' R U R U' R'",
    Pure: "R U2 R' U' R U R' U' R U R' U' R U' R'",
    'Front Commutator': "R U2 R D R' U2 R D' R2",
    Diagonal: "R' U' R U R' F' R U R' U' R' F R2",
    'Back Commutator': "R' U2 R' D' R U2 R' D R2",
  },
};
