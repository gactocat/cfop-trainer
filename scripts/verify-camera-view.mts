// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-camera-view.mts [<a phone's list of cameras, JSON>]
//
// Which cameras there are to choose from in front of the camera, the format
// each is read in and from how far (src/lib/camera/camera-view.ts,
// docs/camera-solve.md): on an iPhone Duo as it tells of itself, and on
// made-up phones after Apple's descriptions, whose degrees are near the real
// ones, not measured; a phone tells its own. With a list (`offered` of a
// phone's camera-report.json) it says what that phone would offer.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { acrossTheWidth, cameraOptions, chosenOption, focalOf, lies, seenAlong, shapeOfFrame, wallSeen, widestOf, type CameraFormat, type PhoneCamera } from '@/lib/camera/camera-view';

if (process.argv[2]) {
  const phone = (JSON.parse(readFileSync(process.argv[2], 'utf8')) as PhoneCamera[]).map(acrossTheWidth);
  for (const upright of [true, false]) {
    console.log(upright ? 'upright' : 'on its side');
    for (const { kind, reach, choice } of cameraOptions(phone, upright)) console.log(`  ${kind}: ${choice.camera.name}, format ${choice.format.index}, ${choice.width} x ${choice.height} ${choice.shape ?? ''}, ${choice.ratio}, sees ${Math.round(choice.seen.across)} x ${Math.round(choice.seen.down)}, ${reach} cm`);
  }
  process.exit(0);
}

const format = (index: number, width: number, height: number, fov: number, fps = 60): CameraFormat => ({ index, width, height, fov, fps, shapes: [] });
/** The degrees across a side of a square sensor's picture cut to a shape. */
const cut = (fov: number, part: number) => seenAlong(part, focalOf(1, fov));
const square = (index: number, side: number, fov: number): CameraFormat => ({
  index, width: side, height: side, fov, fps: 60,
  shapes: [{ shape: '3:4', fov: cut(fov, 0.75) }, { shape: '4:3', fov }, { shape: '9:16', fov: cut(fov, 9 / 16) }, { shape: '16:9', fov }, { shape: '1:1', fov }],
});
const camera = (id: string, facing: PhoneCamera['facing'], lens: PhoneCamera['lens'], formats: CameraFormat[], more: Partial<PhoneCamera> = {}): PhoneCamera =>
  ({ id, name: id, facing, lens, formats, joined: false, towardsUser: null, turned: lens === 'wide' || lens === 'telephoto' || facing === 'back', straightens: lens !== 'wide' && lens !== 'telephoto', ...more });
/** Each option: its kind, camera, format, shape and reach (cm). */
const offered = (phone: PhoneCamera[], upright = true) => cameraOptions(phone.map(acrossTheWidth), upright).map(({ kind, reach, choice }) => [kind, choice.camera.id, choice.format.index, choice.shape, reach]);

