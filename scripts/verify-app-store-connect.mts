// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/verify-app-store-connect.mts
//
// app-store-connect.mts against a small stand-in of App Store Connect, which
// refuses what Apple refuses (docs/app-store/app-store-connect.md) and starts
// as it is with version 1.0 released in English and Japanese: a dry run writes
// nothing; killed in the middle again and again and run again, it fills in the
// new version with nothing twice and nothing missing; run once more it writes
// nothing; a release of one new text is one request; and never is the released
// version, the review account or the contact touched, nor a secret printed.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { generateKeyPairSync, randomUUID, verify } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import { DEVICES } from './store-promo-layout.mts';

const ROOT = join(import.meta.dirname, '..');
const METADATA = join(ROOT, 'docs/app-store/metadata');
const LANGUAGES = readdirSync(METADATA).filter((name) => !name.startsWith('.')).sort();
const file = (language: string, name: string) => readFileSync(join(METADATA, language, `${name}.txt`), 'utf8').trim();
const TEMP = mkdtempSync(join(tmpdir(), 'store-connect-'));
process.on('exit', () => rmSync(TEMP, { recursive: true, force: true }));

// --- The files the owner has: images of the real sizes, one colour, each different by a comment in it
const PICTURES = join(TEMP, 'images');
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
  size.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));
  return Buffer.concat([size, body, sum]);
};
for (const { folder, width, height } of DEVICES) {
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2], 8);
  const pixels = chunk('IDAT', deflateSync(Buffer.alloc((width * 3 + 1) * height), { level: 1 }));
  for (const language of LANGUAGES) {
    mkdirSync(join(PICTURES, language, folder), { recursive: true });
    for (let i = 1; i <= 6; i++) writeFileSync(join(PICTURES, language, folder, `0${i}.png`), Buffer.concat([Buffer.from('\x89PNG\r\n\x1a\n', 'latin1'), chunk('IHDR', head), chunk('tEXt', Buffer.from(`Comment\0${language} ${folder} ${i}`)), pixels, chunk('IEND', Buffer.alloc(0))]));
  }
}
const COUNT = LANGUAGES.length * DEVICES.length * 6;

