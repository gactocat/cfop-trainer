# Default stars

Every case starts with all of its preset algorithms listed, and one of them
starred: the first preset of its list in `src/data/` (`preset-algorithms.ts`,
`oll-preset-algorithms.ts`, `f2l-preset-algorithms.ts`). The starred algorithm
is the one practiced on the case page and in random practice, and the one
whose times the list's card shows.

## How the default is chosen

The default star is the case's most widely used algorithm, for beginners as
well as experienced solvers:

- PLL and OLL: SpeedCubeDB's Standard Alg for the case, unless the
  community's most voted algorithm there has clearly more votes (about 1.5
  times or more) and is no harder to turn.
- F2L (front-right slot): SpeedCubeDB's most voted algorithm.
- U perms (Ua, Ub), Z and H: the algorithm with M turns, as most solvers
  use, whatever the votes (the developer's decision, 2026-12-06).
- When the votes are close, the one easier for a beginner: mostly R and U
  turns, with fewer rotations and regrips. When they are as easy, the
  default from before stays, or else the Standard Alg.

Only the moves are taken from those sites. The choice for each case was
recorded on 2026-12-06 (Ua moved to its M2 algorithm the same day); `scripts/verify-algorithm-presets.mts` checks that
each PLL default is its case, and the F2L and OLL scripts check every preset.

## Changing a default

Move the algorithm to the front of its case's list. If it is not a preset
yet, add it there. For PLL, write a leading `y` turn as the AUF (`(U)`), as
the rest of the list does. For F2L, keep `primary` in `f2l-definitions.ts`
the same as the first preset.

Users who already have the case listed keep their star when they chose it.
`starDefaultPresets` (`lib/algorithm-presets.ts`) moves the star to the new
default only in a case whose records are all as they were made: starring
by hand, editing, and recording or deleting a time all stamp `updatedAt`, so
any case someone starred or practiced keeps its star and its times. A star on
an algorithm added by hand also stays.