// An iPhone Duo, closed, by its own words: the wide cameras reach farthest in
// 4K (back) and in 4:3 (front), the ultra-wide one of the closed side is square.
const wide = (index: number, side: number, fov: number) => ({ ...square(index, side, fov), fps: 30 });
const frontWide = camera('front', 'front', 'wide', [format(14, 1280, 720, 67.2, 30), format(24, 1920, 1080, 67.2, 30), format(32, 1920, 1440, 57.9, 30), format(35, 1920, 1440, 77.8), format(37, 2016, 1512, 67.2, 30)], { joined: true });
const frontUltra = camera('front ultra', 'front', 'ultra-wide', [format(6, 1280, 720, 85.3, 30), wide(9, 1280, 85.3), format(15, 1080, 1920, 85.3, 30), wide(30, 1920, 85.3)], { joined: true, turned: true });
const outer = camera('outer', 'front', 'outer', [wide(9, 1280, 85.3), wide(34, 1920, 85.3), wide(51, 3840, 85.3)], { towardsUser: true, turned: true });
const inner = camera('inner', 'front', 'inner', [wide(9, 1280, 74.1), wide(27, 1920, 74.1)], { towardsUser: false, turned: false });
const backWide = camera('back', 'back', 'wide', [format(16, 1280, 720, 70.7, 30), format(28, 1920, 1080, 70.7, 30), format(44, 1920, 1440, 68.2), format(50, 3840, 2160, 70.7, 30), format(53, 3840, 2160, 70.7), format(59, 4032, 3024, 68.2, 30)]);
const backUltra = camera('back ultra', 'back', 'ultra-wide', [format(16, 1280, 720, 105.7, 30), format(44, 1920, 1440, 105.7), format(57, 3840, 2160, 105.7, 30), format(63, 4032, 3024, 105.8, 30)]);
const duo = [frontWide, frontUltra, outer, inner, backWide, backUltra];
assert.deepEqual(offered(duo), [
  ['front-wide', 'front', 37, null, 110],
  ['front-ultra-wide', 'front ultra', 30, '1:1', 80],
  ['back-wide', 'back', 50, null, 210],
  ['back-ultra-wide', 'back ultra', 57, null, 110],
]);
// Opened, the ultra-wide one of the other side: one choice still, and never the one that looks away however wide it is.
const opened = [frontWide, { ...inner, towardsUser: true }, { ...outer, towardsUser: false }, backWide, backUltra];
assert.deepEqual(offered(opened, false).slice(0, 2), [['front-wide', 'front', 37, null, 110], ['front-ultra-wide', 'inner', 27, '1:1', 90]]);
// iOS does not say which one looks at the user: only the joined one, which it changes by itself.
assert.deepEqual(offered(duo.map((each) => ({ ...each, towardsUser: null })))[1], ['front-ultra-wide', 'front ultra', 30, '1:1', 80]);
assert.deepEqual(offered([outer, inner].map((each) => ({ ...each, towardsUser: null }))), []);
// The one that looks at the user sees more than the joined one.
assert.equal(offered([{ ...frontUltra, formats: [wide(0, 1920, 75)] }, outer])[0][1], 'outer');

// One camera on a side: 標準 alone.
const usual = [format(0, 640, 480, 58), format(1, 1280, 720, 58), format(2, 1920, 1080, 58), format(3, 1920, 1440, 66), format(4, 3840, 2160, 68, 30), format(5, 4032, 3024, 66, 30)];
const single = [camera('front', 'front', 'wide', usual.slice(0, 4)), camera('back', 'back', 'wide', usual)];
assert.deepEqual(offered(single), [['front-wide', 'front', 3, null, 110], ['back-wide', 'back', 4, null, 220]]);
// Three at the back.
const triple = [...single, camera('back ultra', 'back', 'ultra-wide', [format(0, 1920, 1440, 107), format(1, 3840, 2160, 106, 30)]), camera('back tele', 'back', 'telephoto', [format(0, 1920, 1440, 24), format(1, 3840, 2160, 24, 30)])];
assert.deepEqual(offered(triple).map(([kind, , , , reach]) => [kind, reach]), [['front-wide', 110], ['back-wide', 220], ['back-ultra-wide', 110], ['back-telephoto', 700]]);
// A square front sensor (iPhone 17): all of it, no format of more pixels than 4K.
assert.deepEqual(offered([camera('front square', 'front', 'ultra-wide', [format(0, 1280, 720, 58), square(1, 1280, 75), square(2, 1920, 75), square(3, 4032, 75)])]), [['front-ultra-wide', 'front square', 2, '1:1', 90]]);

