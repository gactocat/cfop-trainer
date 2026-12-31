// The Stats page and the pages under it, prerendered as every page is, so
// what they show of the solver's own goes in the query:
// - /stats, Full Solve's figures. Opened from Full Solve's records it
//   carries from=records, so the header's back leads there, and from Full
//   Solve itself from=solve (else to the top page). ?range=100 or 12: the
//   solves its Stages are of (else all). ?order=time, moves or tps: its card
//   of solves (else the newest), so a step back finds the card as it was left.
// - /stats/oll (and f2l, pll): every case met there, in the same range.
// - /stats/oll/solves?case=OLL-27: the solves a case came up in. from=cases
//   when opened from the page above, which the header's back then leads to.
// A solve opened from there keeps the case's query beside its own, for the
// way back (SolveRecordPage), and one opened from Stats' card of solves
// from=stats and the card's order. Pure, see scripts/verify-stats-cases.mts.

import type { CaseKind, StageRange } from '@/lib/solve/solve-analysis';
import type { SolveRecordsOrder } from '@/lib/solve-records-view-store';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

/** The query key naming where a page was opened from. */
export const STATS_FROM_PARAM = 'from';
const RANGE_PARAM = 'range';
const CASE_PARAM = 'case';
const ORDER_PARAM = 'order';

export const CASE_KINDS: readonly CaseKind[] = ['f2l', 'oll', 'pll'];
const IDS: Record<CaseKind, readonly string[]> = { f2l: F2L_IDS, oll: OLL_IDS, pll: PLL_IDS };
/** The kind a case is of; undefined for no case of the app. */
const kindOf = (id: string): CaseKind | undefined => CASE_KINDS.find((kind) => IDS[kind].includes(id));

type Query = Pick<URLSearchParams, 'get'>;

/** The range a query asks for. */
export function rangeIn(query: Query): StageRange {
  const range = query.get(RANGE_PARAM);
  return range === '100' || range === '12' ? range : 'all';
}

function withQuery(path: string, query: Record<string, string | undefined>): string {
  const search = new URLSearchParams(Object.entries(query).filter((entry): entry is [string, string] => entry[1] !== undefined)).toString();
  return search ? `${path}?${search}` : path;
}
const asked = (range: StageRange) => (range === 'all' ? undefined : range);

/** The order a query asks Stats' card of solves for. */
export function orderIn(query: Query): SolveRecordsOrder {
  const order = query.get(ORDER_PARAM);
  return order === 'time' || order === 'moves' || order === 'tps' ? order : 'date';
}
const ordered = (order: SolveRecordsOrder) => (order === 'date' ? undefined : order);

/** Where Stats was opened from, when that is where its back leads: Full Solve's records or Full Solve. */
export type StatsFrom = 'records' | 'solve';
export function statsFromIn(query: Query): StatsFrom | undefined {
  const from = query.get(STATS_FROM_PARAM);
  return from === 'records' || from === 'solve' ? from : undefined;
}

export const statsPath = (from?: StatsFrom, range: StageRange = 'all', order: SolveRecordsOrder = 'date') => withQuery('/stats', { [STATS_FROM_PARAM]: from, [RANGE_PARAM]: asked(range), [ORDER_PARAM]: ordered(order) });
/** Stats as a query has it, with another range or order. */
export const statsPathWith = (query: Query, { range = rangeIn(query), order = orderIn(query) }: { range?: StageRange; order?: SolveRecordsOrder }) => statsPath(statsFromIn(query), range, order);

/** A solve's page opened from Stats' card of solves: its path with the way back and the card's order. */
export const fromStats = (recordPath: string, order: SolveRecordsOrder) => `${recordPath}&${withQuery('', { [STATS_FROM_PARAM]: 'stats', [ORDER_PARAM]: ordered(order) }).slice(1)}`;
/** The card's order when a solve's query says it was opened from there; null when it was not. */
export const statsOrderIn = (query: Query): SolveRecordsOrder | null => (query.get(STATS_FROM_PARAM) === 'stats' ? orderIn(query) : null);

/** Every case of a kind met. */
export const statsCasesPath = (kind: CaseKind, range: StageRange) => withQuery(`/stats/${kind}`, { [RANGE_PARAM]: asked(range) });

/** A case's solves: which case, in which range, and whether every case's page led there. */
export interface CaseSolvesPage {
  kind: CaseKind;
  id: string;
  range: StageRange;
  fromCases: boolean;
}

const caseQuery = ({ id, range, fromCases }: Omit<CaseSolvesPage, 'kind'>) => ({ [CASE_PARAM]: id, [RANGE_PARAM]: asked(range), [STATS_FROM_PARAM]: fromCases ? 'cases' : undefined });

export const caseSolvesPath = (page: CaseSolvesPage) => withQuery(`/stats/${page.kind}/solves`, caseQuery(page));

/** The case's page a query names (its own, or that of a solve opened from it); null for none. */
export function caseSolvesIn(query: Query): CaseSolvesPage | null {
  const id = query.get(CASE_PARAM) ?? '';
  const kind = kindOf(id);
  return kind ? { kind, id, range: rangeIn(query), fromCases: query.get(STATS_FROM_PARAM) === 'cases' } : null;
}

/** A solve's page opened from a case's solves: its path with the case's query after its own. */
export const fromCaseSolves = (recordPath: string, page: CaseSolvesPage | null) => (page ? `${recordPath}&${withQuery('', caseQuery(page)).slice(1)}` : recordPath);

/** The page a pathname is, of those under Stats. */
export function statsPageOf(pathname: string): { kind: CaseKind; page: 'cases' | 'solves' } | null {
  const [first, kind, under, ...rest] = pathname.split('/').filter(Boolean);
  if (first !== 'stats' || !CASE_KINDS.includes(kind as CaseKind) || rest.length > 0) return null;
  return under === undefined ? { kind: kind as CaseKind, page: 'cases' } : under === 'solves' ? { kind: kind as CaseKind, page: 'solves' } : null;
}
