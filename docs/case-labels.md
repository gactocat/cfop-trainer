# Labels on cases

Each list (F2L, OLL, PLL) has labels for its cases. A label is live: a list
showing one, and Random dealing from it, follow it as cases are given it and
lose it. "Label" is the word people read. In the stored keys, the analytics
event `case_set_saved` and a few names in the code, the older words (saved
selection, set) stay, because what is stored and reported must not change.

## The labels

| Label | Where | Can be changed |
| --- | --- | --- |
| Learning, Learned | every list | its cases only; a case can have both |
| 2-Look OLL (OLL 21 to 27), 2-Look PLL (Ua, Ub, H, Z, T, Y) | OLL, PLL | nothing; chosen in the list, never marked on a card nor offered for a case |
| One's own | every list | name, colour, icon, cases; can be deleted |

- Learning and Learned are labels like any other: giving or taking one never
  changes the other, and the app draws no conclusion from having both.
- A new label's colour and icon are drawn at random as its dialog opens
  (`randomLook`): none that another own label of the list has, while there are
  any left.
- 2-look PLL is as J Perm (jperm.net/algs/2lookpll) and zeroplay.io teach it: T
  and Y for the corners, then the four edge cases. 2-look OLL there has three
  more algorithms for the edges first, which are steps and not cases of the
  list. Both names stay English in every language.
- There are six colours and twelve icons, and the lists stop there. A colour
  must be none of a sticker's, the star's or a result tag's, 3:1 or more on a
  card, and told from the others in both themes: that leaves room for about
  six. An icon must be told from the others by its shape alone at 16 px.
- In the dialog the colours are one row of six and the icons two, as wide, at
  every width.

## Where they show

- On a card, beside the case's name: the icons of the labels it has, three at
  most, then "+2" (`CaseLabelMarks`).
- On a case's page, in the Case panel's head: the same icons, or **Labels**,
  opening the labels to tick (`CaseLabelButton`).
- In the row right above a list (`ListTools`): what the list shows, as a menu
  (`ShowLabelMenu`), its button saying the icon, the name and how many cases on
  every width. A long name is cut with …; the count never is. While the list
  has less than every case the button is filled grey with a line twice as thick
  (`on` in `buttonClass`; no colour, as colours mean something, and it
  reads without them), and a screen reader hears "2 of 57 cases". The menu has
  every case and the labels, and, for those who have some, the selected cases,
  which are not a label and so stand apart; own labels are made there.
  A row only chooses what is shown.
- Beside that menu, where what is shown can have its cases changed (Learning,
  Learned, own labels, the selected cases): a checkbox button that starts
  choosing them.
- In a random practice, at the left end of the row its gear is in, where there
  is one: the label it deals from, or Selected cases (`PractisedLabel`), after
  the round's count when each case comes once. Never in the header, where it
  took the logo's room on a phone.

The row also has the gear of the list's display settings (AUF, the bottom
colour, an F2L case's slot), which open under it. The header has Random alone:
it says where one is and where one can go, and what changes the list is right
above the list (the rule is in [AGENTS.md](../AGENTS.md), Conventions).
The row is as tall before the device's labels are read as after, and its
prerendered HTML says All and the full count, in the plain look.

A list, or Random, opened on a label without a case (from another page, back, a
reload) shows every case, and All is what is chosen from then on, so a case
given to the label later narrows nothing by itself (`useOpenedWithCases`). It is
decided once, when the labels are read: for an account, from the copy on the
device, or from the server where there is none or it comes later than that (a
label with a case there is then kept). An empty label chosen in the
list, or one emptied there, stays and says so, with Choose cases, until the
list is opened again.

What is typed as a name is starred in session recordings (`data-private`,
`privately()`), and never sent as an event ([analytics](analytics.md)).

## Choosing a label's cases in the list

- The checkbox button beside the list's menu (not with every case or a 2-Look
  one shown, which are fixed), Choose cases in a list with none, and a new label
  open it: the list shows every case with a box, ticked for those that have the
  label (`useLabelPicking`). Each press is saved at once.
