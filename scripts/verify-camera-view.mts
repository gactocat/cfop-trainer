// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-camera-view.mts
//
// Which camera, format and shape a solve in front of the camera is taken with
// (src/lib/camera/camera-view.ts, docs/camera-solve.md): the widest view of the
// side asked for, on made-up phones after Apple's descriptions. Their degrees are
// near the real ones, not measured; a phone tells its own.
import assert from 'node:assert/strict';
import { focalOf, seenAlong, wallSeen, widestOf, widestView, type CameraFormat, type PhoneCamera } from '@/lib/camera/camera-view';

const format = (index: number, width: number, height: number, fov: number, fps = 60): CameraFormat => ({ index, width, height, fov, fps, shapes: [] });
/** The degrees across a side of a square sensor's picture cut to a shape. */
const cut = (fov: number, part: number) => seenAlong(part, focalOf(1, fov));
const square = (index: number, side: number, fov: number): CameraFormat => ({
  index, width: side, height: side, fov, fps: 60,
  shapes: [{ shape: '3:4', fov: cut(fov, 0.75) }, { shape: '4:3', fov }, { shape: '9:16', fov: cut(fov, 9 / 16) }, { shape: '16:9', fov }, { shape: '1:1', fov }],
});
const camera = (id: string, facing: PhoneCamera['facing'], lens: PhoneCamera['lens'], formats: CameraFormat[], more: Partial<PhoneCamera> = {}): PhoneCamera =>
  ({ id, name: id, facing, lens, formats, joined: false, towardsUser: null, straightens: lens !== 'wide' && lens !== 'telephoto', ...more });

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
assert.deepEqual(picked(seventeen, 'front'), ['front square', 1, '1:1', 1280, 1280]);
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