// --- The stand-in
const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const KEY = join(TEMP, 'AuthKey_TESTKEY123.p8');
writeFileSync(KEY, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
const ISSUER = '57246542-96fe-1a63-e053-0824d011072a';
const VIDEO = 'https://videos.example/unlisted-video-of-the-cube';
const PRIVATE = { contactEmail: 'someone@review.example', contactPhone: '+81 90 0000 0000', demoAccountName: 'demo@review.example', demoAccountPassword: 'the-review-password', demoAccountRequired: true };
const SECRETS = [ISSUER, 'TESTKEY123', VIDEO, ...Object.values(PRIVATE).filter((v) => typeof v === 'string'), 'BEGIN PRIVATE KEY', 'eyJ'];

type Record_ = { type: string; id: string; attributes: Record<string, unknown>; links: Record<string, string> };
let db = new Map<string, Record_>();
/** Placements of a localization in the order they show. */
let order: string[] = [];
let polls = 0;
type Entry = { method: string; path: string; body?: { data: { type: string; id?: string; attributes?: Record<string, unknown>; relationships?: Record<string, { data: unknown }> } } };
let journal: Entry[] = [];
const add = (type: string, attributes: Record<string, unknown>, links: Record<string, string> = {}, id: string = randomUUID()) => { const item = { type, id, attributes, links }; db.set(id, item); return item; };
const of = (type: string, links: Record<string, string> = {}) => [...db.values()].filter((item) => item.type === type && Object.entries(links).every(([name, id]) => item.links[name] === id));

const APP = '6814041928';
const GROUPS: Record<string, [string, string]> = { 'iphone-63': ['IPHONE_DYNAMIC_ISLAND_MEDIUM_PROFILE', 'IPHONE_DYNAMIC_ISLAND_MEDIUM_DISPLAY'], 'iphone-duo-inner': ['IPHONE_DUO_PROFILE', 'IPHONE_DUO'], 'ipad-13': ['IPAD_13_PROFILE', 'IPAD_13_DISPLAY'] };
const LARGE = 'IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE';
const specOf = (width: number, height: number) => `spec-${width}x${height}`;
const REFERENCE = {
  placementProfileGroups: [...Object.values(GROUPS), [LARGE, 'IPHONE_DYNAMIC_ISLAND_LARGE_DISPLAY']].map(([placementProfileGroupId, displayClassId]) => ({ placementProfileGroupId, displayClassId, platform: placementProfileGroupId.startsWith('IPAD') ? 'IPAD_APP_STORE' : 'IPHONE_APP_STORE' })),
  imageSpecs: [...DEVICES, { width: 1398, height: 2034 }, { width: 1320, height: 2868 }].map(({ width, height }) => ({ specId: specOf(width, height), dimensions: { minWidth: width, maxWidth: width, minHeight: height, maxHeight: height }, maxFileSize: 524288000 })),
  placementTypes: [{ placementTypeId: 'APP_SCREENSHOT', acceptsAssetCategories: ['APP_SCREENSHOTS_AND_PREVIEWS'], specMappings: [...DEVICES.map(({ folder, width, height }) => ({ placementGroupId: GROUPS[folder][0], specs: [specOf(width, height), ...(folder === 'iphone-duo-inner' ? [specOf(1398, 2034)] : [])] })), { placementGroupId: LARGE, specs: [specOf(1320, 2868)] }] }],
  features: [{ featureId: 'APP_STORE_VERSIONS', placementPolicies: [{ placementType: 'APP_SCREENSHOT', groupLimits: [{ groupIds: [...Object.values(GROUPS).map(([id]) => id), LARGE], maxCount: 10 }] }] }],
};
const texts = (language: string) => ({ locale: language, description: `The old ${language} text`, keywords: file(language, 'keywords'), promotionalText: file(language, 'promotional_text'), supportUrl: file(language, 'support_url'), whatsNew: null });
const about = (language: string) => ({ locale: language, name: file(language, 'name'), subtitle: file(language, 'subtitle'), privacyPolicyUrl: file(language, 'privacy_url') });

/** As it is with 1.0 released: five screenshots a device, English also some for a larger iPhone. */
function start() {
  db = new Map();
  order = [];
  journal = [];
  add('apps', { bundleId: 'com.gactocat.cfoptrainer' }, {}, APP);
  add('appAssetLibraries', {}, {}, APP + '-library');
  const version = add('appStoreVersions', { platform: 'IOS', versionString: '1.0', appVersionState: 'READY_FOR_DISTRIBUTION', releaseType: 'AFTER_APPROVAL', copyright: '2026 Someone', createdDate: '2026-09-19T19:15:19-07:00' });
  const info = add('appInfos', { state: 'READY_FOR_DISTRIBUTION' });
  add('ageRatingDeclarations', { gambling: false, sharedLocation: null, datingAndRelationships: null, kidsAgeBand: null }, { appInfo: info.id });
  add('appStoreReviewDetails', { ...PRIVATE, notes: 'The notes of 1.0' }, { appStoreVersion: version.id });
  for (const language of ['en-US', 'ja']) {
    add('appInfoLocalizations', about(language), { appInfo: info.id });
    const page = add('appStoreVersionLocalizations', texts(language), { appStoreVersion: version.id });
    for (const group of [...Object.values(GROUPS).map(([id]) => id), ...(language === 'en-US' ? [LARGE] : [])]) for (let i = 1; i <= 5; i++) {
      const image = add('appAssetLibraryImages', { fileName: `0${i}-old.png`, fileSize: 1000, category: 'APP_SCREENSHOTS_AND_PREVIEWS', state: 'APPROVED' });
      order.push(add('appAssetLibraryPlacements', { placementType: 'APP_SCREENSHOT', placementGroup: group, state: 'ACTIVE' }, { appStoreVersionLocalization: page.id, image: image.id }).id);
    }
  }
}
const versionNamed = (name: string) => of('appStoreVersions').find((v) => v.attributes.versionString === name);
/** All that belongs to a version, to see that nothing of it changed. */
function picture(name: string) {
  const version = versionNamed(name)!;
  const pages = of('appStoreVersionLocalizations', { appStoreVersion: version.id });
  return structuredClone([version, ...pages, ...of('appStoreReviewDetails', { appStoreVersion: version.id }), ...order.map((id) => db.get(id)!).filter((p) => pages.some(({ id }) => id === p.links.appStoreVersionLocalization)), ...of('appInfos').filter((i) => i.attributes.state === 'READY_FOR_DISTRIBUTION').flatMap((i) => [i, ...of('appInfoLocalizations', { appInfo: i.id }), ...of('ageRatingDeclarations', { appInfo: i.id })])]);
}

class Refusal extends Error {
  readonly status: number;
  constructor(status: number, detail: string) { super(detail); this.status = status; }
}
let nameTaken = '';
let badPicture = '';
/** Once each: an answer of a server that is busy, and one that asks to slow down. */
const trouble = new Map<number, number>();
/** The write that is carried out but answered with a server's error. */
let lost = '';
const editable = (id: string | undefined) => {
  const item = db.get(id ?? '');
  const top = item?.type === 'appStoreVersions' || item?.type === 'appInfos' ? item : db.get(item?.links.appStoreVersion ?? item?.links.appInfo ?? '');
  if ((top?.attributes.appVersionState ?? top?.attributes.state) !== 'PREPARE_FOR_SUBMISSION') throw new Refusal(409, 'not in an editable state');
};
function make(type: string, attributes: Record<string, unknown>, links: Record<string, string>) {
  if (type === 'appStoreVersions') {
    if (of(type).some((v) => v.attributes.appVersionState !== 'READY_FOR_DISTRIBUTION')) throw new Refusal(409, 'there is a version in the works');
    const last = of(type).at(-1)!;
    const version = add(type, { ...attributes, appVersionState: 'PREPARE_FOR_SUBMISSION', createdDate: new Date().toISOString() });
    for (const page of of('appStoreVersionLocalizations', { appStoreVersion: last.id })) {
      const copy = add(page.type, { ...page.attributes, whatsNew: null }, { appStoreVersion: version.id });
      for (const id of [...order]) if (db.get(id)?.links.appStoreVersionLocalization === page.id) order.push(add('appAssetLibraryPlacements', { ...db.get(id)!.attributes }, { ...db.get(id)!.links, appStoreVersionLocalization: copy.id }).id);
    }
    const detail = of('appStoreReviewDetails', { appStoreVersion: last.id })[0];
    add(detail.type, { ...detail.attributes }, { appStoreVersion: version.id });
    add('appStoreVersionPhasedReleases', { phasedReleaseState: 'INACTIVE' }, { appStoreVersion: version.id });
    const live = of('appInfos')[0];
    const info = add('appInfos', { state: 'PREPARE_FOR_SUBMISSION' });
    for (const item of of('appInfoLocalizations', { appInfo: live.id })) add(item.type, { ...item.attributes }, { appInfo: info.id });
    add('ageRatingDeclarations', { ...of('ageRatingDeclarations', { appInfo: live.id })[0].attributes }, { appInfo: info.id });
    return version;
  }
  const parent = Object.values(links)[0];
  if (type === 'appStoreVersionLocalizations' || type === 'appInfoLocalizations') {
    editable(parent);
    const same = Object.keys(links)[0];
    if (of(type, { [same]: parent }).some((item) => item.attributes.locale === attributes.locale)) throw new Refusal(409, 'the language is there');
    // App Store Connect adds a language to the app information by itself; here for some, so both ways are seen.
    if (type === 'appStoreVersionLocalizations' && String(attributes.locale) < 'f') add('appInfoLocalizations', { ...about('en-US'), locale: attributes.locale }, { appInfo: of('appInfos').at(-1)!.id });
    if (type === 'appInfoLocalizations' && attributes.locale === nameTaken) throw new Refusal(409, `the name is taken; ${ISSUER}`);
    return add(type, attributes, links);
  }
  if (type === 'appAssetLibraryImages') {
    const image = add(type, { ...attributes, state: 'AWAITING_UPLOAD' });
    const half = Math.ceil(Number(attributes.fileSize) / 2);
    image.attributes.uploadOperations = [[0, half], [half, Number(attributes.fileSize) - half]].map(([offset, length]) => ({ method: 'PUT', url: `${address}/upload/${image.id}/${offset}`, offset, length, requestHeaders: [{ name: 'Content-Type', value: 'image/png' }] }));
    return image;
  }
  if (type === 'appAssetLibraryPlacements') {
    editable(links.appStoreVersionLocalization);
    const beside = of(type, { appStoreVersionLocalization: links.appStoreVersionLocalization }).filter((p) => p.attributes.placementGroup === attributes.placementGroup);
    if (beside.length >= 10) throw new Refusal(409, 'a group takes 10');
    const image = db.get(links.image)!;
    if (['AWAITING_UPLOAD', 'FAILED', 'UPLOAD_COMPLETE'].includes(String(image.attributes.state))) throw new Refusal(409, 'the image is not processed');
    if (!REFERENCE.placementTypes[0].specMappings.find((m) => m.placementGroupId === attributes.placementGroup)?.specs.includes(String(image.attributes.specId))) throw new Refusal(409, 'the group does not take this size');
    const placement = add(type, { ...attributes, state: 'ACTIVE' }, links);
    // Apple does not say where a new one goes, so here it goes first: the order must be asked for.
    order.unshift(placement.id);
    return placement;
  }
  throw new Refusal(404, `POST ${type}`);
}
const uploads = new Map<string, Map<number, Buffer>>();
function change(item: Record_, attributes: Record<string, unknown>) {
  if (item.type !== 'appAssetLibraryImages') {
    editable(item.id);
    Object.assign(item.attributes, attributes);
    return item;
  }
  const whole = Buffer.concat([...(uploads.get(item.id) ?? [])].sort(([a], [b]) => a - b).map(([, part]) => part));
  if (whole.length !== item.attributes.fileSize) throw new Refusal(409, 'not all of the bytes are there');
  item.attributes.state = 'UPLOAD_COMPLETE';
  item.attributes.ready = polls + 2;
  item.attributes.size = [whole.readUInt32BE(16), whole.readUInt32BE(20)];
  return item;
}
/** Processing takes a while: until the library was read twice more. */
function process_() {
  polls++;
  for (const { attributes: a } of of('appAssetLibraryImages')) {
    if (a.state !== 'UPLOAD_COMPLETE' || Number(a.ready) > polls) continue;
    const [width, height] = a.size as number[];
    if (badPicture && String(a.fileName).startsWith(badPicture)) Object.assign(a, { state: 'FAILED', stateDetails: [{ code: 'IMAGE_BAD', description: 'the image cannot be read' }] });
    else Object.assign(a, { state: 'PREPARE_FOR_SUBMISSION', specId: specOf(width, height), imageAsset: { templateUrl: 'https://example', width, height } });
  }
}
function read(path: string, asked: URLSearchParams): unknown {
  const [, , type, id, below] = path.split('/');
  const shown = (item: Record_, fields = asked.get(`fields[${item.type}]`)?.split(',')) => ({ type: item.type, id: item.id, attributes: Object.fromEntries(Object.entries(item.attributes).filter(([name]) => !fields || fields.includes(name))), relationships: Object.fromEntries(Object.entries(item.links).map(([name, to]) => [name, { data: { type: db.get(to)?.type, id: to } }])) });
  const single = (item?: Record_) => ({ data: item ? shown(item) : null });
  // Pages of 40, so that the next page is asked for.
  const many = (items: Record_[], included: Record_[] = []) => {
    const from = Number(asked.get('cursor') ?? 0);
    const next = new URLSearchParams(asked);
    next.set('cursor', String(from + 40));
    const page = items.slice(from, from + 40);
    return { data: page.map((item) => shown(item)), included: included.map((item) => shown(item)), links: from + 40 < items.length ? { next: `${address}${path}?${next}` } : {} };
  };
  // As Apple does: this list takes no limit, and one item none either.
  if (asked.has('limit') && (type === 'appAssetLibraryRefData' || !below && type !== 'builds')) throw new Refusal(400, "The parameter 'limit' can not be used with this request");
  if (type === 'appAssetLibraryRefData') return { data: [{ type, id: '1', attributes: REFERENCE }] };
  if (type === 'builds') return many(of('builds').filter((b) => b.attributes.version === asked.get('filter[version]') && b.links.of === asked.get('filter[preReleaseVersion.version]')));
  if (!db.has(id) && id !== `${APP}-library`) throw new Refusal(404, 'not there');
  if (!below) return single(db.get(id));
  if (type === 'apps') return below === 'assetLibrary' ? single(db.get(`${APP}-library`)) : many(of(below));
  if (below === 'images') { process_(); return many(of('appAssetLibraryImages')); }
  if (below === 'placements') {
    const items = order.map((p) => db.get(p)!).filter((p) => p.links.appStoreVersionLocalization === id);
    return many(items, items.map((p) => db.get(p.links.image)!));
  }
  if (below === 'build') return single(db.get(db.get(id)!.links.build ?? ''));
  if (below === 'appStoreVersionPhasedRelease') return single(of('appStoreVersionPhasedReleases', { appStoreVersion: id })[0]);
  if (below === 'ageRatingDeclaration') return single(of('ageRatingDeclarations', { appInfo: id })[0]);
  if (below === 'appStoreReviewDetail') {
    assert.equal(asked.get('fields[appStoreReviewDetails]'), 'notes', 'the account and the contact are not asked for');
    return single(of('appStoreReviewDetails', { appStoreVersion: id })[0]);
  }
  return many(of(below, { [type === 'appInfos' ? 'appInfo' : 'appStoreVersion']: id }));
}
function write({ method, path, body }: Entry): unknown {
  const [, , type, id, , relationship] = path.split('/');
  const { attributes = {}, relationships = {} } = body?.data ?? {};
  if (type === 'appAssetLibraryPlacementOrderingRequests') {
    const ids = (relationships.orderedPlacements.data as { id: string }[]).map((p) => p.id);
    const page = (relationships.appStoreVersionLocalization.data as { id: string }).id;
    editable(page);
    const group = of('appAssetLibraryPlacements', { appStoreVersionLocalization: page }).filter((p) => p.attributes.placementGroup === attributes.placementGroup).map((p) => p.id);
    if ([...ids].sort().join() !== group.sort().join()) throw new Refusal(409, 'not the placements of the group');
    order = [...order.filter((p) => !ids.includes(p)), ...ids];
    return { data: { type, id: randomUUID() } };
  }
  if (method === 'POST') return { data: make(type, attributes, Object.fromEntries(Object.entries(relationships).filter(([name]) => !['app', 'assetLibrary'].includes(name)).map(([name, { data }]) => [name, (data as { id: string }).id]))) };
  const item = db.get(id);
  if (!item || item.type !== type) throw new Refusal(404, 'not there');
  if (relationship === 'build') { editable(id); item.links.build = body!.data.id!; return null; }
  if (method === 'PATCH') return { data: change(item, attributes) };
  if (type === 'appAssetLibraryImages' && of('appAssetLibraryPlacements', { image: id }).length) throw new Refusal(409, 'placements still use it');
  if (type !== 'appAssetLibraryImages') editable(item.links.appStoreVersionLocalization ?? item.id);
  order = order.filter((p) => p !== id);
  db.delete(id);
  return null;
}

/** Called after each write, and each part uploaded, is carried out and before it is answered. */
let onWrite = () => {};
const server = createServer(async (request, response) => {
  const parts: Buffer[] = [];
  for await (const part of request) parts.push(part as Buffer);
  const url = new URL(request.url!, 'http://local');
  const answer = (status: number, body: unknown) => { response.writeHead(status, { 'content-type': 'application/json', connection: 'close', 'x-rate-limit': 'user-hour-lim:3600;user-hour-rem:3000;' }); response.end(status === 204 ? undefined : JSON.stringify(body)); };
  if (url.pathname.startsWith('/upload/')) {
    const [, , id, offset] = url.pathname.split('/');
    if (request.headers.authorization) return answer(400, 'a token was sent to an upload address');
    uploads.set(id, (uploads.get(id) ?? new Map()).set(Number(offset), Buffer.concat(parts)));
    onWrite();
    return answer(200, {});
  }
  try {
    const [head, claims, signature] = String(request.headers.authorization).replace('Bearer ', '').split('.');
    const { iss, aud, iat, exp } = JSON.parse(Buffer.from(claims ?? '', 'base64url').toString() || '{}') as Record<string, number | string>;
    if (!verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature ?? '', 'base64url')) || iss !== ISSUER || aud !== 'appstoreconnect-v1' || Number(exp) - Number(iat) > 1200) throw new Refusal(401, 'NOT_AUTHORIZED');
    if (request.method === 'GET') return answer(200, read(url.pathname, url.searchParams));
    const [status] = [...trouble].find(([, left]) => left > 0) ?? [];
    if (status && (status === 429 || request.method !== 'POST')) { trouble.set(status, trouble.get(status)! - 1); return answer(status, { errors: [{ code: 'TROUBLE', detail: 'for the check' }] }); }
    const entry: Entry = { method: request.method!, path: url.pathname, ...(parts.length && { body: JSON.parse(Buffer.concat(parts).toString()) as Entry['body'] }) };
    journal.push(entry);
    const result = write(entry);
    onWrite();
    if (lost && entry.method === 'POST' && entry.path.endsWith(lost)) { lost = ''; throw new Refusal(503, 'busy'); }
    answer(result ? 200 : 204, result);
  } catch (error) {
    if (!(error instanceof Refusal)) { console.error(error); process.exitCode = 1; }
    answer(error instanceof Refusal ? error.status : 500, { errors: [{ code: 'REFUSED', title: 'refused', detail: String((error as Error).message) }] });
  }
});
await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
const address = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

