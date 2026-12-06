# Smart cube icon variants (comparison only, not for main)

`BluetoothIcon` in `src/components/ui.tsx` draws one variant, chosen at build
time with `NEXT_PUBLIC_SMART_CUBE_ICON` (`now`, `A`, `B`, `C`, `D`).

- A: a smaller cube with a small rune at its lower right
- B: the cube and the rune side by side, as tall as the text (34:24)
- C: the cube's outline with the rune inside
- D: the rune made wider and shorter, close to a square

Images (Japanese, DPR 3): `dark-home.png` (settings at 669 and 382 wide),
`dark-records.png` (a record's date and the records list beside the
stopwatch, 382 wide), `light.png`, `settings-row-close.png` (the settings row
of each, dark and light).
