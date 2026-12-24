// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-camera-view.mts
//
// Which camera, format and shape a solve in front of the camera is taken with
// (src/lib/camera/camera-view.ts, docs/camera-solve.md): the widest view of the
// side asked for, on made-up phones after Apple's descriptions. Their degrees are
// near the real ones, not measured; a phone tells its own.
import assert from 'node:assert/strict';
import { acrossTheWidth, focalOf, lies, seenAlong, shapeOfFrame, standardView, viewFor, viewsOf, wallSeen, widestOf, widestView, type CameraFormat, type PhoneCamera } from '@/lib/camera/camera-view';

const format = (index: number, width: number, height: number, fov: number, fps = 60): CameraFormat => ({ index, width, height, fov, fps, shapes: [] });
/** The degrees across a side of a square sensor's picture cut to a shape. */
const cut = (fov: number, part: number) => seenAlong(part, focalOf(1, fov));
const square = (index: number, side: number, fov: number): CameraFormat => ({
  index, width: side, height: side, fov, fps: 60,
  shapes: [{ shape: '3:4', fov: cut(fov, 0.75) }, { shape: '4:3', fov }, { shape: '9:16', fov: cut(fov, 9 / 16) }, { shape: '16:9', fov }, { shape: '1:1', fov }],
});
const camera = (id: string, facing: PhoneCamera['facing'], lens: PhoneCamera['lens'], formats: CameraFormat[], more: Partial<PhoneCamera> = {}): PhoneCamera =>
  ({ id, name: id, facing, lens, formats, joined: false, towardsUser: null, turned: lens === 'wide' || lens === 'telephoto' || facing === 'back', straightens: lens !== 'wide' && lens !== 'telephoto', ...more });

const usual = [format(0, 640, 480, 58), format(1, 1280, 720, 58), format(2, 1920, 1080, 58), format(3, 1920, 1440, 66), format(4, 4032, 3024, 66, 30)];
const back = [
  camera('back wide', 'back', 'wide', usual),
  camera('back tele', 'back', 'telephoto', [format(0, 1920, 1440, 24)]),
  camera('back ultra', 'back', 'ultra-wide', [format(0, 1280, 720, 103), format(1, 1920, 1080, 103), format(2, 1280, 960, 107), format(3, 1920, 1440, 107), format(4, 4032, 3024, 107, 30)]),
];
const picked = (phone: PhoneCamera[], facing: PhoneCamera['facing']) => {
  const view = widestView(phone, facing);
  return view && [view.camera.id, view.format.index, view.shape, view.width, view.height];
};

// Two lenses at the back: the ultra-wide one's whole sensor, no larger than the reader is given.
assert.deepEqual(picked(back, 'back'), ['back ultra', 3, null, 1920, 1440]);
// One lens: its 4:3, not the 16:9 cut out of it.
assert.deepEqual(picked(back.slice(0, 1), 'back'), ['back wide', 3, null, 1920, 1440]);
// No formats of enough pixels: the most there are.
assert.deepEqual(picked([camera('small', 'front', 'wide', [format(0, 640, 480, 70), format(1, 1280, 960, 70), format(2, 960, 720, 70)])], 'front'), ['small', 1, null, 1280, 960]);

// A square front sensor (iPhone 17): all of it.
const seventeen = [camera('front square', 'front', 'ultra-wide', [format(0, 1280, 720, 58), square(1, 1280, 75), square(2, 1920, 75), square(3, 4032, 75)]), ...back];
assert.deepEqual(picked(seventeen, 'front'), ['front square', 2, '1:1', 1920, 1920]);
// Its 4032 format offers only 4:3 and 3:4, whose view is smaller.
const photo = square(3, 4032, 75);
assert.deepEqual(widestOf([camera('photo', 'front', 'ultra-wide', [{ ...photo, shapes: photo.shapes.slice(0, 2) }])])?.shape, '3:4');