// --- The script, run as it is
let runs = 0;
async function run(args: string[] = [], { killAt = 0, env = {} }: { killAt?: number; env?: Record<string, string> } = {}) {
  runs++;
  journal = [];
  const child = spawn(process.execPath, ['--no-warnings', '--import', './scripts/register-src-alias.mjs', 'scripts/app-store-connect.mts', '--version', '1.1', '--build', '8', '--images', PICTURES, ...args], { cwd: ROOT, env: { ...process.env, ASC_API_URL: address, ASC_KEY_ID: 'TESTKEY123', ASC_ISSUER_ID: ISSUER, ASC_KEY_PATH: KEY, APP_REVIEW_VIDEO_URL: VIDEO, ...env } });
  let left = killAt;
  onWrite = () => { if (killAt && --left === 0) child.kill('SIGKILL'); };
  let output = '';
  child.stdout.on('data', (data) => { output += data; });
  child.stderr.on('data', (data) => { output += data; });
  const code = await new Promise<number | null>((done) => child.on('close', done));
  for (const secret of SECRETS) assert.ok(!output.includes(secret), `the output shows ${secret}:\n${output}`);
  if (process.argv.includes('--show')) console.log(`\n=== ${args.join(' ')} (exit ${code}, ${journal.length} writes)\n${output}`);
  return { code, output, writes: journal.map(({ method, path }) => `${method} ${path.split('/')[2]}`) };
}
const everyRequest: Entry[] = [];

