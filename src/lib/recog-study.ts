// Study only (branch gactocat/recog-colour, never for main): how Recog looks
// on every screen, today's way or A, and how a solve's share is drawn beside
// "Recog 32%" (1 to 4), switched on the screen (components/RecogStudySwitch.tsx)
// and drawn by the study's block in globals.css from
// <html data-recog data-recog-key data-recog-share>.
//
// The switch shows on Vercel's previews, and elsewhere once a page was opened
// with ?recog=now|a (?share=1..4, ?key=0|1 and ?samples=1 the same way); without it the
// app is as on main. `samples` shows what only a developer sees on the
// website, for a preview, which has no accounts: made-up cube solves
// (recog-study-solves.json, scripts/evaluation-solves.mjs's), the developer
// cube and the component catalog.
export type RecogWay = 'now' | 'a';
export type ShareWay = '1' | '2' | '3' | '4';
export interface RecogStudy { shown: boolean; way: RecogWay; share: ShareWay; mark: boolean; samples: boolean }

const KEY = 'cfop-study:recog:2';
/** What a build starts with: the checks run on each way. */
const FIRST = (process.env.NEXT_PUBLIC_RECOG_WAY ?? 'a') as RecogWay;
const FIRST_SHARE = (process.env.NEXT_PUBLIC_RECOG_SHARE ?? '3') as ShareWay;
const SERVER: RecogStudy = { shown: false, way: FIRST, share: FIRST_SHARE, mark: true, samples: false };

/** In <head>, before the first paint: the choice kept, or asked for in the URL. */
export const RECOG_STUDY_SCRIPT = `(function(){var s=${JSON.stringify(SERVER)};try{Object.assign(s,JSON.parse(localStorage.getItem('${KEY}')||'{}'));
var q=new URLSearchParams(location.search),w=q.get('recog');if(/\\.vercel\\.app$/.test(location.hostname))s.shown=true;
if(w==='now'||w==='a'){s.way=w;s.shown=true}if(/^[1-4]$/.test(q.get('share')||''))s.share=q.get('share');if(q.has('key'))s.mark=q.get('key')==='1';if(q.has('samples'))s.samples=q.get('samples')==='1';
if(s.shown)localStorage.setItem('${KEY}',JSON.stringify(s))}catch(e){}
window.__recogStudy=s;var d=document.documentElement;d.dataset.recog=s.way;d.dataset.recogKey=s.mark?'on':'off';d.dataset.recogShare=s.way==='now'?'4':s.share})()`;

let state: RecogStudy | null = null;
const listeners = new Set<() => void>();
export function getRecogStudy(): RecogStudy {
  if (typeof window === 'undefined') return SERVER;
  return state ??= (window as Window & { __recogStudy?: RecogStudy }).__recogStudy ?? SERVER;
}
export const getRecogStudyServer = () => SERVER;
export function subscribeRecogStudy(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
export function setRecogStudy(change: Partial<RecogStudy>) {
  state = { ...getRecogStudy(), ...change };
  try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* kept for this page */ }
  document.documentElement.dataset.recog = state.way;
  document.documentElement.dataset.recogKey = state.mark ? 'on' : 'off';
  // Today's way has today's ring.
  document.documentElement.dataset.recogShare = state.way === 'now' ? '4' : state.share;
  listeners.forEach((listener) => listener());
}