// Nothing was chosen on this phone yet: the camera used before there was a choice, 前面 広角 where there is one.
const options = cameraOptions(duo.map(acrossTheWidth)), chosen = (...of: Parameters<typeof chosenOption>) => chosenOption(...of)?.kind ?? null;
const first = { facing: 'front', view: 'wide' } as const;
assert.equal(chosen(options, null, first), 'front-ultra-wide');
assert.equal(chosen(options, null, { facing: 'front', view: '4:3' }), 'front-ultra-wide');
assert.equal(chosen(options, null, { facing: 'front', view: 'standard' }), 'front-wide');
assert.equal(chosen(options, null, { facing: 'back', view: 'wide' }), 'back-ultra-wide');
assert.equal(chosen(options, null, { facing: 'back', view: 'standard' }), 'back-wide');
assert.equal(chosen(cameraOptions(single), null, first), 'front-wide');
// The one chosen; without it on this phone, the widest of its side but never the telephoto one.
for (const { kind } of options) assert.equal(chosen(options, kind, first), kind);
assert.equal(chosen(cameraOptions(single), 'front-ultra-wide', first), 'front-wide');
assert.equal(chosen(options, 'back-telephoto', first), 'back-ultra-wide');
assert.equal(chosen(cameraOptions(triple), 'back-telephoto', first), 'back-telephoto');
assert.equal(chosen(cameraOptions([backWide]), null, first), 'back-wide');
assert.equal(chosen([], 'back-wide', first), null);

// Upright: whatever a sensor offers, never a lying picture where there is another; on its side one that lies.
type Shape = CameraFormat['shapes'][number];
const lying: Shape = { shape: '4:3', fov: 75 }, standing: Shape = { shape: '3:4', fov: cut(75, 0.75) }, low: Shape = { shape: '16:9', fov: 75 }, tall: Shape = { shape: '9:16', fov: cut(75, 9 / 16) };
const shaped = (shapes: Shape[], more: Partial<CameraFormat> = {}) => camera('front square', 'front', 'ultra-wide', [{ index: 0, width: 1920, height: 1920, fov: 75, fps: 60, shapes, ...more }]);
const ratio = (phone: PhoneCamera, upright = true) => cameraOptions([phone], upright)[0].choice.ratio;
assert.equal(ratio(shaped([lying, standing, low, tall])), '3:4');
assert.equal(ratio(shaped([low, lying, tall, standing, { shape: '1:1', fov: 75 }])), '1:1');
assert.equal(ratio(shaped([lying])), '4:3');
assert.equal(ratio({ ...shaped([lying, standing]), turned: true }, false), '4:3');
for (const { choice } of options) assert.ok(!lies(choice.ratio));
// A square there is only in 10 bits is taken, but not before one in 8.
const ten = shaped([{ shape: '1:1', fov: 75 }], { tenBit: true }), both = { ...ten, formats: [...ten.formats, { ...ten.formats[0], index: 1, tenBit: false }] };
assert.equal(ratio(ten), '1:1');
assert.equal(cameraOptions([both])[0].choice.format.index, 1);

// The inner sensor of an iPhone Duo stands and gives the degrees across its other side.
const innerShapes: Shape[] = [{ shape: '1:1', fov: 74.1 }, { shape: '16:9', fov: 46 }, { shape: '9:16', fov: 74.1 }, { shape: '4:3', fov: 59.1 }, { shape: '3:4', fov: 74.1 }];
assert.deepEqual(acrossTheWidth(shaped(innerShapes)).formats[0].shapes.map(({ fov }) => fov), [74.1, 74.1, 46, 74.1, 59.1]);
// Frames in another shape than asked for tell their own degrees.
const five = shaped([low, lying, tall, standing, { shape: '1:1', fov: 75 }]).formats[0];
assert.deepEqual(shapeOfFrame(five, 1920, 1440), lying);
assert.equal(shapeOfFrame(five, 1000, 900), null);

// None without cameras or degrees.
assert.deepEqual(offered([]), []);
assert.deepEqual(offered([camera('unknown', 'front', 'wide', [format(0, 1280, 720, 0)])]), []);
assert.equal(widestOf([camera('unknown', 'front', 'wide', [format(0, 1280, 720, 0)])]), null);

// 16:9 of a sensor sees three quarters of its 4:3's wall; a side's degrees and its focal length lead back to each other.
const all = { width: 4, height: 3, fov: 66 };
assert.ok(Math.abs(wallSeen({ width: 16, height: 9, fov: 66 }) / wallSeen(all) - 0.75) < 1e-9);
assert.ok(Math.abs(seenAlong(1080, focalOf(1080, 75)) - 75) < 1e-9);
console.log('verify-camera-view: ok');