// A foldable: the joined front camera, and each by itself.
const duo = (inner: boolean | null, wider = 75) => [
  camera('joined', 'front', 'ultra-wide', [square(0, 1280, 75), square(1, 1920, 75)], { joined: true }),
  camera('outer', 'front', 'outer', [square(0, 1920, wider)], { towardsUser: inner === null ? null : !inner }),
  camera('inner', 'front', 'inner', [square(0, 1920, 75)], { towardsUser: inner }),
  ...back,
];
// As wide as either: the joined one, which follows the phone being opened.
assert.equal(picked(duo(true), 'front')?.[0], 'joined');
// The outer one is wider: taken when closed, never when it looks away or iOS does not say.
assert.equal(picked(duo(false, 90), 'front')?.[0], 'outer');
assert.equal(picked(duo(true, 90), 'front')?.[0], 'joined');
assert.equal(picked(duo(null, 90), 'front')?.[0], 'joined');

// What the phones may say instead (docs/camera-solve.md, "Upright"). Their front
// sensors stand upright: 4:3 lies. Whatever is there, an upright screen gets an
// upright or a square picture that sees no less than 標準 across or down.
type Shape = CameraFormat['shapes'][number];
const plain = camera('front wide', 'front', 'wide', [format(0, 1280, 720, 58), format(1, 1920, 1080, 58)], { joined: true });
const shaped = (shapes: Shape[], more: Partial<CameraFormat> = {}) => camera('front square', 'front', 'ultra-wide', [{ index: 0, width: 1920, height: 1920, fov: 75, fps: 60, shapes, ...more }], { joined: true });
const lying: Shape = { shape: '4:3', fov: 75 }, standing: Shape = { shape: '3:4', fov: cut(75, 0.75) }, low: Shape = { shape: '16:9', fov: 75 }, tall: Shape = { shape: '9:16', fov: cut(75, 9 / 16) };
const one = (fov: number): Shape => ({ shape: '1:1', fov });
const seenBy = (view: ReturnType<typeof widestView>) => view && [view.ratio, Math.round(view.seen.across), Math.round(view.seen.down)];
for (const [what, shapes, expected] of [
  ['no 1:1, lying first', [lying, standing, low, tall], ['3:4', 60, 75]],
  ['no 1:1, only 16:9', [low, tall], ['9:16', 47, 75]],
  ['1:1 with as many degrees, last', [low, lying, tall, standing, one(75)], ['1:1', 75, 75]],
  ['1:1 with fewer degrees', [one(60), lying, standing], ['3:4', 60, 75]],
  ['1:1 with a few fewer', [lying, standing, one(70)], ['1:1', 70, 70]],
  ['only lying ones: as 標準 sees', [low, lying], ['9:16', 35, 58]],
] as [string, Shape[], unknown][]) {
  const phone = [shaped(shapes), plain, ...back], view = widestView(phone, 'front'), standard = standardView(phone, 'front')!;
  assert.deepEqual(seenBy(view), expected, what);
  if (view) assert.ok(!lies(view.ratio) && view.seen.across >= standard.seen.across - 0.5 && view.seen.down >= standard.seen.down - 0.5, what);
  assert.equal(viewFor('wide', phone, 'front')?.shape, view?.shape, what);
  assert.equal(viewFor('standard', phone, 'front'), null);
}
// A narrow square would see less down than 標準's 58.
assert.deepEqual(seenBy(widestView([shaped([one(50), { shape: '3:4', fov: 40 }]), plain], 'front')), ['9:16', 35, 58]);
// The list to try: the best first, those that lie last; one chosen is opened, one the camera lacks is the best.
const five = [shaped([low, lying, tall, standing, one(75)]), plain, ...back];
assert.deepEqual(viewsOf(five, 'front').map(({ ratio }) => ratio), ['1:1', '3:4', '9:16', '4:3', '16:9']);
assert.equal(viewFor('4:3', five, 'front')?.shape, '4:3');
assert.equal(viewFor('4:3', [shaped([standing]), plain], 'front')?.shape, '3:4');
// On a screen that lies the same sensor's picture is turned, and of views alike the lying one is taken.
const onItsSide = [{ ...shaped([lying, standing]), turned: true }, plain];
assert.deepEqual([widestView(onItsSide, 'front', false)?.ratio, widestView(onItsSide, 'front', false)?.shape], ['4:3', '3:4']);
// A square there is only in 10 bits is taken, but not before one in 8.
const ten = shaped([one(75)], { tenBit: true }), both = { ...ten, formats: [...ten.formats, { ...ten.formats[0], index: 1, tenBit: false }] };
assert.equal(widestView([ten, plain], 'front')?.shape, '1:1');
assert.equal(widestView([both, plain], 'front')?.format.index, 1);
// An iPhone Duo's own words: the outer sensor lies, so upright its 3:4 is a lying picture; the inner one stands and gives the degrees across its other side.
const outerShapes: Shape[] = [one(85.3), { shape: '16:9', fov: 85.3 }, { shape: '9:16', fov: 54.8 }, { shape: '4:3', fov: 85.3 }, { shape: '3:4', fov: 69.3 }];
const innerShapes: Shape[] = [one(74.1), { shape: '16:9', fov: 46 }, { shape: '9:16', fov: 74.1 }, { shape: '4:3', fov: 59.1 }, { shape: '3:4', fov: 74.1 }];
const closed = [{ ...shaped(outerShapes), turned: true }, { ...plain, turned: true }].map(acrossTheWidth), opened = [{ ...shaped(innerShapes), turned: false }, plain].map(acrossTheWidth);
for (const [phone, upright] of [[closed, true], [closed, false], [opened, true], [opened, false]] as const) assert.equal(widestView(phone, 'front', upright)?.ratio, '1:1');
assert.deepEqual(viewsOf(closed, 'front').map((view) => [view.ratio, view.shape, Math.round(view.seen.across), Math.round(view.seen.down)]),
  [['1:1', '1:1', 85, 85], ['3:4', '4:3', 69, 85], ['9:16', '16:9', 55, 85], ['4:3', '3:4', 85, 69], ['16:9', '9:16', 85, 55]]);