const ageRating = () => of('ageRatingDeclarations', { appInfo: of('appInfos').at(-1)!.id })[0];
/** The version is as the files say, by the stand-in's own records. */
function filled(except: string[] = []) {
  const version = versionNamed('1.1')!;
  assert.equal(of('appStoreVersions').length, 2, 'one new version');
  assert.equal(version.attributes.releaseType, 'AFTER_APPROVAL');
  assert.equal(of('appStoreVersionPhasedReleases', { appStoreVersion: version.id }).length, 0, 'no phased release');
  assert.equal(version.attributes.appVersionState, 'PREPARE_FOR_SUBMISSION', 'not submitted');
  const info = of('appInfos').at(-1)!;
  const pages = of('appStoreVersionLocalizations', { appStoreVersion: version.id });
  const infos = of('appInfoLocalizations', { appInfo: info.id });
  assert.deepEqual(ageRating().attributes, { gambling: false, sharedLocation: false, datingAndRelationships: false, kidsAgeBand: null }, 'the two answers and no other');
  assert.deepEqual(pages.map((p) => p.attributes.locale).sort(), LANGUAGES);
  assert.deepEqual(infos.map((p) => p.attributes.locale).filter((l) => !except.includes(String(l))).sort(), LANGUAGES.filter((l) => !except.includes(l)));
  for (const language of LANGUAGES) {
    const page = pages.find((p) => p.attributes.locale === language)!;
    assert.deepEqual(page.attributes, { ...texts(language), description: file(language, 'description'), whatsNew: file(language, 'release_notes') }, language);
    if (!except.includes(language)) assert.deepEqual(infos.find((p) => p.attributes.locale === language)!.attributes, about(language), language);
    const placed = order.map((id) => db.get(id)!).filter((p) => p.links.appStoreVersionLocalization === page.id);
    assert.equal(placed.length, DEVICES.length * 6, `${language}: its screenshots and no other`);
    for (const { folder } of DEVICES) {
      const there = placed.filter((p) => p.attributes.placementGroup === GROUPS[folder][0]).map((p) => Buffer.concat([...uploads.get(p.links.image)!].sort(([a], [b]) => a - b).map(([, part]) => part)));
      there.forEach((bytes, i) => assert.ok(bytes.equals(readFileSync(join(PICTURES, language, folder, `0${i + 1}.png`))), `${language} ${folder} ${i + 1}`));
    }
  }
  const detail = of('appStoreReviewDetails', { appStoreVersion: version.id })[0].attributes;
  const { notes, ...rest } = detail;
  assert.deepEqual(rest, PRIVATE, 'the review account and the contact are as they were');
  assert.equal(notes, readFileSync(join(ROOT, 'docs/app-store/review-notes.txt'), 'utf8').trim().replace('<動画のリンク>', VIDEO));
}
const page = (language: string) => of('appStoreVersionLocalizations', { appStoreVersion: versionNamed('1.1')!.id }).find((p) => p.attributes.locale === language)!;
const say = (text: string) => console.log(`ok  ${text}`);

