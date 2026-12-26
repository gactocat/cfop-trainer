# Sets of cases

A list (F2L, OLL, PLL) has sets of its cases. A set is live: the list showing
one, and Random practising it, follow it as cases are put in and taken out.
This is a prototype on a branch; the switches in its panel
(`lib/case-sets-prototype.ts`, `CaseSetsPrototype`) go once the choices are made.

## The sets

| Set | Where | Can be changed |
| --- | --- | --- |
| Learning, Learned | every list | its cases only; a case is in one of the two at most |
| 2-Look OLL (OLL 21 to 27), 2-Look PLL (Ua, Ub, H, Z, T, Y) | OLL, PLL | nothing; chosen in the list, never marked on a card nor offered for a case |
| One's own | every list | name, colour, icon, cases; can be deleted |

2-look PLL is as J Perm (jperm.net/algs/2lookpll) and zeroplay.io teach it: T
and Y for the corners, then the four edge cases. 2-look OLL there has three
more algorithms for the edges first, which are steps and not cases of the list.

## How they are kept

- In the keys the saved selections always had
  (`pll-app:{pll,oll,f2l}-selection-presets:v1`), as the same records with
  `color` and `icon` added. The database accepts no other key.
- Learning and Learned are records with the ids `learning` and `learned`,
  written with their first case. Their stored name is English and is only for
  older versions; the app shows its own words.
- A record without a look (from before, or an older version) gets one worked out
  from its id, the same on every device.
- What a list shows (`cfop:case-view:v1`) is on the device only: a set's id,
  `all`, or nothing for the cases picked by hand, which stay in
  `pll-app:*-random-selection:v1`.

## Two devices

`account-merge.ts` merges a set case by case: put in on either side it is in,
taken out on either it is out. Both devices starting Learning gives one, with
both's cases. A case put in Learning on one and in Learned on the other is
Learned. A colour or icon changed on one side stays; changed on both, the
server's. Named differently on both, both sets stay.

## An older version (iOS 1.0, a tab from before a deploy)

It reads the sets as saved selections, Learning and Learned among them under
their English names. It loads one as a copy. What can be lost:

- Saving, updating or deleting any set there drops the colour and icon of all
  that list's sets. They get the look worked out from the id; on a device that
  had changes of its own to merge, the chosen look comes back.
- Learning or Learned can be deleted or renamed there. Deleted, its cases are
  gone (the set itself is there again, empty). Renamed, nothing changes here.
- It may leave a case in both; it is then read as Learned.
- Merging there, two devices' different cases in one set leave a copy beside it,
  "Learning (2)", as an own set.