assert.deepEqual(viewsOf(opened, 'front', false).map((view) => [view.ratio, view.shape, Math.round(view.seen.across), Math.round(view.seen.down)]).slice(0, 3), [['1:1', '1:1', 74, 74], ['4:3', '4:3', 74, 59], ['16:9', '16:9', 74, 46]]);
// Frames in another shape than asked for tell their own degrees.
assert.deepEqual(shapeOfFrame(five[0].formats[0], 1920, 1440), lying);
assert.equal(shapeOfFrame(five[0].formats[0], 1000, 900), null);
assert.equal(standardView([], 'front'), null);

// Views of a few tenths of a degree more are not worth another format; none without cameras or degrees.
assert.deepEqual(picked([camera('a', 'front', 'wide', [format(0, 1920, 1440, 70), format(1, 4032, 3024, 70.3)])], 'front'), ['a', 0, null, 1920, 1440]);
assert.equal(widestView([], 'front'), null);
assert.equal(widestView(back, 'front'), null);
assert.equal(widestOf([camera('unknown', 'front', 'wide', [format(0, 1280, 720, 0)])]), null);

// 16:9 of a sensor sees three quarters of its 4:3's wall; a side's degrees and its focal length lead back to each other.
const all = { width: 4, height: 3, fov: 66 };
assert.ok(Math.abs(wallSeen({ width: 16, height: 9, fov: 66 }) / wallSeen(all) - 0.75) < 1e-9);
assert.ok(Math.abs(seenAlong(1080, focalOf(1080, 75)) - 75) < 1e-9);
console.log('verify-camera-view: ok');