start();
const released = picture('1.0');
let result = await run();
assert.equal(result.code, 0, result.output);
assert.deepEqual(result.writes, []);
for (const language of LANGUAGES) assert.match(result.output, new RegExp(`^  ${language} `, 'm'));
assert.match(result.output, /make version 1\.1/);
assert.match(result.output, /IPHONE_DYNAMIC_ISLAND_LARGE_PROFILE/);
say('a dry run tells every language’s changes and writes nothing');

assert.notEqual((await run(['--submit'])).code, 0);
assert.notEqual((await run(['--apply'], { env: { APP_REVIEW_VIDEO_URL: '' } })).code, 0);
assert.match((await run(['--apply', '--version', '0.9'])).output, /older/);
assert.match((await run(['--apply', '--images', join(TEMP, 'none')])).output, /no images/);
assert.match((await run(['--apply'], { env: { ASC_ISSUER_ID: 'not-the-issuer' } })).output, /not accepted/);
assert.equal(of('appStoreVersions').length, 1);
say('there is no --submit; without the video’s link, with an older version, without the images or with a wrong key nothing starts');

// Killed as a write is carried out, before its answer: at the version, a text, a half and a whole image, a placement.
trouble.set(502, 2).set(429, 2);
let stops = 0;
for (const killAt of [1, 2, 9, 40, 41, 190, 260, 7, 60, 3, 90, 120, 5]) {
  result = await run(['--apply'], { killAt });
  if (result.code !== null) break;
  stops++;
  everyRequest.push(...journal);
}
assert.ok(stops >= 9, `stopped ${stops} times`);
lost = 'appAssetLibraryPlacements';
page('zh-Hant').attributes.keywords = 'changed by hand';
db.delete(order.splice(order.findIndex((id) => db.get(id)!.links.appStoreVersionLocalization === page('zh-Hant').id), 1)[0]);
result = await run(['--apply']);
assert.equal(result.code, 1);
assert.match(result.output, /Stopped: POST .* 503 .*Run the same command again/, 'a write that may or may not be there is not sent twice');
result = await run(['--apply']);
everyRequest.push(...journal);
assert.equal(result.code, 1, 'the build is missing');
assert.match(result.output, /DIFFERS {2}build +1\.1 \(8\) is not uploaded yet/);
filled();
const mine = of('appAssetLibraryImages').filter((image) => /-[0-9a-f]{20}\.png$/.test(String(image.attributes.fileName)));
assert.equal(mine.length, COUNT, 'every image once');
assert.ok(mine.every((image) => image.attributes.state === 'PREPARE_FOR_SUBMISSION'));
say(`killed ${stops} times and run again, all of ${LANGUAGES.length} languages and ${COUNT} images is there once, in order`);

