// Fills in a version's App Store page through the App Store Connect API, from
// the files here. Run with Node 24 (docs/app-store/app-store-connect.md):
//   npm run store:connect                 what would change; nothing is changed
//   npm run store:connect -- --apply      change it, then read it all back
//     --version <v> --build <n>           instead of the Xcode project's
//     --images <folder>                   instead of the promotional images' folder
//     --no-images, --no-notes             leave the screenshots or the review notes as they are
//
// Everything is a comparison of what is there with the files, so a release that
// changes one text is one short run, and a run that stopped is run again: it
// does what is left. An image is known by its checksum, which its file name in
// the asset library carries.
//
// It never submits for review, and writes to nothing but the version named
// (WRITES and `ours`): not to a released version, prices, availability, the
// review account or the contact, and it deletes no language.
//
// Field names, limits and the order of calls: Apple's OpenAPI specification
// 4.6.1 and the App Asset Library's articles, read on December 29, 2026.
import { execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { DEVICES } from './store-promo-layout.mts';

const APP = '6814041928';
const BUNDLE = 'com.gactocat.cfoptrainer';
const ROOT = join(import.meta.dirname, '..');
const METADATA = join(ROOT, 'docs/app-store/metadata');
const NOTES = join(ROOT, 'docs/app-store/review-notes.txt');
const VIDEO = '<動画のリンク>';
const NOTES_BYTES = 4000;

/** The API's field and the file it comes from. */
const VERSION_TEXTS = { description: 'description', keywords: 'keywords', promotionalText: 'promotional_text', whatsNew: 'release_notes', supportUrl: 'support_url' } as const;
const APP_TEXTS = { name: 'name', subtitle: 'subtitle', privacyPolicyUrl: 'privacy_url' } as const;
/** Answers to the age rating's questions of November 2026, which Apple asks for with every update: the app reads no location and brings no people together. The others were answered by hand and stay. */
const AGE_ANSWERS = { sharedLocation: false, datingAndRelationships: false };
/** Empty where they do not apply: an app for kids, one rated in Korea, a page about the rating. */
const AGE_OPTIONAL = ['kidsAgeBand', 'gracRatingClassificationNumber', 'developerAgeRatingInfoUrl'];
/** Our devices' folders and Apple's class of display; the group that takes the size is looked up in Apple's reference data. */
const DISPLAYS: Record<string, string> = { 'iphone-63': 'IPHONE_DYNAMIC_ISLAND_MEDIUM_DISPLAY', 'iphone-duo-inner': 'IPHONE_DUO', 'ipad-13': 'IPAD_13_DISPLAY' };
/** The states in which App Store Connect lets a version and its app information be edited. */
const EDITABLE = ['PREPARE_FOR_SUBMISSION', 'DEVELOPER_REJECTED', 'REJECTED', 'METADATA_REJECTED', 'INVALID_BINARY'];
/** An image in one of these is not, or no longer, fit to be placed. Not a list of the fit ones: Apple returns states its specification lacks. */
const UNFIT = ['AWAITING_UPLOAD', 'FAILED', 'REJECTED', 'ARCHIVED'];

/** A reason to stop at once. */
class Stop extends Error {}
/** An answer that refuses one thing; the rest can go on. */
class ApiError extends Error {
  readonly status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

// --- Words that are never printed, whatever an answer or an error repeats
const secrets: string[] = [];
const hide = (text: string) => secrets.reduce((shown, secret) => shown.replaceAll(secret, '(hidden)'), text);
const say = (text = '') => console.log(hide(text));

process.on('uncaughtException', (error) => {
  console.error(hide(error instanceof Stop || error instanceof ApiError || (error as { code?: string }).code?.startsWith('ERR_PARSE_ARGS') ? `Stopped: ${error.message}` : String(error.stack)));
  process.exit(1);
});

const { values: options } = parseArgs({
  options: { apply: { type: 'boolean' }, version: { type: 'string' }, build: { type: 'string' }, images: { type: 'string' }, 'no-images': { type: 'boolean' }, 'no-notes': { type: 'boolean' } },
});

// --- The API
const API = process.env.ASC_API_URL ?? 'https://api.appstoreconnect.apple.com';
const LOCAL = /^http:\/\/127\.0\.0\.1:\d+$/.test(API);
if (!LOCAL && API !== 'https://api.appstoreconnect.apple.com') throw new Stop('ASC_API_URL is for the stand-in of the checks alone');
/** Waits are shorter against the stand-in. */
const pause = (seconds: number) => new Promise((done) => setTimeout(done, seconds * (LOCAL ? 5 : 1000)));

function readKey() {
  const { ASC_KEY_ID: id, ASC_ISSUER_ID: issuer, ASC_KEY_PATH: path } = process.env;
  if (!id || !issuer) throw new Stop('ASC_KEY_ID and ASC_ISSUER_ID are not set: docs/app-store/app-store-connect.md, The key');
  const file = path || join(homedir(), '.appstoreconnect/private_keys', `AuthKey_${id}.p8`);
  secrets.push(issuer, id);
  if (!existsSync(file)) throw new Stop('the key’s .p8 file is not there (ASC_KEY_PATH, or ~/.appstoreconnect/private_keys)');
  return { id, issuer, key: createPrivateKey(readFileSync(file)) };
}
const { id: keyId, issuer, key } = readKey();
let token = '';
let tokenEnds = 0;
/** A token lives 20 minutes at most, so a long upload needs several. */
function bearer() {
  const now = Math.floor(Date.now() / 1000);
  if (now > tokenEnds - 120) {
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const text = `${part({ alg: 'ES256', kid: keyId, typ: 'JWT' })}.${part({ iss: issuer, iat: now, exp: now + 900, aud: 'appstoreconnect-v1' })}`;
    token = `${text}.${sign('sha256', Buffer.from(text), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
    tokenEnds = now + 900;
    secrets.push(token);
  }
  return `Bearer ${token}`;
}

type Link = { type: string; id: string };
type Item = Link & { attributes: Record<string, unknown>; relationships?: Record<string, { data?: Link | Link[] | null }> };
type Answer = { data: Item | Item[] | null; included?: Item[]; links?: { next?: string } };

/** All this script may ever write; submitting for review, prices, availability and deleting a language are not among it. */
const WRITES: [string, RegExp][] = [
  ['POST', /^\/v1\/(appStoreVersions|appStoreVersionLocalizations|appInfoLocalizations|appAssetLibraryImages|appAssetLibraryPlacements|appAssetLibraryPlacementOrderingRequests)$/],
  ['PATCH', /^\/v1\/(appStoreVersions|appStoreVersionLocalizations|appInfoLocalizations|ageRatingDeclarations|appStoreReviewDetails|appAssetLibraryImages)\/[^/]+$/],
  ['PATCH', /^\/v1\/appStoreVersions\/[^/]+\/relationships\/build$/],
  ['DELETE', /^\/v1\/(appAssetLibraryImages|appAssetLibraryPlacements|appStoreVersionPhasedReleases)\/[^/]+$/],
];
/** What may be written to: the version named, once it is seen to be editable, what belongs to it, and our own images. */
const ours = new Set<string>();
const own = <T extends { id: string }>(item: T) => { ours.add(item.id); return item; };

async function call(method: string, path: string, data?: object): Promise<Answer> {
  if (!path.startsWith('/v1/')) throw new Stop(`not the API's path: ${path}`);
  if (method !== 'GET') {
    if (!options.apply) throw new Stop(`${method} in a run that changes nothing`);
    if (!WRITES.some(([m, pattern]) => m === method && pattern.test(path))) throw new Stop(`${method} ${path} is not allowed`);
    const targets = [path.split('/')[3], ...Object.values((data as Partial<Item>)?.relationships ?? {}).flatMap(({ data: links }) => links ?? []).filter(({ type }) => !['apps', 'appAssetLibraries'].includes(type)).map(({ id }) => id)];
    const other = targets.find((id) => id && !ours.has(id));
    if (other) throw new Stop(`${method} ${path} would change something that is not this version's`);
  }
  for (let turn = 1; ; turn++) {
    let status = 0;
    let fault = 'no answer';
    try {
      const response = await fetch(API + path, { method, redirect: 'error', signal: AbortSignal.timeout(60_000), headers: { authorization: bearer(), ...(data && { 'content-type': 'application/json' }) }, ...(data && { body: JSON.stringify({ data }) }) });
      const text = await response.text();
      // Hourly for all requests, and by the minute for some.
      if (/user-minute-rem:[0-3];/.test(response.headers.get('x-rate-limit') ?? '')) await pause(20);
      if (response.ok) return text ? (JSON.parse(text) as Answer) : { data: null };
      status = response.status;
      let errors: { code?: string; title?: string; detail?: string }[] = [];
      try { errors = (JSON.parse(text) as { errors?: typeof errors }).errors ?? []; } catch { /* a page of a server in between */ }
      fault = errors.map((e) => `${e.code}: ${e.detail ?? e.title}`).join('; ') || 'no reason given';
    } catch (error) {
      if (error instanceof SyntaxError) throw new Stop(`${method} ${path}: not JSON`);
    }
    if (status === 401) throw new Stop(`the key is not accepted (401 ${fault})`);
    if (status === 403) throw new Stop(`the key may not do this (${method} ${path}, 403 ${fault}); it needs the role App Manager`);
    // A POST with no answer may have been carried out: reading again tells, so the run stops there.
    const again = status === 429 || ((status === 0 || status >= 500) && method !== 'POST');
    if (method === 'DELETE' && turn > 1 && status === 404) return { data: null };
    if (again && turn < 5) { await pause(status === 429 ? 20 * turn : 2 ** turn); continue; }
    if (status === 429 || status === 0 || status >= 500) throw new Stop(`${method} ${path}: ${status || ''} ${fault}. Run the same command again${status === 429 ? ' in an hour' : ''}; it does what is left`);
    throw new ApiError(status, `${status} ${fault}${method === 'GET' ? ` (GET ${path.split('?')[0]})` : ''}`);
  }
}
const query = (path: string, asked: Record<string, string> = {}) => `${path}?${new URLSearchParams(asked)}`;
async function list(path: string, asked: Record<string, string> = {}): Promise<{ items: Item[]; included: Item[] }> {
  const items: Item[] = [];
  const included: Item[] = [];
  let next: string | undefined = query(path, { limit: '200', ...asked });
  while (next) {
    const answer: Answer = await call('GET', next);
    items.push(...(answer.data as Item[]));
    included.push(...(answer.included ?? []));
    next = answer.links?.next?.replace(API, '');
  }
  return { items, included };
}
/** A related item, or null where there is none. */
async function one(path: string, asked: Record<string, string> = {}): Promise<Item | null> {
  try { return (await call('GET', query(path, asked))).data as Item | null; } catch (error) { if (error instanceof ApiError && error.status === 404) return null; throw error; }
}

// --- The files
const project = readFileSync(join(ROOT, 'ios/App/App.xcodeproj/project.pbxproj'), 'utf8');
function setting(name: string) {
  const found = new Set([...project.matchAll(new RegExp(`${name} = ([\\d.]+);`, 'g'))].map((m) => m[1]));
  if (found.size !== 1) throw new Stop(`the Xcode project has ${found.size} values for ${name}`);
  return [...found][0];
}
const VERSION = options.version ?? setting('MARKETING_VERSION');
const BUILD = options.build ?? setting('CURRENT_PROJECT_VERSION');
if (!/^\d+(\.\d+){1,2}$/.test(VERSION) || !/^\d+(\.\d+)*$/.test(BUILD)) throw new Stop(`not a version and a build: ${VERSION} (${BUILD})`);
const LANGUAGES = readdirSync(METADATA).filter((name) => !name.startsWith('.')).sort();
const text = (language: string, name: string) => readFileSync(join(METADATA, language, `${name}.txt`), 'utf8').trim();

type Picture = { file: string; bytes: number; sum: string; name: string };
const FOLDER = resolve(options.images ?? join(homedir(), 'Library/Caches/cfop-trainer-private/store-promo/final'));
const HEAD = '\x89PNG\r\n\x1a\n';
/** By language and device, in the order they are shown. */
const pictures = new Map<string, Picture[]>();
if (!options['no-images']) {
  if (!existsSync(FOLDER)) throw new Stop(`no images in ${FOLDER}: --images <folder>, or --no-images to leave them as they are`);
  for (const language of LANGUAGES) for (const { folder, width, height } of DEVICES) {
    const from = join(FOLDER, language, folder);
    const names = existsSync(from) ? readdirSync(from).filter((name) => name.endsWith('.png')).sort() : [];
    if (!names.length || names.some((name, i) => name !== `${String(i + 1).padStart(2, '0')}.png`)) throw new Stop(`${language}/${folder}: not 01.png, 02.png and so on, but ${names.join(' ') || 'nothing'}`);
    pictures.set(`${language} ${folder}`, names.map((name) => {
      const file = join(from, name);
      const data = readFileSync(file);
      // Colour type 2 or 3: no alpha channel, which Apple refuses.
      if (data.toString('latin1', 0, 8) !== HEAD || data.readUInt32BE(16) !== width || data.readUInt32BE(20) !== height || ![2, 3].includes(data[25])) throw new Stop(`${language}/${folder}/${name} is not a PNG of ${width} x ${height} without alpha`);
      const sum = createHash('sha256').update(data).digest('hex').slice(0, 20);
      return { file, bytes: data.length, sum, name: `${language}-${folder}-${name.slice(0, 2)}-${sum}.png` };
    }));
  }
}
const sumOf = (image: Item | undefined) => /-([0-9a-f]{20})\.png$/.exec(String(image?.attributes.fileName))?.[1];

let notes: string | null = null;
let noVideo = false;
if (!options['no-notes']) {
  const template = readFileSync(NOTES, 'utf8').trim();
  const video = process.env.APP_REVIEW_VIDEO_URL?.trim();
  if (template.split(VIDEO).length !== 2 || !template.split('\n')[0].includes(VIDEO)) throw new Stop(`review-notes.txt does not have ${VIDEO} once, in line 1`);
  if (video) {
    secrets.push(video);
    if (!/^https:\/\/\S+$/.test(video)) throw new Stop('APP_REVIEW_VIDEO_URL is not an https address');
    notes = template.replace(VIDEO, () => video);
    if (Buffer.byteLength(notes) > NOTES_BYTES) throw new Stop(`the review notes take ${Buffer.byteLength(notes)} bytes of ${NOTES_BYTES}`);
  } else noVideo = true;
}
if (noVideo && options.apply) throw new Stop('APP_REVIEW_VIDEO_URL is not set, so the review notes cannot be written: set it, or leave them with --no-notes');
try { execFileSync(process.execPath, [join(ROOT, 'scripts/verify-store-listing.mts')], { stdio: 'pipe' }); } catch (error) { throw new Stop(`the listing's texts: ${String((error as { stderr?: Buffer }).stderr).trim()}`); }

// --- What is there, compared with the files. Each part says what it found (a
// row for the table) and what it would change.
type Change = { at: string; what: string; run: () => Promise<unknown> };
type Row = { at: string; what: string; there: string; same: boolean };
type Look = { changes: Change[]; rows: Row[] };
const WHOLE = 'version';
/** For what this cannot change: it stays in the table as different. */
const wait = async () => { throw new ApiError(0, 'not for this script'); };

/** The version named, or while it is not there the newest one, which App Store Connect copies into it. */
let version: Item | null = null;
let before: Item | null = null;
let info: Item | null = null;
let locked = '';

async function lookVersion(): Promise<Look> {
  if (!before && !version) {
    const app = await one(`/v1/apps/${APP}`, { 'fields[apps]': 'bundleId' });
    if (app?.attributes.bundleId !== BUNDLE) throw new Stop(`app ${APP} is not ${BUNDLE}`);
  }
  const { items } = await list(`/v1/apps/${APP}/appStoreVersions`, { 'filter[platform]': 'IOS', 'fields[appStoreVersions]': 'versionString,appVersionState,releaseType,copyright,createdDate' });
  const state = (item: Item) => String(item.attributes.appVersionState);
  version = items.find((v) => v.attributes.versionString === VERSION) ?? version;
  before = items.filter((v) => v !== version).sort((a, b) => Date.parse(String(b.attributes.createdDate)) - Date.parse(String(a.attributes.createdDate)))[0] ?? null;
  const open = items.find((v) => v !== version && !['READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_VERSION'].includes(state(v)));
  if (!version && open) throw new Stop(`there is a version ${open.attributes.versionString} not released yet (${state(open)}), and App Store Connect takes one at a time`);
  if (version) {
    locked = EDITABLE.includes(state(version)) ? '' : state(version);
    if (!locked) own(version);
    if (options.apply && locked) throw new Stop(`${VERSION} is ${locked}, so nothing of it can be changed`);
  } else {
    if (!before) throw new Stop('the app has no version to go on from');
    const numbers = (v: string) => v.split('.').map(Number);
    const [a, b] = [numbers(VERSION), numbers(String(before.attributes.versionString))];
    if ([0, 1, 2].map((i) => (a[i] ?? 0) - (b[i] ?? 0)).find(Boolean)! < 0) throw new Stop(`${VERSION} is older than ${before.attributes.versionString}`);
  }
  const { items: infos } = await list(`/v1/apps/${APP}/appInfos`, { 'fields[appInfos]': 'state' });
  const editable = infos.find((i) => EDITABLE.includes(String(i.attributes.state)));
  // In review it is not editable, but still the one to compare with; the released version's is of use only before there is another.
  info = editable ?? infos.find((i) => !['READY_FOR_DISTRIBUTION', 'REPLACED_WITH_NEW_INFO'].includes(String(i.attributes.state))) ?? infos[0] ?? null;
  if (editable && version && !locked) own(editable);
  return {
    rows: [{ at: WHOLE, what: 'version', there: version ? `${VERSION}, ${state(version)}` : 'not there', same: Boolean(version) }],
    changes: version ? [] : [{ at: WHOLE, what: `make version ${VERSION}, which starts as a copy of ${before!.attributes.versionString}`, run: create }],
  };
}
async function create() {
  const { copyright } = before!.attributes;
  const made = await call('POST', '/v1/appStoreVersions', { type: 'appStoreVersions', attributes: { platform: 'IOS', versionString: VERSION, releaseType: 'AFTER_APPROVAL', ...(copyright ? { copyright } : {}) }, relationships: { app: { data: { type: 'apps', id: APP } } } });
  version = own(made.data as Item);
  // Its app information, which can be edited, comes with it.
  for (let turn = 0; turn < 24; turn++) {
    await lookVersion();
    if (info && ours.has(info.id)) return;
    await pause(5);
  }
  throw new Stop('the version is made, but there is no app information to edit yet: run the same command again');
}

const plain = (value: unknown) => String(value ?? '').replace(/\r\n/g, '\n').trim();
const short = (value: string) => value.replace(/\s+/g, ' ');
/** What differs, in full where it is short. */
function difference(field: string, there: string, file: string) {
  if (file.length <= 200 && there.length <= 200) return `${field}: ${there ? `“${short(there)}” → ` : ''}“${short(file)}”`;
  const lines = there.split('\n');
  return `${field}: ${[...file].length} characters, ${there ? `was ${[...there].length}; ${file.split('\n').filter((line) => !lines.includes(line)).length} lines new or changed` : 'was empty'}`;
}
async function lookTexts(type: 'appStoreVersionLocalizations' | 'appInfoLocalizations', parent: { type: string; name: string; id: string; mine: boolean }, fields: Record<string, string>): Promise<Look> {
  const { items } = await list(`/v1/${parent.type}/${parent.id}/${type}`, { [`fields[${type}]`]: ['locale', ...Object.keys(fields)].join(',') });
  if (parent.mine) items.forEach(own);
  const look: Look = { changes: [], rows: [] };
  for (const at of LANGUAGES) {
    const there = items.find((item) => item.attributes.locale === at);
    // A new version has no What's New, whatever the one it is copied from says.
    const value = (field: string) => (field === 'whatsNew' && !version ? '' : plain(there?.attributes[field]));
    const wrong = Object.entries(fields).filter(([field, file]) => value(field) !== text(at, file));
    for (const [field, file] of Object.entries(fields)) look.rows.push({ at, what: field, there: value(field) ? `${[...value(field)].length} characters${field.endsWith('Url') ? `, ${value(field)}` : ''}` : there ? 'empty' : 'no such language', same: value(field) === text(at, file) });
    if (!wrong.length) continue;
    const attributes = Object.fromEntries(wrong.map(([field, file]) => [field, text(at, file)]));
    look.changes.push({
      at,
      what: `${there ? '' : `add the language to the ${type.startsWith('appInfo') ? 'app information' : 'version'}\n`}${wrong.map(([field, file]) => difference(field, value(field), text(at, file))).join('\n')}`,
      run: () => (there
        ? call('PATCH', `/v1/${type}/${there.id}`, { type, id: there.id, attributes })
        : call('POST', `/v1/${type}`, { type, attributes: { locale: at, ...attributes }, relationships: { [parent.name]: { data: { type: parent.type, id: parent.id } } } })),
    });
  }
  for (const { attributes } of items) if (!LANGUAGES.includes(String(attributes.locale))) look.rows.push({ at: String(attributes.locale), what: type, there: 'has no folder in metadata; left as it is', same: true });
  return look;
}
const lookVersionTexts = () => lookTexts('appStoreVersionLocalizations', { type: 'appStoreVersions', name: 'appStoreVersion', id: (version ?? before)!.id, mine: Boolean(version) && !locked }, VERSION_TEXTS);
const lookAppTexts = () => lookTexts('appInfoLocalizations', { type: 'appInfos', name: 'appInfo', id: info!.id, mine: ours.has(info!.id) }, APP_TEXTS);

async function lookAge(): Promise<Look> {
  const type = 'ageRatingDeclarations';
  const there = await one(`/v1/appInfos/${info!.id}/ageRatingDeclaration`);
  if (!there) return { rows: [{ at: WHOLE, what: 'age rating', there: 'not there', same: false }], changes: [{ at: WHOLE, what: 'age rating: not there', run: wait }] };
  if (ours.has(info!.id)) own(there);
  const wrong = Object.entries(AGE_ANSWERS).filter(([name, answer]) => there.attributes[name] !== answer);
  // A question Apple has added since: answered by hand, then here if it is to be kept.
  const open = Object.entries(there.attributes).filter(([name, answer]) => answer === null && !(name in AGE_ANSWERS) && !AGE_OPTIONAL.includes(name)).map(([name]) => name);
  const look: Look = { changes: [], rows: [{ at: WHOLE, what: 'age rating', there: [...wrong, ...open.map((name) => [name])].map(([name]) => `${name} ${there.attributes[String(name)] ?? 'not answered'}`).join(', ') || 'every question answered', same: !wrong.length && !open.length }] };
  if (wrong.length) look.changes.push({ at: WHOLE, what: `age rating: answer No to ${wrong.map(([name]) => name).join(', ')}`, run: () => call('PATCH', `/v1/${type}/${there.id}`, { type, id: there.id, attributes: Object.fromEntries(wrong) }) });
  if (open.length) look.changes.push({ at: WHOLE, what: `age rating, to answer by hand: ${open.join(', ')}`, run: wait });
  return look;
}

const megabytes = (bytes: number) => `${(bytes / 1e6).toFixed(1)} MB`;
const IMAGE_FIELDS = { 'fields[appAssetLibraryImages]': 'fileName,fileSize,state,stateDetails,specId,imageAsset' };
let library = '';
const inLibrary = async () => (await list(`/v1/appAssetLibraries/${library}/images`, { 'filter[category]': 'APP_SCREENSHOTS_AND_PREVIEWS', ...IMAGE_FIELDS })).items;
const reason = (item: Item) => ((item.attributes.stateDetails as { code?: string; description?: string }[] | null) ?? []).map((d) => `${d.code} ${d.description}`).join(', ');
/** The images in the library that can be placed, by checksum. */
let ready = new Map<string, Item>();
const all = () => [...pictures.values()].flat();
async function readLibrary() {
  const items = (await inLibrary()).filter((item) => all().some(({ sum }) => sum === sumOf(item)));
  // Of two alike, the one already processed.
  const fit = items.filter((item) => !UNFIT.includes(String(item.attributes.state))).sort((a) => (a.attributes.state === 'UPLOAD_COMPLETE' ? -1 : 1));
  ready = new Map(fit.map((item) => [sumOf(item)!, item]));
  return items;
}

async function lookImages(): Promise<Look> {
  library ||= (await one(`/v1/apps/${APP}/assetLibrary`))?.id ?? '';
  if (!library) throw new Stop('the app has no asset library');
  const items = await readLibrary();
  if (options.apply) items.forEach(own);
  const look: Look = { changes: [], rows: [] };
  const seen = new Set<string>();
  for (const [key, group] of pictures) {
    const [at, device] = key.split(' ');
    const missing = group.filter(({ sum }) => !ready.has(sum) && !seen.has(sum));
    missing.forEach(({ sum }) => seen.add(sum));
    if (!missing.length) continue;
    look.changes.push({
      at,
      what: `${device}: upload ${missing.map(({ file }) => file.slice(-6, -4)).join(' ')} (${megabytes(missing.reduce((sum, { bytes }) => sum + bytes, 0))})`,
      run: async () => {
        for (const picture of missing) {
          // One left half sent by a run that stopped, or refused: Apple asks to start it over.
          for (const old of items.filter((item) => sumOf(item) === picture.sum && ['AWAITING_UPLOAD', 'FAILED'].includes(String(item.attributes.state)))) {
            // One that is placed stays until its placement goes.
            try { await call('DELETE', `/v1/appAssetLibraryImages/${old.id}`); } catch (error) { if (!(error instanceof ApiError && error.status === 409)) throw error; }
          }
          await upload(picture);
        }
      },
    });
  }
  return look;
}
async function upload({ file, bytes, name }: Picture) {
  const type = 'appAssetLibraryImages';
  const { id, attributes } = own((await call('POST', `/v1/${type}`, { type, attributes: { fileName: name, fileSize: bytes, category: 'APP_SCREENSHOTS_AND_PREVIEWS' }, relationships: { assetLibrary: { data: { type: 'appAssetLibraries', id: library } } } })).data as Item);
  const data = readFileSync(file);
  for (const part of attributes.uploadOperations as { method: string; url: string; offset: number; length: number; requestHeaders: { name: string; value: string }[] }[]) {
    if (!LOCAL && !/^https:\/\/[^/]+\.apple\.com\//.test(part.url)) throw new Stop('an upload address that is not Apple’s');
    for (let turn = 1; ; turn++) {
      // The address is signed: no token goes with it, and it is not printed.
      const sent = await fetch(part.url, { method: part.method, redirect: 'error', signal: AbortSignal.timeout(300_000), headers: Object.fromEntries(part.requestHeaders.map((h) => [h.name, h.value])), body: data.subarray(part.offset, part.offset + part.length) }).catch(() => null);
      if (sent?.ok) break;
      if (turn === 4) throw new Stop(`${name}: the upload stopped (${sent?.status ?? 'no answer'}). Run the same command again; it does what is left`);
      await pause(2 ** turn);
    }
  }
  await call('PATCH', `/v1/${type}/${id}`, { type, id, attributes: { uploaded: true } });
}
/** Until Apple has processed all of them, a few seconds to a few minutes; an image it refuses stops the run before the page is touched. */
async function processed() {
  for (let turn = 0; ; turn++) {
    const items = await readLibrary();
    const fit = all().filter(({ sum }) => ready.has(sum) && ready.get(sum)!.attributes.state !== 'UPLOAD_COMPLETE');
    if (fit.length === all().length) return;
    const refused = items.filter((item) => item.attributes.state === 'FAILED' && !fit.some(({ sum }) => sum === sumOf(item)));
    if (refused.length) throw new Stop(`Apple refused ${refused.map((item) => `${item.attributes.fileName} (${reason(item)})`).join(', ')}; the page's screenshots are as they were`);
    if (turn === 80) throw new Stop(`${all().length - fit.length} images are still being processed; the page's screenshots are as they were. Run the same command again later`);
    if (turn % 6 === 0) say(`  waiting for Apple to process ${all().length - fit.length} images`);
    await pause(10);
  }
}

/** The placement group of each device's folder and the specifications it takes, from Apple's reference data as it asks. */
let groups: Map<string, { id: string; specs: string[] }> | null = null;
async function readGroups() {
  type Data = {
    placementProfileGroups: { placementProfileGroupId: string; displayClassId: string; platform: string }[];
    placementTypes: { placementTypeId: string; specMappings: { placementGroupId: string; specs: string[] }[] }[];
    imageSpecs: { specId: string; dimensions: Record<'minWidth' | 'maxWidth' | 'minHeight' | 'maxHeight', number>; maxFileSize: number }[];
    features: { featureId: string; placementPolicies: { placementType: string; groupLimits: { groupIds: string[]; maxCount: number }[] }[] }[];
  };
  // One item, and the only list that takes no limit.
  const { data: found } = await call('GET', query('/v1/appAssetLibraryRefData', { 'fields[appAssetLibraryRefData]': 'features,placementProfileGroups,imageSpecs,placementTypes' }));
  const data = (found as Item[])[0].attributes as unknown as Data;
  const mappings = data.placementTypes.find((t) => t.placementTypeId === 'APP_SCREENSHOT')!.specMappings;
  return new Map(DEVICES.map(({ folder, width, height }) => {
    const takers = data.placementProfileGroups.filter((g) => g.displayClassId === DISPLAYS[folder] && /^(IPHONE|IPAD)_APP_STORE$/.test(g.platform)).flatMap(({ placementProfileGroupId: id }) => {
      const specs = data.imageSpecs.filter(({ specId, dimensions: d }) => mappings.find((m) => m.placementGroupId === id)?.specs.includes(specId) && d.minWidth <= width && width <= d.maxWidth && d.minHeight <= height && height <= d.maxHeight);
      return specs.length ? [{ id, specs }] : [];
    });
    if (takers.length !== 1) throw new Stop(`${takers.length} of Apple's groups take ${folder} (${width} x ${height}): ${takers.map(({ id }) => id).join(' ')}`);
    const [{ id, specs }] = takers;
    const most = data.features.find((f) => f.featureId === 'APP_STORE_VERSIONS')?.placementPolicies.find((p) => p.placementType === 'APP_SCREENSHOT')?.groupLimits.find((l) => l.groupIds.includes(id))?.maxCount ?? 10;
    for (const [key, group] of pictures) if (key.endsWith(` ${folder}`) && (group.length > most || group.some(({ bytes }) => bytes > Math.max(...specs.map((s) => s.maxFileSize))))) throw new Stop(`${key}: Apple takes ${most} images here, each of ${megabytes(specs[0].maxFileSize)} at most`);
    return [folder, { id, specs: specs.map(({ specId }) => specId) }];
  }));
}
async function lookPlacements(): Promise<Look> {
  groups ??= await readGroups();
  const look: Look = { changes: [], rows: [] };
  const { items: pages } = await list(`/v1/appStoreVersions/${(version ?? before)!.id}/appStoreVersionLocalizations`, { 'fields[appStoreVersionLocalizations]': 'locale' });
  await several(LANGUAGES, async (at) => {
    const page = pages.find((item) => item.attributes.locale === at);
    const { items: placed, included } = page ? await list(`/v1/appStoreVersionLocalizations/${page.id}/placements`, { 'filter[placementType]': 'APP_SCREENSHOT', sort: 'placementGroupPosition', include: 'image', 'fields[appAssetLibraryPlacements]': 'placementGroup,state,stateDetails,image', ...IMAGE_FIELDS }) : { items: [], included: [] };
    if (page && ours.has(page.id)) placed.forEach(own);
    const imageOf = (item: Item) => included.find(({ id }) => id === (item.relationships?.image?.data as Link | undefined)?.id);
    for (const { folder, width, height } of DEVICES) {
      const { id: group, specs } = groups!.get(folder)!;
      const want = pictures.get(`${at} ${folder}`)!;
      const there = placed.filter((item) => item.attributes.placementGroup === group);
      const fit = (item: Item) => item.attributes.state !== 'FAILED' && !UNFIT.includes(String(imageOf(item)?.attributes.state));
      const isRight = there.length === want.length && there.every((item, i) => fit(item) && sumOf(imageOf(item)) === want[i].sum);
      const faults = isRight ? there.flatMap((item) => {
        const { specId, imageAsset, fileSize, fileName } = imageOf(item)!.attributes as { specId?: string; imageAsset?: { width: number; height: number }; fileSize: number; fileName: string };
        return fileSize !== want.find(({ sum }) => sum === sumOf(imageOf(item)))!.bytes || (specId && !specs.includes(specId)) || (imageAsset && (imageAsset.width !== width || imageAsset.height !== height)) ? [`${fileName} is not ${width} x ${height}, or not as long as the file`] : [];
      }) : [];
      const states = [...new Set(there.map((item) => `${item.attributes.state}, image ${imageOf(item)?.attributes.state}`))].join('; ');
      look.rows.push({ at, what: folder, there: there.length ? `${there.length} images${isRight ? ' in order' : ''}, ${faults.join(', ') || `${width} x ${height}`}, ${states}` : 'none', same: isRight && !faults.length });
      if (isRight && !faults.length) continue;
      // Those that stay, one for each image wanted; the others go first, as a group takes ten.
      const left = there.filter(fit);
      const stays = want.map(({ sum }) => { const i = left.findIndex((item) => sumOf(imageOf(item)) === sum); return i < 0 ? null : left.splice(i, 1)[0]; });
      const go = there.filter((item) => !stays.includes(item));
      const names = want.filter((_, i) => !stays[i]).map(({ file }) => file.slice(-6, -4));
      look.changes.push({
        at,
        what: faults.join('\n') || `${folder}: ${[go.length && `take away ${go.length} (${go.map((item) => imageOf(item)?.attributes.fileName).join(', ')})`, names.length && `place ${names.join(' ')}`, 'in the order of the files'].filter(Boolean).join(', ')}`,
        run: async () => {
          if (faults.length) return wait();
          for (const item of go) await call('DELETE', `/v1/appAssetLibraryPlacements/${item.id}`);
          const target = { appStoreVersionLocalization: { data: { type: 'appStoreVersionLocalizations', id: page!.id } } };
          const order: Link[] = [];
          for (const [i, { sum }] of want.entries()) {
            const type = 'appAssetLibraryPlacements';
            const image = ready.get(sum);
            const item = stays[i] ?? own((await call('POST', `/v1/${type}`, { type, attributes: { placementType: 'APP_SCREENSHOT', placementGroup: group }, relationships: { image: { data: { type: 'appAssetLibraryImages', id: image!.id } }, ...target } })).data as Item);
            order.push({ type, id: item.id });
          }
          await call('POST', '/v1/appAssetLibraryPlacementOrderingRequests', { type: 'appAssetLibraryPlacementOrderingRequests', attributes: { placementGroup: group }, relationships: { orderedPlacements: { data: order }, ...target } });
        },
      });
    }
    // Those of the release before for other devices: nothing here is made for them.
    const rest = placed.filter((item) => ![...groups!.values()].some(({ id }) => id === item.attributes.placementGroup));
    if (rest.length) {
      look.rows.push({ at, what: 'other devices', there: `${rest.length} images`, same: false });
      look.changes.push({ at, what: `other devices: take away ${rest.length} (${[...new Set(rest.map((item) => item.attributes.placementGroup))].join(', ')})`, run: async () => { for (const item of rest) await call('DELETE', `/v1/appAssetLibraryPlacements/${item.id}`); } });
    }
  });
  return look;
}

async function lookRelease(): Promise<Look> {
  const look: Look = { changes: [], rows: [] };
  const add = (what: string, there: string, same: boolean, change = '', run: Change['run'] = wait) => {
    look.rows.push({ at: WHOLE, what, there, same });
    if (!same) look.changes.push({ at: WHOLE, what: change || `${what}: ${there}`, run });
  };
  const type = 'appStoreVersions';
  const id = version?.id ?? '';
  const now = version ? await one(`/v1/${type}/${id}`, { [`fields[${type}]`]: 'releaseType' }) : null;
  const release = String(now?.attributes.releaseType ?? 'not chosen');
  add('release', release, release === 'AFTER_APPROVAL', 'release: automatically after approval', () => call('PATCH', `/v1/${type}/${id}`, { type, id, attributes: { releaseType: 'AFTER_APPROVAL', earliestReleaseDate: null } }));
  const phased = version && await one(`/v1/${type}/${id}/appStoreVersionPhasedRelease`);
  if (phased && !locked) own(phased);
  add('phased release', phased ? String(phased.attributes.phasedReleaseState) : 'none', !phased, 'phased release: take it away', () => call('DELETE', `/v1/appStoreVersionPhasedReleases/${phased!.id}`));

  const fields = { 'fields[builds]': 'version,processingState,expired,buildAudienceType,usesNonExemptEncryption' };
  const { items: builds } = await list('/v1/builds', { 'filter[app]': APP, 'filter[version]': BUILD, 'filter[preReleaseVersion.version]': VERSION, 'filter[preReleaseVersion.platform]': 'IOS', ...fields });
  const chosen = version && await one(`/v1/${type}/${id}/build`, fields);
  const build = builds.find((b) => b.attributes.processingState === 'VALID') ?? builds[0];
  const a = build?.attributes;
  const fault = !build ? 'not uploaded yet; run this again once it is' : a?.processingState !== 'VALID' ? `${a?.processingState}; run this again once it is VALID` : a.expired ? 'expired' : a.buildAudienceType === 'INTERNAL_ONLY' ? 'for internal testing only' : a.usesNonExemptEncryption === null ? 'the question on encryption is not answered' : '';
  if (build && !fault) ours.add(build.id);
  add('build', fault ? `${VERSION} (${BUILD}) is ${fault}` : chosen ? `${VERSION} (${chosen.attributes.version}) chosen${chosen.id === build.id ? ', VALID' : ''}` : 'none chosen', !fault && chosen?.id === build.id, fault ? `build ${VERSION} (${BUILD}): ${fault}` : `build: choose ${VERSION} (${BUILD})`, fault ? wait : () => call('PATCH', `/v1/${type}/${id}/relationships/build`, { type: 'builds', id: build.id }));

  if (options['no-notes']) return look;
  // The notes alone are asked for, never the review account or the contact beside them.
  const detail = await one(`/v1/${type}/${(version ?? before)!.id}/appStoreReviewDetail`, { 'fields[appStoreReviewDetails]': 'notes' });
  if (detail && version && !locked) own(detail);
  const there = plain(detail?.attributes.notes);
  const size = `${Buffer.byteLength(there)} of ${NOTES_BYTES} bytes`;
  if (noVideo) add('review notes', 'not compared: APP_REVIEW_VIDEO_URL is not set', false);
  else if (!detail) add('review notes', 'there is no review information yet: open the version in App Store Connect, enter the account and the contact, save, and run this again', false);
  else add('review notes', size, there === notes, `review notes: ${Buffer.byteLength(notes!)} of ${NOTES_BYTES} bytes with the video's link in line 1, was ${Buffer.byteLength(there)}; the account and the contact stay`, () => call('PATCH', `/v1/appStoreReviewDetails/${detail.id}`, { type: 'appStoreReviewDetails', id: detail.id, attributes: { notes } }));
  return look;
}

// --- The run
/** At most four at a time. */
async function several<T>(items: T[], work: (item: T) => Promise<unknown>) {
  const queue = [...items];
  await Promise.all([0, 1, 2, 3].map(async () => { for (let item = queue.shift(); item !== undefined; item = queue.shift()) await work(item); }));
}
type Step = { name: string; look: () => Promise<Look>; after?: () => Promise<void> };
const STEPS: Step[] = [
  { name: 'Version', look: lookVersion },
  { name: 'Texts of the version', look: lookVersionTexts },
  { name: 'App information', look: lookAppTexts },
  { name: 'Age rating', look: lookAge },
  ...(options['no-images'] ? [] : [{ name: 'Images in the library', look: lookImages, after: processed }, { name: 'Screenshots on the page', look: lookPlacements }]),
  { name: 'Release, build and review', look: lookRelease },
];
const ordered = <T extends { at: string }>(items: T[]) => [WHOLE, ...LANGUAGES, ...new Set(items.map(({ at }) => at).filter((at) => at !== WHOLE && !LANGUAGES.includes(at)))].flatMap((at) => items.filter((item) => item.at === at));
const print = (changes: Change[]) => { for (const { at, what } of ordered(changes)) what.split('\n').forEach((line, i) => say(`  ${(i ? '' : at).padEnd(9)}${line}`)); };

async function plan() {
  let count = 0;
  for (const { name, look } of STEPS) {
    const { changes } = await look();
    say(`\n${name}${changes.length ? '' : ': as in the files'}`);
    print(changes);
    if (name === 'Version' && !version) say(`  ${VERSION} is not there yet: from here on compared with ${before!.attributes.versionString}, which it starts as a copy of`);
    count += changes.length;
  }
  return count;
}
async function apply() {
  for (const { name, look, after } of STEPS) {
    const { changes } = await look();
    say(`${name}${changes.length ? '' : ': as in the files'}`);
    await several(changes, async ({ at, what, run }) => {
      try {
        await run();
        say(`  ${at.padEnd(9)}${what.split('\n').map((line) => line.split(':')[0]).join(', ')}: done`);
      } catch (error) {
        // One language's name may be taken: the others go on, and reading back shows what is missing.
        if (!(error instanceof ApiError)) throw error;
        say(`  ${at.padEnd(9)}${what.split('\n')[0]}: NOT DONE${error.status ? ` (${error.message})` : ''}`);
      }
    });
    await after?.();
  }
}
async function readBack() {
  // What was just written may take a moment to be read.
  for (let turn = 0; ; turn++) {
    const rows: Row[] = [];
    for (const { look } of STEPS) rows.push(...(await look()).rows);
    const wrong = rows.filter(({ same }) => !same);
    if (wrong.length && turn < 3) { await pause(5); continue; }
    let last = '';
    for (const { at, what, there, same } of ordered(rows)) {
      if (at !== last) say(`\n${at === WHOLE ? `${VERSION} (${BUILD})` : at}`);
      last = at;
      say(`  ${same ? 'ok     ' : 'DIFFERS'}  ${what.padEnd(18)}${there}`);
    }
    return wrong.length;
  }
}

say(`CFOP Trainer ${VERSION} (${BUILD}), ${LANGUAGES.length} languages${options['no-images'] ? '' : `, ${all().length} images (${megabytes(all().reduce((sum, { bytes }) => sum + bytes, 0))}) made ${new Date(Math.max(...all().map(({ file }) => statSync(file).mtimeMs))).toLocaleString('sv')}`}`);
if (!options.apply) {
  const count = await plan();
  say(`\n${count ? `${count} changes; nothing was changed. ${locked ? `${VERSION} is ${locked}, so they cannot be made now.` : 'Make them with --apply.'}` : `Everything of ${VERSION} (${BUILD}) is as in the files.`}`);
} else {
  await apply();
  say('\nRead back from App Store Connect');
  const wrong = await readBack();
  say(wrong ? `\n${wrong} things are not as in the files; what this can do is done by running it again.` : `\nEverything of ${VERSION} (${BUILD}) is as in the files.`);
  process.exitCode = wrong ? 1 : 0;
}
say('By hand, in App Store Connect: App Privacy’s answers, a last look at the page, and submitting it for review.');