- A bar takes the menu's place, where one was looking (`LabelPickingBar`): the
  label's mark and name where the menu's button had them, how many have it,
  Select all, Deselect all and Done, and a line that says what to do. An own
  label's pencil, right by its name, opens the dialog for its name, look and
  deletion: it does not change its cases, so it is not after their count. The
  bar sticks under the header, so all of it stays in sight as the list scrolls,
  also when choosing starts down the list. The gear is away meanwhile, and so is
  Random in the header (its place kept, so the logo stays): Done is the one
  green button.
- Select all and Deselect all change many cases with one press, so each can be
  undone until Done (or until the page is left): Undo gives back the cases that
  press changed and leaves later presses.
- After Done the list shows the label chosen for, and Random deals from it.
- The selected cases are chosen in the same way and have no label: what was
  selected in the list before there were labels is still there. They have a
  row in the menu only while there are some, but not all of the list's: a
  new visitor has none, and with no label chosen the list and Random then have
  every case, also where none are stored (an old Deselect all). Nothing is
  written for that. While they are being chosen it goes on, also at 0; left
  with none, the list has every case and the row is gone. Selected later on another device, or in iOS
  1.0, which has the old Select button, they have it again.
- The selected cases' mark is a dashed frame, which no label has, and not the
  checkbox of the button beside it.
- The cards on screen keep their place as the others come and go; one the bar
  would cover stands right under it.

## How they are kept

- In the keys the saved selections always had
  (`pll-app:{pll,oll,f2l}-selection-presets:v1`), as the same records with
  `color` and `icon` added. The database accepts no other key.
- Learning and Learned are records with the ids `learning` and `learned`,
  written with their first case. Their stored name is English and is only for
  older versions; the app shows its own words.
- A record without a look (from before, or an older version) gets one worked out
  from its id, the same on every device. It is not stored until the label is
  edited. It is one of the first five colours and eight icons (`defaultLook`),
  never a later one: a longer list would give every such label another look. So
  a new colour or icon goes last, and those there keep their order.
- A colour or icon a version does not know is shown as the worked-out one and
  stays as it is stored, until that label's name or look is saved there.
- What a list shows (`cfop:case-view:v1`) is on the device only: a label's id,
  `all`, or nothing for the selected cases, which stay in
  `pll-app:*-random-selection:v1` (no key, all of them or none: every case).

## Two devices

`account-merge.ts` merges a label case by case: given on either side, the case
has it; taken off on either, it does not, whatever else the other side did with
the label. So Learning on one device and Learned on the other gives both. Both
devices starting Learning gives one, with both's cases. A colour or icon changed
on one side stays; changed on both, the server's. Named differently on both,
both labels stay. The full table is in [accounts](accounts.md).

## An older version (iOS 1.0, a tab from before a deploy)

It reads the labels as saved sets, Learning and Learned among them under their
English names, and loads one as a copy. Reading, loading and practising write
nothing. Checked with the old code itself, on the website's version from before
labels and iOS 1.0's:

- Saving, updating or deleting any set there keeps every other label's cases,
  but drops the colour and icon of all that list's labels. They get the look
  worked out from the id; on a device that had changes of its own to merge, the
  chosen look comes back.
- A label loses its cases only where the person says so: deleted, updated, or
  another set saved under its name (it says "A set with this name is
  replaced"). Learning deleted there is there again, empty. Renamed there,
  nothing changes here.
- A tab that was not told of a change (one the browser had frozen) and then
  saves a set writes the labels as it last knew them, as with everything else
  such a tab saves.
- Merging in the website's older version, two devices' different cases in one
  label leave a copy beside it, "Learning (2)", as an own label. iOS 1.0 does
  not merge: it stops and asks to load the server's version.

## Going back to the version before labels

Nothing stored has to be undone. Labels made in the meantime are saved sets
there, with the rules above.

## Checks

`scripts/verify-case-label-rules.mts` (the store and looks),
`verify-account-merge.mts` (two devices) and `verify-case-labels.mts` (in a
browser), all in CI.
