# Smart cube connection UX study (2026-12-19)

The study and its mockups. The mockups are a `next dev`-only page,
`/dev/connect-ux?v=now|a|a-guide|b|b-resume|c|c-connected` (`&os=windows|android|mac`).

## What visitors did (2026-12-16 to 12-18, GAN only, no replays recorded)

| Visit | Environment | Outcome |
| --- | --- | --- |
| A | Windows Chrome, fr, 1920 wide, GANic4 | `mac_needed`, typed a MAC, then `failed` on the field's Connect, connected on a second chooser 18 s later. The next visit connected straight away (saved MAC). |
| B | Windows Chrome, en-GB, 3440 wide | `mac_needed`, 37 s idle, typed something, pressed Connect a cube again, `mac_needed` again, left. |
| C | Android Chrome, en-US, 406 wide, /oll/random | `mac_needed` from the toolbar chip, pressed the chip once more, left. |
| D | Android Chrome (likely C again) | Five connect presses with no event (chooser cancelled or no cube found), signed up, `mac_needed` twice from /solve/cross, opened the guide's tabs, closed the dialog. |

Readings from the code:

- From a solve or practice screen, `mac_needed` does not open the dialog. The chip's label turns to "Enter the MAC address" and nothing else moves (C).
- In the dialog the asked-for state shows two green buttons: Connect a cube (opens the chooser again and ends at `mac_needed` again, B and D) and Connect beside the field.
- `connect(typedMac)` ignores a MAC it cannot parse, so a mistyped MAC plus Connect a cube looks like nothing happened (B most likely).
- `parseMac` needs separators. `AB12CD34EF56` (Windows' Device Manager form) is refused.
- The guide offers only the flag and the iOS app. Android and Windows visitors with no iPhone have no way that works without the flag.
- The chooser's errors are swallowed (`catch { update({ status: 'idle' }) }`), so D's five attempts left no trace.
- Continuing with the chosen cube after `mac_needed` reconnects GATT at once; on Windows that failed once (A) and a fresh chooser worked.

## Technical findings

- Chrome 159 (stable, checked locally with Playwright): without flags `BluetoothDevice.prototype.watchAdvertisements`, `navigator.bluetooth.requestLEScan` and `getDevices` are all undefined; with `--enable-experimental-web-platform-features` all three exist.
- chromestatus: `watchAdvertisements()` is "No longer pursuing" (2023 note: folded into `requestLEScan` with `listenOnlyGrantedDevices`, also behind the flag). `getDevices()` is a developer trial behind a flag (169). Nothing ships the MAC to a page by default, on any platform. Edge follows Chromium.
- `optionalManufacturerData` only allows reading manufacturer data from advertisements, which still needs `watchAdvertisements`.
- No automatic way exists without the flag. GAN i4 has no Device Information service; the app's guesses from it cannot help there.
- Finding it by hand (afedotov's GAN MAC FAQ, MIT library author): `chrome://bluetooth-internals/#devices`, Start scan, the cube's row's Address. Works on Windows, Linux, Android (and ChromeOS); on macOS the address there is randomised and wrong. Mac: Option-click the Bluetooth menu or `system_profiler SPBluetoothDataType` after connecting. Android: nRF Connect lists it. The iOS app reads it from the scan.
- The cube's name gives the last 2 bytes (`GANi4_B5F0` ends `B5:F0`), so 4 bytes are left to type and a typo in the tail can be caught.

## Proposals

- A (recommended): the MAC as its own step. The dialog opens by itself on `mac_needed`; one Connect only; the name's last bytes are filled in; any separator or none is accepted; the field says whether the tail matches; "How to find it" is a folded band whose first tab fits the device (bluetooth-internals on Windows / Android, the flag on Mac, the iOS app). `a.png`.
- B: flag first. Steps to turn the flag on and relaunch, a resume card after the relaunch, typing behind a quiet button. `b.png`.
- C: a three-step wizard: brand, MAC (GAN only), then turn a face to prove the link. `c.png`.

`now.png` is today's dialog for comparison.

## Decision

2026-12-19: C, with A's MAC step as its second step, the steps skipped on a
device that knows a cube, a "Not sure" row, and a 3D cube on the check.
`docs/smart-cube.md` describes what was built.
