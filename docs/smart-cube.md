# Smart cube

The app can connect smart cubes of several brands (see Supported cubes): over
Web Bluetooth in Chrome and Edge on desktop and Android, and through the
Bluetooth plugin in the iOS app. iOS browsers, Safari and Firefox have no Web
Bluetooth; the settings panel says so instead of offering a connection.
On iPhone and iPad it also names the iOS app, its name a link to the App Store
page (`APP_STORE_URL` in `lib/site-metadata.ts`, `UnsupportedText`), in the
smart cube dialog and in the practice settings' smart cube row.
In the browser, when Bluetooth is off (`getAvailability()` false as the
dialog opens, or the chooser fails with "Bluetooth adapter not available"),
the dialog shows where to turn it on for the system (Windows, macOS,
Android; one line for the rest, `bluetoothOs` in `support.ts`) and Try
again, which checks once more and goes on to the chooser
(`retryBluetooth`). The iOS app keeps its own message.
Chrome says so only when it finds no adapter (`IsPresent()` in
Chromium's `GetAvailability` and `requestDevice`); an adapter that is
merely switched off is present, and Chrome's own chooser asks to turn it
on. So on Windows, Linux and ChromeOS the dialog says Bluetooth was not
found, how to tell there is none (Windows: a drawing of Settings →
Bluetooth & devices, whose Bluetooth switch is missing on a PC without
it, `BluetoothFigures.tsx`) and the other ways: a USB Bluetooth adapter,
or Chrome on an Android phone (`offMeansNoAdapter`). A Mac's adapter is
absent while switched off, so a Mac keeps the steps to turn it on, and
gets the other ways after Try again finds it still off twice in a row.

## Supported cubes

Three cubes are known to work on a real cube: the GAN i4, tried by the
developer; the QiYi AI Smart Cube, seen working on 2026-12-15 in a user's
real use, read from PostHog (`smart_cube_connected` and `solve_completed`
with the cube's solves, no error or disconnect), in Chrome on the web; and
the Rubik's Connected (GoCube protocol), seen the same way on 2026-12-15 in
Edge on a Mac on the web (CFOP and Cross solves with their stages, and
practice, timed by the cube, no error). GoCube and GoCube Edge share its
protocol but have not been seen working. The others are written from public
descriptions of their protocols and checked against captures of real cubes
(below), so they are listed as supported but not yet tested, in the smart
cube dialog's (i) as here.

| Brand | Protocol | Cubes (names they advertise) | Tested |
| --- | --- | --- | --- |
| GAN | Gen4 | GAN i4, GAN12 ui Maglev, GAN14 ui FreePlay, GAN16 (`GAN…`) | GAN i4 only |
| GAN | Gen3 | GAN356 i Carry 2 (`GAN…`) | no |
| GAN | Gen2 | GAN356 i3, i Carry, i Carry S, GAN12 ui, GAN12 ui FreePlay, GAN Mini ui FreePlay (`GAN…`), Monster Go 3Ai (`MG…`) | no |
| MoYu | GAN Gen2 with MoYu's key | MoYu AI 2023 (`AiCube…`) | no |
| MoYu | MoYu32 | WeiLong V10 AI, MoYu AI (`WCU_MY32_…`, `WCU_MY33_…`) | no |
| QiYi | QiYi | QiYi AI Smart Cube (`QY-QYSC…`), XMD Tornado V4 AI (`XMD-Tornado…`) | QiYi AI Smart Cube only |
| Giiker | Giiker | Giiker i3 / i3s / i3SE, Xiaomi Mi Smart Cube, Hi- cubes (`Gi…`, `Mi Smart…`, `Hi-…`) | no |
| GoCube | GoCube | GoCube, GoCube Edge, Rubik's Connected (`GoCube…`, `Rubik…`) | Rubik's Connected only |

Not supported: GAN's first generation (the 356i of 2018) and MoYu's older
WeiLong AI (`MHC…`), for which no description under a permissive licence was
found at first (csTimer's implementations are GPL, and nothing was taken from
them; for Gen1, MIT projects now have one, see GAN devices: where its keys
come from is to be made sure of before any use), and 2x2 cubes (GAN 251 UI, MoYu Weipo V5 AI), which this 3x3 app has no use
for.

### GAN devices

What GAN's Bluetooth devices show, from public sources under permissive
licences (below; csTimer and other GPL code were not read). All of them can
turn up in the browser's chooser, whose filter is the start of the name.

| Device | Name | Main service | In it | App |
| --- | --- | --- | --- | --- |
| Gen1: GAN356 i (2018) | `GAN…` | `FFF0` | `FFF2` stickers, `FFF5` turns and gyro, `FFF6` times, `FFF7` battery, all polled [2][3] | no |
| Gen2: 356 i3, i Carry, i Carry S, 12 ui, 12 ui FreePlay, Mini ui FreePlay, Monster Go 3Ai | `GAN…`, `MG…` | `6e400001-…-e50e24dc4179` | `28be4a4a…` commands, `28be4cb6…` reports [1] | yes |
| Gen3: 356 i Carry 2 | `GAN…` | `8653000a-…` | `8653000c…`, `8653000b…` [1] | yes |
| Gen4: 12 ui Maglev, 14 ui FreePlay, i4, 16 ui | `GAN…` | `00000010-0000-fff7-fff6-fff5fff4fff0` | `FFF5` commands, `FFF6` reports [1][2] | yes |
| GAN 251 ui (2x2) | `GAN251ui_…`, `GANic251_…` | Gen4's | Gen4's with a key of its own; commands on `FFF7` where there is no `FFF5` [2][4] | no: taken for Gen4, its data then does not read, so it ends as a wrong MAC, not as unsupported |
| Smart Timer | `GAN-…-LG` (macOS may show an old `gan`) [3] | `FFF0` | `FFF2` times, `FFF5` state (notify), `FFF3` [1][3]; model `GAN CubeTimerLG` [3] | no |
| Halo Smart Timer | `GAN-ST…` [3] | `FFF0` | the Smart Timer's and `FFF7` (notify, write) [3] | no |
| Robot V1, V2 | `GAN…` [3] | `FFF0` | `FFF2` moves left, `FFF3` moves (write), V2 also `FFF4` to `FFF8`; model `GAN RobotCube`, `GAN RobotCubeV2` [3] | no |

Not confirmed: which generation the 356 i2, i Play, i Play 2, i Carry E, i
Carry 4 and 12 ui SP are (no source says); the whole list of
characteristics, and their properties, of a Gen1 cube and a V1 robot; the
Halo timer's model string; the names a robot and a Gen1 cube advertise beyond
`GAN`; whether any GAN cube uses a service not listed here.

Sources, read 2026-12-26: [1] Andy Fedotov's
[gan-web-bluetooth](https://github.com/afedotov/gan-web-bluetooth) (MIT); [2]
Pau Oliva's
[smartcube-web-bluetooth](https://github.com/poliva/smartcube-web-bluetooth)
(MIT); [3] vo0ov's [gan-sdk-ts](https://github.com/vo0ov/gan-sdk-ts) (MIT,
its `docs/`; the Smart Timer, robot V2 and 16 ui from captures); [4] Thomas
Lekieffre's [gan2x2ui](https://github.com/thomaslekieffre/gan2x2ui) (MIT).
Only names and UUIDs were taken.

### Not supported: when, and what is told

A device ends as `unsupported` (the dialog says so) when:

- its name is none the app knows, or it gave none (it is not connected). The
  chooser and the app's scan list known names only, so this is rare;
- it connected, but has none of the services of the protocols its name goes
  with (`pickProtocol`): each answered as missing. A service that fails
  otherwise, or a characteristic missing from a known one, is `failed` in the
  browser;
- in the iOS app, also when a known service lacks one of its characteristics.

In the browser `smart_cube_connect_failed` then carries `unsupported_kind`,
one value of a fixed list (`unsupported-kind.ts`, values in
`docs/analytics.md`), never the name, MAC, manufacturer data, model text or
UUIDs. Web Bluetooth shows only the services named in `optionalServices`, so
Generic Access and Battery are named too: a device showing those alone has a
service of its own the app does not know (`unknown_service`). Which systems
show Generic Access to the page is not confirmed. Only `FFF0`
is looked into (its characteristics, and the model in Device Information),
as Gen1, the timers, the robots and QiYi's cubes share it. This runs after
the failure is shown, on the link still up, for 2 seconds at most
(`identifyTiming`); hiding the page or connecting again ends it with what is
known so far, and its own failure is a value too. The iOS app does not send it.

### Differences between the cubes

Where they differ, the store and the drivers take it in:

- Clock. GAN, MoYu and QiYi cubes time their turns themselves, so a solve's
  time and TPS leave out Bluetooth's delay. Giiker and GoCube cubes have no
  clock: their turns carry the time they arrived (`cubeTimestamp` null, the
  store uses the host time as the cube time), so times and TPS include the
  delivery jitter, tens of milliseconds a turn. Records are kept the same
  way either way.
- MAC. GAN cubes need theirs (Chrome reads it from the advertisements with the
  flag below, the iOS app from the scan, or it is typed in). MoYu and QiYi
  cubes need it too, but their names end with its last two bytes and the
  rest is fixed per model, so the app tries the likely ones (CF:30:16:00 /
  01 / 02 for MoYu, CC:A3:00:00 or CC:A6:00:00 for QiYi), one after another,
  until the cube answers, and keeps the one that worked; a typed MAC is
  tried alone. Giiker and GoCube need none.
- MAC from Device Information (browser only). Where no MAC is typed, saved
  or advertised, the app reads the cube's Device Information service
  (0x180A, `device-info.ts`): System ID (0x2A23), Model, Serial Number
  (0x2A25, on Web Bluetooth's blocklist, so always refused), Firmware,
  Hardware, Software, Manufacturer and PnP ID. Guesses: the System ID's 3
  bytes either side of its 2-byte middle (a MAC's EUI-64, FF:FE or 00:00
  inserted), its first or last 6, any 6-byte value, and 12 hex digits in a
  string, each in both byte orders; only those that end as the name does
  (the last 3 or 4 hex digits of `GANi4_B5F0`, `GAN12ui--B3C`) are kept, 8
  at most. A GAN driver given guesses (`probe`) greets the cube with each
  key in turn and keeps the one whose packets read (a real state report
  after another valid packet, or 5 valid packets in a row; a wrong key
  passes the packet check about 4% of the time); MoYu and QiYi try the
  guesses before those their name gives. When none reads, the MAC is asked
  for as before, with no "wrong MAC". Whether GAN cubes put their MAC there
  is not known yet: the cube monitor shows what was read and whether the
  MAC in use is among the guesses. A GAN MAC cannot be worked out from the
  name alone (the public captures have unrelated first bytes, and the 2^32
  left would take about 23 hours to try).
- Battery. Every protocol reports it on request (Giiker on a second
  characteristic, QiYi with its state).
- State reports. GAN Gen4 reports its state about once a second; the others
  on request (GoCube, MoYu, GAN Gen2 / Gen3) or with every turn (Giiker,
  QiYi). A cube that sends nothing between turns is asked for its battery
  after a second of quiet, so three seconds of silence still means a lost
  link (`streams` in the driver's capabilities).
- Reset. Mark as solved resets the cube's own state where the protocol can
  (GAN, QiYi's Sync State, GoCube). MoYu32 and Giiker cubes cannot be reset:
  the app then follows their turns from solved and ignores their own state
  reports until the next connection.
- Gyro. Only kept for developer notes and shown in developer mode's cube
  monitor (below); nothing else uses it.
- Model sent to analytics: GAN Gen4's hardware name as before; for the others
  the model with any part of the MAC at the end of the name removed.

## Using it

Settings, Smart cube: connect, see battery and model, choose how the cube is
held, and enter the MAC address if Chrome cannot read it. The practice pages
(random practice and an algorithm's practice under its case) also offer
"Connect smart cube" on the case screen and in the practice's settings, and
show the connected cube with its battery; they open the dialog for the MAC
address and, in the iOS app, for the list of cubes.
The battery is drawn as a battery icon that fills by fifths (red at 20% or
less) with its level beside it (`BatteryLevel`), wherever it is shown. A GAN
cube's data is encrypted with its MAC; Chrome reads it from the cube's
advertisements only with
`chrome://flags/#enable-experimental-web-platform-features`. A MAC that works
(the cube then reports a readable model name) is saved per device name in
localStorage under `cfop:smart-cube:v1`, together with the holding. It is
never part of the account document. A saved MAC is looked up by the cube's
name without regard to case or spaces, and is kept when an attempt reads
noise (it made that cube answer before, so the link is the likelier fault);
"Forget saved MAC addresses" clears it.

Connecting in the browser goes in steps in the smart cube dialog
(`SmartCubePanel`, marked ① Cube ② MAC ③ Check by `ConnectSteps`):

1. Cube, only on a device that has not connected a cube (no brand kept,
   no MAC saved, no check passed: `cubeKnownHere` in
   `smart-cube-settings-store.ts`): the brands with the models people know
   them by, GAN marked as needing its MAC once, and "Not sure" last. A brand
   opens the browser's chooser with only its names (`requestCube(prefixes)`);
   "Not sure" lists every cube the app knows, as a device that knows a cube
   always does (the connect buttons then open the chooser at once). A
   solve's or practice's connect button opens the dialog for this step.
2. MAC, only for a cube whose MAC the browser cannot read (GAN, MoYu AI
   2023: `mac: 'advertised'`) when none is saved. Wherever the attempt was
   started, the dialog opens by itself on it (`askForMac`). The cube's name
   ends with the last digits of its MAC: with four (`GANi4_B5F0`) the field
   holds `:B5:F0` and only the first four bytes are typed
   (`lib/smart-cube/mac-entry.ts`); a whole MAC typed or pasted is taken as
   it is, with colons, dashes or none (Windows shows twelve digits alone).
   The line under the field, its height kept, says where the tail came
   from, that the MAC ends as the name does, that it does not, or that what
   was typed is not a MAC. One Connect; Back under it returns to the step
   before (`leaveMacStep`: the brand, or the settings on a device that has
   connected a cube), where a brand opens the chooser again.
   A typed MAC's link that fails is tried once more after a second, as
   Windows' first link after the chooser can fail. A GATT connect that
   does not settle in 12 seconds (`gattTiming` in `gan-web-bluetooth.ts`) is
   cancelled and counts as a failure (stage `timeout`): on macOS one stayed
   pending with no end after a pasted MAC (2026-12-19), the dialog
   connecting with nothing said. Under it, "Finding the
   MAC address" is a folded band (`GuideBand`, as the drills' guides, its
   title alone, as "MAC" alone reads as the Mac) with a tab per way, the same
   on every system (`lib/smart-cube/mac-guide.ts`): the browser's Bluetooth
   page (`chrome://bluetooth-internals/#devices`, Start Scan, the cube's row's
   Manufacturer Data pasted into the field as it is; Android adds nRF
   Connect), then the flag, then the iOS app. A site cannot open `chrome://`
   pages, so their addresses are copied; Edge gets `edge://`. Each step has a
   small drawing of the screen (`components/MacGuideFigures.tsx`).
   The page writes Manufacturer Data as `0x0001 0x000000f0b5d7f517c8`, a
   company identifier then the data, several joined by ` | `
   (`device_utils.ts` in Chromium). A GAN cube advertises under 0x0001,
   0x0101 ... 0xFF01, and bytes 3 to 8 of its data are its MAC backwards,
   as the app reads its advertisement (`macFromManufacturerData`, ported
   from smartcube-web-bluetooth): f0 b5 d7 f5 17 c8 is C8:17:F5:D7:B5:F0, a
   GANi4_B5F0 that connected so (2026-12-19). `readMacEntry`
   (`lib/smart-cube/mac-entry.ts`) takes that text, with or without 0x,
   spaces, colons or line breaks, and only when its MAC ends as the name
   does. The page shows it with no flag and on every system, unlike its
   Address column: on a Mac, Chrome's Address is the first bytes of a
   SHA-256 of CoreBluetooth's peripheral UUID
   (`bluetooth_low_energy_device_mac.mm`), never the MAC; Windows (WinRT),
   Android and BlueZ (Linux, ChromeOS) show the real one. Control Center's
   Bluetooth on a Mac lists only paired devices, so a cube connected from
   the page's Inspect is not there.
3. Check, once per device (`verified`): connected, the cube's name, model
   and battery, "Turn any face", the 3D cube as the cube is (held as set,
   as the cube monitor shows it; a loader until the cube reports its state,
   the turns still listed), the turns as notation and, from the first turn,
   that they come through. Start closes the dialog.

The brand of the cube last connected in the browser (`webBrand`) and the
check passed (`verified`) are kept in `cfop:smart-cube:v1` with the MACs.
The iOS app keeps its own way (Find cubes, the list, `lastCube`) and reads
the MAC from the scan, so it never shows steps 1 and 2; it shows the check
after its first connection. While a cube that uses a MAC is connected, in
the browser and in the app, the dialog shows that MAC with a copy button, so
the app can hand it to the web. The MAC is never sent to analytics; the
steps are (`smart_cube_connect_step`, `docs/analytics.md`).

Practice has two modes, no setup and with setup. A connected cube changes how
each runs: no setup becomes no scramble (below), and with setup, for F2L, OLL
and PLL:

1. The setup must start from the practice's goal state: F2L solved (F2L),
   F2L solved and the last layer oriented (OLL), solved apart from a last-layer
   turn (PLL). Until then the case screen asks for it.
2. Each turn advances through the setup; turned tokens dim. The rest of a
   half-done step shows on the 3D cube, which turns it part of the way; turns
   that take wrong ones back take the next token's place, in red, so no line
   comes and goes. What the cube needs first (step 1) and why it is not
   connected go in one line under the setup whose height is always kept.
3. When the cube reaches the setup's state the case is ready. The first
   turn after that starts the timer. When recognition is timed (see below),
   it counts under the cube from ready and ready to first turn is kept as
   recognition time.
4. The timer stops when the goal state is reached: F2L solved, last layer
   oriented, or solved apart from the final AUF. The time is the cube clock
   between the first and the last turn, so Bluetooth delivery delay does not
   count.

With setup and a cube connected (`smart-setup` in `lib/practice-mode.ts`),
the practice runs on the three screens every practice has
(`PracticeScreens`, built from the solve's parts): the case screen with the
guide over a 3D cube and the recognition under it once the case is ready,
the timer screen from the first turn with the cube as it was (the same
size, in the same place), and the result,
recorded as the goal stops it, with the same case again, Next and the
automatic next case as below (`useSmartSetupPractice`). Space still starts
the timer by hand; a press or Space stops it only while the cube's link is
down or gone (`pressStops`), never while the cube is timing it. Without a connected cube, with setup shows the
setup to apply by hand over the case it makes, and no setup is the hold
timer, the case appearing as it starts.

The 3D cube beside a setup (and on a CFOP solve's scramble and timer
screens) is the cube as it is: the smart cube's tracked state, held as the
guide has it at that point, so a wrong turn shows as made. On it, the next
move turns part of the way over and over (a rest, the move to about 45° for
a quarter turn or 135° for a half turn, eased in and out, a rest, back): far
enough to show the layer and the way, without looking like a cube already
turned. A turn made on the cube is played to its end on the 3D cube, from
the angle its hint had reached when it was that move (a quarter after a
half-turn hint past 90° is there at once), then the next hint starts; a turn
that comes while one plays cuts it short, so fast turning never falls
behind. The turn is found from the states before and after (`turnBetween`);
a resync or turns that came together jump to the new state. The move shown:
the next step as the
setup writes it ("R2", "l'", "M", a group's next move), with any rotation
before it shortened to the one it adds up to ("y2 y2 z" shows as "z"), and
for the last step the rotations after it; the second half of a half turn,
slice or wide turn begun; or, after wrong turns, taking back the last one.
Once the setup is done the cube shows the case and the solving turns, as
before. `guide-cube.ts` hands the state to cubing.js (its piece order differs;
twists count the same way), picks the move and works out the angles
(cubing.js eases a move with smootherstep, so `moveTimeAt` turns an angle
into a time in the move); `VirtualCube` sets the state as the player's
starting state and drives its timeline.

Both cube-driven practices keep this session's solves in one log
(`lib/practice-log.ts`) and show them per case, most recently solved first:
recognition and solving, each as a mean and a best (`lib/session-stats.ts`).
The recognition column is there only when some
solve of the session has a recognition time; a solve without one (started
by hand) shows "-" in it.

Recognition is timed apart from the solve only on a smart cube, and only
when "Measure recognition time" is on (`measureRecognition` in the synced
practice settings, off by default and written only when on, so older
versions drop it and see it off; `timesRecognition` in
`lib/practice-mode.ts`). It is ready to first turn, as above. The switch is
in the practice's settings while a cube is connected, as "Next case by
itself" is; without one it is not shown and the choice is kept for when a
cube connects, and practice without a cube times the case as a whole, as
before. A cube lost mid-attempt keeps that attempt on the cube, recognition
included; the next case is timed without it. Off, nothing shows or keeps a
recognition time, a cube's record of the solve included.
The practice of one algorithm (/pll/T/practice) never times it and has no
switch: its case is known and shown from the start (without a cube too,
where random practice shows it only once the timer starts), so there is
nothing to recognise. Its result has one button, Retry, since Next would
be the same case again.

"Next case by itself" (`autoNext` and `autoNextSeconds` in the synced
practice settings: off and 2 s by default, 1 to 3 s by half seconds; the
seconds are kept while it is off) makes a smart cube's result go on as Next
does once the wait is over, in random and case practice alike (in case
practice Next is Retry). Its switch and the wait's slider are in the
practice's settings after recognition, while a cube is connected; the
slider's row stays, faded, while the switch is off. The wait is drawn as a
thin line filling along Next's bottom edge (`useAutoNext`). Anything done on
the result (a press, a key, a wheel or a drag: replay, seek, share,
scroll, the session's page) keeps that result until Next; a press on the
test cube does not, since it turns the cube. A cube turn starts the wait
again, so the next case comes once the cube rests, and a last AUF or
setting the cube down never becomes the next case's first turn. The wait
pauses while the page is out of sight (another tab, the app in the
background, a page over the practice) or the cube is not connected, and
goes on from where it was.

## iOS app

The app's WKWebView has no Web Bluetooth, so it uses
`@capacitor-community/bluetooth-le` (MIT, installed through SPM like the other
plugins). There is no browser dialog either: "Find cubes" scans for 15 seconds
and lists the cubes whose name the app knows (`cubeFamily` in
`lib/smart-cube/protocols.ts`); picking one connects it. A GAN cube's MAC is
read from the scan's manufacturer data (its last six bytes, reversed), so it is
usually not typed; when a cube does not include it, the panel asks for it as in
the browser. While connected, the panel shows the MAC with a copy
button, to connect the same cube on the web. Once a connection works, the cube's CoreBluetooth
identifier and name are kept as `lastCube` in `cfop:smart-cube:v1`, and
"Connect <name>" connects it again without a scan. If iOS no longer knows that
identifier, or no MAC is remembered for it, it falls back to a scan.

The first scan shows iOS's Bluetooth permission prompt
(`NSBluetoothAlwaysUsageDescription`, English in `Info.plist`, both languages in
`en.lproj` / `ja.lproj/InfoPlist.strings`). When it is declined the panel says
so, and its one green button, in place of the buttons to connect, which cannot
work then, is Open Settings (the app's page there). As the app comes back in
front, or the dialog opens, Bluetooth is asked for again
(`recheckBluetoothAllowed`): once allowed the buttons to connect are back. iOS
may end the app as the permission changes; the refusal is kept in memory only,
so the next launch starts without it. When Bluetooth is off it says so.
The simulator has no Bluetooth, so only builds can be checked there.

## Disconnecting

A cube does not advertise while it is linked, so no other app can find it
until the link itself is gone. Disconnect (in the smart cube dialog and the
practice settings) and every other end of a connection (a lost or silent link,
a wrong MAC, the test cube taking over) stop notifications first, waiting a
second at most as other GAN clients do, and then disconnect: `gatt.disconnect()`
in the browser, the plugin's disconnect (CoreBluetooth's
`cancelPeripheralConnection`) in the app. Connecting again waits for that, so
it cannot end the new link. Disconnect and the other ends the page chooses
(a wrong MAC, the test cube taking over) never reconnect.

## A lost link

A link that drops once it was working (three seconds without any
notification, or the cube or the system ending it) is made again by itself,
without the browser's dialog or a scan: the same cube with the same MAC, a try
every second for 30 seconds (`RECONNECT_MS` in `smart-cube-store.ts`). Meanwhile
the store keeps `status: 'connected'` and the cube's last state, with
`reconnecting` set, so no screen changes its layout and the 3D cube stays as
it is; only the cube button (`CubeConnection`) shows the Loader and
"Reconnecting" in place of the battery, in a grid cell sized for both so the
button keeps its width, and the dialog's status line says the connection
dropped. The timer and result screens have no cube button and show nothing new.
The link counts as back with the first notification the cube sends; its
first state report then sets the state (the turns made in between were not
seen), and anything that follows the state goes on from there as after any
resync (a solve's guide routes again from it; a practice's setup guide
follows the turns, so turns made in the gap may need "Mark as solved", as
after a missed turn).

A timed attempt goes on while the link is down: the timer keeps running, a
press (which does nothing while the cube times it) stops it by hand
(host-timed), and a turn after the cube
is back stops it at the goal on the cube's clock, which runs on through the
gap. A goal reached in the gap is not seen; the solver stops it by hand or
with DNF. After 30 seconds without the cube the store gives up as before:
`idle`, the problem `lost`, no state, so the screens fall back to no cube and
the button to Connect. Disconnect while reconnecting stops the tries at once.

In developer mode the loss, the return and the giving up are kept in the
diagnostics (`smart-cube-lost` with why, `smart-cube-reconnected` and
`smart-cube-reconnect-failed` with how long it took), and a note's
`smartCube` context carries `reconnecting` and the time left.

In the browser, closing or reloading the page ends the link too: Chrome ties
it to the page and keeps pages that use Bluetooth out of the back/forward
cache. In the iOS app the Bluetooth plugin outlives the page. When iOS ends
the web view's process (in the background, for one) Capacitor loads the page
again with the link still up, which the new page knows nothing of. So the app
disconnects cubes the plugin still holds for an earlier page when it starts
(`releaseLeftoverCubes`); on a fresh launch Bluetooth is not set up yet, so
this shows no permission prompt. A cube stays connected while the app is in
the background.

## Android app

The same transport and plugin as in the iOS app; what only Android needs is in
`android-bluetooth.ts` and done behind `isAndroidApp()`, so iOS is as it was.
`scripts/verify-smart-cube-android.mts` drives it over a stand-in plugin. It
has **not met a real cube yet**.

- Permission: Android 12 and later ask for "Nearby devices" alone
  (`androidNeverForLocation`, `neverForLocation` in the manifest). On Android
  10 and 11 a scan needs the location: the dialog says why first, and only
  Continue lets the system ask (`location-needed`); refused
  (`location-denied`) and switched off (`location-off`) each have their words
  and a way to the settings. `NativeBridge.bluetoothSupport` tells which holds.
- No Bluetooth LE at all: `bluetooth-missing`, before any question.
- MAC: a device's ID on Android is its Bluetooth address, so a GAN cube needs
  no MAC typed. The address goes first, then one in the advertisement, then
  the one saved by the cube's name (which another cube of that name may have
  left); where they differ the driver finds the one that reads.
- Name: read from the raw advertisement, as the system has none at first sight.
- Scan: low latency while the dialog searches. Android answers an app that
  starts a fifth scan within 30 seconds with nothing and no error, so from the
  fifth on one waits its turn (`scanInTurn`).
- Connecting: up to 8 seconds, then the cube is looked for in a scan and tried
  once more (10 seconds), as first tries fail there (GATT status 133) and a
  cube not seen lately cannot be reached. Then a high connection priority.
- Left over links: the plugin lists every linked device, a watch too, so the
  app notes its own (`cfop:cube-links:v1`, on the device only) and lets only
  those go. When the web view is made anew the activity itself ends them
  (`MainActivity.releaseLinks`).

### The trial build's log

A build made with `NEXT_PUBLIC_CUBE_TRIAL=1` (only the workflow
`android.yml` makes one) shows a log under the smart cube settings: devices
found with name, services and maker data, the MACs tried, each step of
connecting with its time, the first packets, why each of the first invalid ones
was (its length and first byte, never what is in it), every turn with both
clocks, what the cube is asked, a lost link and its return, and every error.
For each solve it has the milliseconds from the last turn to the record made,
the result on the page and painted, the solve saved and the result's cube
drawn, and the cube's slowest frames while solving (`lib/solve-trial.ts`).
A line, `the result's way`, has what the result waited for (`lib/result-trial.ts`):
when the new cube's WebGL context was made and in how long, its shaders were
asked for and linked, its first frame begun and drawn, the transition's first
animation and the fonts ready, the longest frames and tasks, and the files
fetched after the last turn, each as start+length. Long frames and tasks between
page and paint are a busy page; none there, and a late paint, a waiting GPU.
Each time the scramble screen comes, it has how the first result was prepared
(`docs/solve.md`, The first result): when it began and ended or was stopped, by
what, the pieces, the longest, and what was left; and for each solve whether all
was ready.
The first 200 lines and the latest 600 are kept, also over a new connection;
Clear, closing the app or a page loaded anew empties it. **Copy log** puts
it on the clipboard as text. It is in memory only and nothing sends it, as it
names devices nearby and MACs. `scripts/verify-no-cube-trial.mts` checks no
other build has any of it, and the Android project's release build stops when
it finds it. `scripts/verify-cube-trial-log.mts` checks what it tells.

A GAN i4 answers the question for its hardware with three packets the reader
does not use (first bytes 0xFF, 0xF6 and 0xF5; the first holds its address), so
a connection always counts three invalid ones. They carry no turn and no state.
The fixture `scripts/fixtures/smart-cube/gan-gen4-GANi4.json`, taken over Web
Bluetooth, has the same three.

## No scramble

No setup with a cube connected. The case is
built as a virtual cube (the trainer's setup applied to a solved cube, in the
chosen holding) and drawn with one persistent 3D player; the smart cube's
turns move the virtual cube, while the physical cube's own state (FACELETS)
is ignored. The first turn starts the timer and the same goals as inverse
mode stop it, on the cube clock; recognition is case shown to first turn on
the host clock, since the case appears on screen. "Back to the case" resets
the virtual cube, and abandons the attempt if it was being timed. Like the
case views, the player shows only the faces in view (no floating stickers
for the hidden ones, no panel behind it; `drawOnPage` in `lib/cube-colors.ts`)
but for the top rows of the back and left faces, floated beside it as the hidden part of the
last layer in OLL and PLL (`showHiddenTopRows` in `lib/hidden-top-rows.ts`; an
F2L case floats them only for a slot at the back or left, whole, and a solve's
cube has none), and greys what the practice ignores (the last layer for F2L, all but its top colour for
OLL, nothing for PLL), using the masks of the F2L and OLL views built for the
holding's last layer.

The practice runs from the cube alone on the same three screens: the virtual
cube large on the case screen, with the recognition counting under it (the
case is only on the screen, so it stays large until the first turn); as
large under the timer once it runs, with "Back to the case"; kept mounted (one
WebGL context) on the result. This session's figures are a page under the
practice (/pll/random/session, /pll/T/practice/session?alg=<id>), from a
link in the header; the practice is the route's layout (`KeptScreen`), which
also keeps the session's log, so going there and back keeps the case and the
session. The log is in memory only: leaving the practice ends it. A solve is recorded as soon as the goal stops it;
the result has no Undo, and a time is deleted from its page in the case's
times. Next (or Space) brings the next case
(versions before could also bring it by itself once the cube had rested,
`autoAdvance`; that is gone, and a stored value is ignored). Turning one face the same way four
times in a row (within 2.5 seconds) starts the case again, as "Back to the
case" does. Stopping by hand (a press or Space, only while the link is down
or gone) records the host-timed attempt the same way, and
leaving the iOS app abandons the attempt. The app keeps the screen on while a
cube is connected in this mode.

A practice's settings, behind the gear on its case screen, are the smart
cube, its mode (setup on or off), the AUF (pre-applied: turned by the
algorithm's AUF so it can start at once; in algorithm: not turned, so the AUF
is part of the solve; or random), with a cube whether recognition is timed,
and for random practice each selected case once. The page starts on a case at
once; a change takes effect with the next case (at once while a case waits). The AUF choice does not depend on the list's AUF display, which only
changes how the solution is written (see `lib/auf-start.ts`). It is stored as
`randomAuf` and `alignAuf`; neither flag, once "as set", reads as in
algorithm.
The mode is stored in the synced trainer mode with the values older app
versions know: no setup as `standard`, with setup as `inverse`. The three-mode
version kept no scramble as a device-local `noScramble` flag in
`cfop:smart-cube:v1`; it reads as no setup and is cleared once a mode is
chosen (`src/lib/practice-mode.ts`). How the
practice runs follows the settings and the cube while a case waits, and is
kept from the start of an attempt to the next case (`usePracticeFlavor`), so
a cube lost mid-attempt leaves it on the cube, where a press now stops it,
rather than switching to the tap timer.
Recorded solves carry `mode: 'no-scramble'`.

## Mark as solved

The cube keeps its own state and reports it on request and about once a
second; the app resyncs to that report whenever no turn is in flight. When the
screen no longer matches the cube in hand (a turn the cube missed, or one made
while it slept), the smart cube dialog's "Mark as solved" is pressed with
the cube solved. It sends the protocol's reset (`REQUEST_RESET`, as
smartcube-web-bluetooth does) so the cube's own state is solved too, sets the
tracked state to solved at once, and asks for a report.
For two seconds only a solved report counts, so one sent before the reset
cannot bring the old state back (`lib/smart-cube/state-sync.ts`). A guided
setup starts again from solved; the solve page's scramble guide routes again
from it. Practice without a setup does not use the cube's state.

The dialog is the button's only place for a real cube; the screens that show
a connected cube (the practice's battery, the solve page's battery) open the
dialog rather than repeating it. The test cube's panel keeps one, for trying
the reset without a cube.

## Developer cube (test cube)

For trying the smart cube screens without a cube (on cfop.app and in the iOS
app too), developer mode (see `dev-mode.md`) has a "Developer cube" row
(デベロッパーキューブ) with its Connect button while it is on; nobody else sees
it, and turning developer mode off disconnects the cube. Checks made without
a developer account (scripts, agents) connect it from the console instead:
`window.__devCube.connect()` (and `.disconnect()`, `.turn('R U')` to turn it
as the panel does). `.fault(kind, on = true)` makes its link misbehave as a
real cube's can, for checking the screens through it: `silence` (no
notification, so the page counts the link lost after three seconds and
reconnects; the cube stays silent until the fault is off), `disconnect`
(the link ends now and connecting fails until the fault is off),
`drop-move` (the next turn made but not reported), `bad-state` (one state
report no cube can be in), `wild-gyro` (gyro reports at their extremes).
Once connected it shows as the cube everywhere, named "Developer cube". In the code it is the test cube.
The test cube (`lib/smart-cube/test-cube.ts`) stands where the Bluetooth stack
would: it answers the session's encrypted commands and sends encrypted
notifications (turns with its own clock, state reports, asked for and about
once a second unasked as a real cube sends them, battery, a hardware
report that is not GAN's, so no MAC is remembered), so everything from the
protocol driver on runs as with a real cube, the reset of "Mark as solved"
included. Connecting a real cube drops it, and the other way round.

While it is connected, a panel over every page (`components/TestCubePanel.tsx`,
`lib/test-cube-store.ts`) turns it: buttons for the outer faces, M and the
rotations; keys in the layout common to virtual cubes (I/K R, J/F U, H/G F,
D/E L, S/L D, W/O B, U/M r, V/R l, 5,6/X,. M, T,Y/B,N x, ;/A y, P/Q z) except
while typing; a box that runs moves one at a time at a chosen interval; and
the moves the screen offers in one tap (`lib/test-cube-hints.ts`): the rest
of a guided setup or scramble, taken from the guide's own plan so rotations
and groups are followed exactly, the case's solution, the scramble backwards.
It makes a slice the way a cube reports one (`stepTurns`): both faces of
each quarter, the second 12 ms after the first, M2 as L R' then R' L from
yellow on top; a key or button sends both at once.
Moves are read like a setup (`planSetup`), from the holding and any rotation
made since. Pages and the practice screen leave room at the bottom for the
panel; it folds to a small tab.

"Solve with CFOP" (CFOP で解く) beside the screen's moves solves the cube from
where it is, as a person would with CFOP (`lib/solver/cfop-solver.ts`, run in
the scramble worker), and makes it at a pace chosen beside it: a cross colour
(Auto, or any of the six), and for each stage (Cross, F2L shared by the four
pairs, OLL, PLL) a TPS and a Recog, the pause before it, with presets
(`lib/test-cube-pace-store.ts`, kept on the device). Each stage's moves are
spaced so that the result reads the speed set, from the stage's first turn
to its last; the first turn starts the timer.

"Human-like" (Off, Mild, Strong) makes the solve less even, as a person's:
the cross, OLL and PLL get a Recog and TPS drawn around the set ones, and
each pair a kind of its own (seen at once and fast, looked for, long and
slow, as set; now and then one seen ahead with no pause), the pairs' means
kept to the pace. Gaps
get hitches and a regrip, triggers run fast. The worker adds wasted F2L
moves (an extra U before a pair, or a slot lifted out and put back first,
`humanDetour`), never putting a pair in or out on the way, and the pacing
adds U quarters that a result joins away (an AUF tried the wrong way before
OLL or PLL, a U overshot in F2L), so they cost time only. Mild adds about 6%
moves, Strong about 10%. The stages:

- Cross: the shortest (8 moves at most, about 6), down a table of the cross
  edges' distances.
- F2L: one pair at a time, the shortest that keeps the cross and the pairs
  already in, made as intuitive F2L makes it: only the top face and the two
  faces of the pair's slot (and those of a slot holding a piece of it, to
  take it out), never the cross face, the cross never more than one turn
  from whole (open a slot, turn the top, close it). The pair that takes the
  fewest such moves goes first. When none fits in 12 moves, any face but
  the cross face, however the cross is moved on the way. An iterative-
  deepening search bounded by tables of each pair with two of the cross
  edges (the two beside it, the two opposite): about 6.5 moves a pair, 11 at
  most.
- OLL and PLL: the starred algorithms (the app's presets when none fits),
  each after the AUF that makes it fit; then the last AUF. About 10.5 and 15
  moves with the AUFs.

About 57 moves in all. The tables take about 0.2 s the first time; a solve
then takes about 2 ms (Node on a Mac). Nothing is rotated: a turn about
the vertical an OLL or PLL algorithm starts with (y', y2) is left out, as
the AUF before it does the same (the algorithm keeps the first two layers);
other rotations and wide turns are made as the face turns they come to from
the holding the cube is solved in (an A perm's x reads as R' F R' B2 ...).
So the cube's turns are read back as the moves made and the stages fall
where they were made (a person's rotation is not seen by the cube, and the
moves after it are misread). Slices stay slices, both faces of each quarter
together.

Its Method can also be a layer at a time (LBL, M2L) or Roux (on Full Solve;
elsewhere F2L; the button then says "Solve with Roux" and the colour is the
bottom's), see `docs/solve.md`.

Auto takes the cross the cube has furthest along (an F2L or last-layer
solve's, a practice case's), else the screen's colour: on a solve page the
top colour of the scramble orientation, which goes to the bottom to solve
(white until chosen). The solve stops where the screen's timer does: a
solve page at its goal (the cross, the first two layers, solved), F2L
practice with F2L solved, OLL practice with the last layer oriented, PLL
practice before the last AUF. Elsewhere it solves the whole cube. A state
that is not a legal cube is left as it is, with a note over the button.

## Recorded solves

The result screen of a cube-timed solve shows the move count, TPS and (when
timed) recognition time; a case's times open each one with its turns too,
in the chosen holding's notation.

Turns are read as moves (`lib/smart-cube/slice-moves.ts`). The cube reports
outer faces only, relative to its centres, so a slice arrives as its two
outer faces turning the same way about their axis: M as R and L', M' as R'
and L, E as U and D', S as F' and B, in either order. Both faces turn
against the centres in one motion, so they come within a few
milliseconds: in 43 real M and M2 turns of 13 solves the two faces of
each of the 72 quarters came 0 to 48 ms apart, half of them within 10, and
the next closest pair of opposite turns, two moves, 253. (In a recording of T
perms, turns made one after the other came 37 ms apart at the closest.) An M2 comes
as two such quarters and was seen recorded as "L R2 L" (L R' then R' L from
yellow on top). Two quarter turns of opposite faces like that within 60 ms
(`SLICE_WINDOW_MS`, cube clock) with no turn on another axis between them
are one slice quarter; the closest pairs are taken first. Consecutive turns
of one face merge (R R is R2, R R' nothing), and so do slices on one axis. A slice moves the
centres, so the turns after it are read in the frame it leaves: after M, the
face the cube reports where U was is still U. Rotations are never reported and
change nothing. What cannot be told apart: R and L' really turned at once
read as M (and the turns after it as held after M); a wide turn reports only
its opposite face (r as L) and leaves the frame as it was, so in algorithms
that mix wide turns and slices (r U R' U' M ...) the turns after the wide one
read turned.

The move count is the moves as read: a face, slice or wide turn is one,
rotations none, as `countMoves` counts an algorithm (`lib/move-count.ts`), so
the TPS of a tap-timed solve and a cube-timed one use the same count. Records
keep their turns; the screens read them again, so solves recorded before
slices were read (their stored `moveCount` counts a slice as two) show
slices too. The live 3D cube shows each quarter as it comes and turns a
quarter into its slice once the other face arrives. In practice (an
algorithm's on its case page, or random practice), recording the time also
keeps that solve in IndexedDB (`cfop-smart-cube`, store `solves`) on this
device: turns with cube times, recognition, execution, move count, TPS, the
setup and the holding. Discarded attempts and hand-started timers are not
kept. A case's times show them (a time's page deletes its solve with it,
and deleting an algorithm deletes its times' solves); the settings panel
shows the total and can delete everything. Beyond 2000
solves the oldest are removed. None of this touches the persistence layer:
the account document, its allow-list and the `RandomSolve` records are
unchanged, so older app versions are unaffected.

## Code

- `src/lib/smart-cube/cube-protocol.ts`: what every protocol provides (the
  events in GAN's shape, commands, a driver per connection, capabilities).
- `cube-session.ts`: one connection's work for any protocol (its driver, one
  GATT operation at a time, traffic log), shared by both transports.
  `gan-gen4-session.ts` is it with Gen4, for the test cube and the spike.
- `protocols.ts`: the cubes by advertised name: brand, protocols to look for
  once connected, where the MAC comes from, the model for analytics.
- `gan-gen4.ts`, `aes128.ts`: Gen4 protocol, ported from
  smartcube-web-bluetooth (MIT, `LICENSE-smartcube-web-bluetooth.txt`).
- `gan-protocols.ts`: GAN Gen4 as a protocol, and Gen2 and Gen3 ported from
  Andy Fedotov's gan-web-bluetooth (MIT, same licence file).
- `moyu32.ts`: MoYu32, written from Luke Burong's description
  (github.com/lukeburong/weilong-v10-ai-protocol). The order of the eight
  stickers within a face in its state report is not described and no
  capture shows one scrambled: it is read row by row, which only a cube can
  confirm.
- `qiyi.ts`: QiYi, written from Simon Schwartz's description (MIT,
  codeberg.org/Flying-Toast/qiyi_smartcube_protocol).
- `giiker.ts`: Giiker, the reading of a state ported from hakatashi's giiker
  (MIT, `LICENSE-giiker.txt`); the table newer firmware obscures its data
  with was worked out from the i3SE capture (see the file).
- `gocube.ts`: GoCube, written from oddpetersson's description (MIT,
  github.com/oddpetersson/gocube-protocol).
- `facelets.ts`: a facelets string back to pieces, for cubes that report stickers.
- `gan-web-bluetooth.ts`: Web Bluetooth transport for every protocol: one
  chooser listing every known name prefix, then the first protocol whose
  service the cube has, picked from the cube's service list as the iOS
  transport does (a GAN Gen4 cube is never taken for Gen3 or Gen2). Where
  the list cannot be read each service is asked for, and only a missing one
  moves on to the next protocol.
- `unsupported-kind.ts`: what a device with none of its protocols is, for
  analytics (see Not supported).
- `gan-native-bluetooth.ts`: the apps' transport over the Bluetooth plugin:
  scan, reconnect by identifier, connect. The store imports it only in the app,
  so web bundles do not include the plugin.
- `android-bluetooth.ts`: what only Android needs (see Android app).
- `cube-trial.ts`: the Android trial build's log.
- `cube-state.ts`: cubie model in the cube's frame (white U, green F) and the
  goal checks.
- `holding.ts`: user frames. A practice's holding is any top colour and any
  side colour in front of it (24). The top is each list's own setting
  (`tops` in the practice settings, synced with the account): OLL's and
  PLL's top, F2L's bottom (the cross, opposite the top), chosen on the
  list while selecting or in the practice settings with the same colour
  squares as the solve's scramble orientation. OLL's and PLL's front is
  the Practice orientation's (device-only), F2L's follows its slot
  (`lib/f2l-slot.ts`). It applies with or without a cube: the list's cards,
  the case pages, the setup and the practice's 3D cube follow it, and a
  cube's turns are read in it; the goal checks (`cube-state.ts`) take the
  last layer on any face. Yellow top with blue front (the app's 3D views,
  x2) is the default. A list never set takes the Practice orientation's top
  (yellow or white, as versions before kept it), and every list's top is
  written before that orientation changes. Versions before that kept
  three holdings (yellow-blue, yellow-green, white-green) and read the
  others as the default.
- `setup-guide.ts`: plans a scramble as cube-frame face turns. The cube reports
  turns relative to its centres, so r = L x, M = R L' x' and so on, and
  rotations only change the frame.
- `trainer-session.ts`: the need-base, setup, ready, running, done state machine.
- `guide-cube.ts`: the 3D guide cube: the state for cubing.js and the next move.
- `virtual-session.ts`: the no-scramble attempt (`useNoScrambleTrainer`,
  `PracticeScreens`, `VirtualCube`).
- `support.ts`: why a cube cannot connect here, from the user agent (the iOS
  app always can).
- `src/lib/smart-cube-store.ts`: the connection. FACELETS events (about once a
  second) resync the tracked state when no turn is in flight; three seconds
  without any notification counts as a lost link, which is made again (see
  A lost link).
- `src/hooks/useSmartCubeTrainer.ts`: connects a trainer to the session.
- `src/lib/smart-cube/slice-moves.ts`: reported turns read as moves, slices
  and the frame they leave included (see Recorded solves).
- `src/lib/smart-cube/solve-record.ts`, `src/lib/smart-solve-store.ts`: the
  recorded solve and its IndexedDB store; `useCaseAttempts.ts` reads them
  for a case's times, `forget-cube-records.ts` deletes an algorithm's.

## Checks

```sh
node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-gan-gen4.mts [capture.json]
node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-link.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-protocols.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-smart-cube-mac.mts
node --import ./scripts/register-src-alias.mjs scripts/verify-unsupported-cube.mts
```

The first compares every F2L, OLL and PLL preset in every holding with
cubing.js, and checks the 3D guide against it: every next move it shows,
through every preset and trainer setup, turns the cube shown into the cube
shown after it. The second replays a recorded session (from `/dev/gan-i4`, which
remains a development-only page) and checks that the state tracked from the
turns matches every FACELETS event. The third connects and disconnects
through the real store and both transports over stand-in Bluetooth stacks
(`scripts/fakes/`, a test cube behind Web Bluetooth and behind the plugin's
calls) and checks that each end of a connection ends the link, in order, and
that nothing reconnects or keeps running afterwards; that a silent cube is
reconnected with its state kept, that Disconnect stops the tries, and that a
cube out of reach counts as lost after 30 seconds (this takes about 35 s).

The fourth replays captures of real cubes of every protocol
(`scripts/fixtures/smart-cube/`, from smartcube-web-bluetooth's `captures`, MIT)
through each driver and the session: the turns, the states reported along
the way, the cube's clock between turns, the battery, the model and, for MoYu
and QiYi, the MAC found from the name. What no capture shows is built from
the protocol's fields and read back (GAN Gen3, a scrambled MoYu state, QiYi's
reset and a turn recovered from its history, MoYu answering only the second
MAC tried), and the registry's names, MACs and analytics models are checked.

The fifth (`verify-smart-cube-mac`) connects a GAN Gen4 cube named as the
i4 advertises over both stand-in stacks: with a MAC saved by an earlier
version, one from the advertisement or the scan, and one typed in, none of
them asked for twice; a cube that also has Gen2's service, or whose Gen4
service is not ready at once, is never read as Gen2; a wrong MAC typed in
leaves the saved one in place. In the browser it also takes the MAC from
Device Information (a System ID holding it, two guesses with the wrong one
first) without asking, and asks only after trying when the System ID holds
none, holds a wrong one that fits the name, is blocklisted, or the service
is absent. It checks the guesses made from System IDs and strings, and a
GAN Gen4 and Gen2 driver given a wrong and a right MAC over captures. Last, it checks which browser's addresses and which system's
steps the MAC guide picks for sample user agents.

The sixth (`verify-unsupported-cube`, also in CI) connects made-up devices: one
with each known protocol's services, picked as that protocol, then GAN's
other devices, unknown and missing services and failing or silent reads, each
told as its own `unsupported_kind`. It also checks that the failure shows
without waiting, that the link ends, that the chooser lists the same devices,
and that the event holds fixed values only.

## Cube monitor (developer mode)

`/cube-monitor` (Cube monitor, キューブモニター, under Developer mode in
Settings while it is on) shows the connected cube as it talks to the app:
brand, protocol, model, name, MAC, firmware, hardware version and date where
the protocol reports them, the driver's capabilities, status and uptime, the
battery and when it was read; the cube as tracked (3D) and whether it is
solved; the gyro; the turns, newest first (as reported, as read in the
holding with slices marked, cube clock, arrival, and delay against the
connection's quickest turn); and every packet in hex, on the air and
decrypted. Ask battery, Mark as solved, Disconnect and Reconnect use the
store's own actions. The developer cube's packets are not shown (it has no
Bluetooth link).

`lib/dev-mode/cube-monitor.ts` listens through the store's `subscribeTap`
from the moment developer mode is on (`DevMode`), so a connection made
before the page opens is there too. It keeps the last 400 packets and 200
turns in memory and tells the page at most every 200 ms, so a cube streaming
for hours costs the same. Nothing is saved or sent (it has the MAC): Copy
log puts it on the clipboard as text. Pause stops keeping packets.

What each protocol gives it:

| Protocol | Firmware / hardware | Cube clock | Gyro |
| --- | --- | --- | --- |
| GAN Gen4 | firmware, hardware, date | yes | yes |
| GAN Gen2 / Gen3, MoYu AI 2023 | firmware, hardware | yes | Gen2 when the cube has one |
| MoYu32 | firmware, hardware | yes | when the cube has one |
| QiYi | neither (model from the name) | yes | no |
| Giiker | neither | no | no |
| GoCube | neither | no | GoCube, not Rubik's Connected |