const build = add('builds', { version: '8', processingState: 'PROCESSING', expired: false, buildAudienceType: 'APP_STORE_ELIGIBLE', usesNonExemptEncryption: false }, { of: '1.1' });
result = await run(['--apply']);
assert.deepEqual([result.code, result.writes], [1, []]);
build.attributes.processingState = 'VALID';
result = await run(['--apply']);
everyRequest.push(...journal);
assert.equal(result.code, 0, result.output);
assert.deepEqual(result.writes, ['PATCH appStoreVersions']);
assert.equal(versionNamed('1.1')!.links.build, build.id);
for (const language of LANGUAGES) assert.match(result.output, new RegExp(`^${language}$`, 'm'));
assert.ok(!result.output.includes('DIFFERS'));
result = await run(['--apply']);
assert.deepEqual([result.code, result.writes], [0, []]);
say('the build is chosen once it is processed, and a run after that writes nothing');

page('ja').attributes.whatsNew = 'Of the release before';
result = await run(['--apply', '--no-images', '--no-notes']);
assert.deepEqual([result.code, result.writes], [0, ['PATCH appStoreVersionLocalizations']]);
assert.deepEqual(Object.keys(journal[0].body!.data.attributes!), ['whatsNew']);
filled();
say('one new text is one request');

ageRating().attributes.aNewQuestion = null;
result = await run(['--apply']);
assert.deepEqual([result.code, result.writes], [1, []]);
assert.match(result.output, /DIFFERS {2}age rating +aNewQuestion not answered/);
delete ageRating().attributes.aNewQuestion;
say('a question of the age rating that Apple has added is told, not answered');

const inGroup = (language: string) => order.filter((id) => db.get(id)!.links.appStoreVersionLocalization === page(language).id && db.get(id)!.attributes.placementGroup === GROUPS['ipad-13'][0]);
const [first, ...others] = inGroup('th');
order = [...order.filter((id) => id !== first), first];
result = await run(['--apply']);
assert.deepEqual([result.code, result.writes], [0, ['POST appAssetLibraryPlacementOrderingRequests']]);
const byHand = add('appAssetLibraryImages', { fileName: '01.png', fileSize: 5, category: 'APP_SCREENSHOTS_AND_PREVIEWS', state: 'PREPARE_FOR_SUBMISSION' });
db.get(others[2])!.links.image = byHand.id;
result = await run(['--apply']);
everyRequest.push(...journal);
assert.deepEqual([result.code, result.writes], [0, ['DELETE appAssetLibraryPlacements', 'POST appAssetLibraryPlacements', 'POST appAssetLibraryPlacementOrderingRequests']]);
filled();
say('screenshots out of order, or one put there by hand, are put right with no upload');

versionNamed('1.1')!.attributes.appVersionState = 'READY_FOR_REVIEW';
of('appInfos').at(-1)!.attributes.state = 'READY_FOR_REVIEW';
result = await run();
assert.equal(result.code, 0);
assert.match(result.output, /Everything of 1\.1 \(8\) is as in the files/, 'compared with its own app information, not that of 1.0');
versionNamed('1.1')!.attributes.appVersionState = 'WAITING_FOR_REVIEW';
of('appInfos').at(-1)!.attributes.state = 'WAITING_FOR_REVIEW';
page('ja').attributes.whatsNew = 'Something else';
result = await run(['--apply']);
assert.deepEqual([result.code, result.writes], [1, []]);
assert.match(result.output, /WAITING_FOR_REVIEW/);
result = await run();
assert.equal(result.code, 0);
assert.match(result.output, /cannot be made now/);
say('a version in review is compared but not written to');
assert.deepEqual(picture('1.0'), released);

start();
nameTaken = 'vi';
badPicture = 'th-ipad-13-02';
result = await run(['--apply']);
assert.equal(result.code, 1);
assert.match(result.output, /Apple refused th-ipad-13-02.*IMAGE_BAD/);
assert.ok(!journal.some(({ path }) => path.includes('Placement')), 'the page’s screenshots are as they were');
badPicture = '';
result = await run(['--apply', '--build', '8']);
assert.equal(result.code, 1);
assert.match(result.output, /vi +add the language to the app information: NOT DONE \(409 REFUSED: the name is taken; \(hidden\)\)/);
filled(['vi']);
say('a refused image stops before the page’s screenshots; a taken name stops that language’s name alone, and both are told');

// Started anew, so with other ids.
const contents = (items: Record_[]) => items.map(({ type, attributes }) => ({ type, attributes }));
assert.deepEqual(contents(picture('1.0')), contents(released));
assert.ok(everyRequest.every(({ path }) => !/ubmission|price|availab|territor/i.test(path)));
say('version 1.0, the review account and the contact are as they were');
if (process.argv.includes('--journal')) writeFileSync(process.argv.at(-1)!, JSON.stringify(everyRequest));
server.close();
console.log(`verify-app-store-connect: ok (${runs} runs)`);
