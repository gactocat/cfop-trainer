'use client';

import Image from 'next/image';
import Link from '@/components/LocaleLink';
import { DRILL_STAGES, HOME_GROUPS, type HomeEntry, type HomeEntryArt, type HomeGroup } from '@/data/home-entries';
import { useDevMode } from '@/hooks/useDevMode';
import { useT } from '@/hooks/useT';
import { BrandStack } from './BrandName';
import { DrillAdvice } from './drills/DrillAdvice';
import { HomeSettings, SECTION_ICON } from './HomeSettings';
import { StatsIcon } from './StatsIcon';
import { iconButtonClass, Panel } from './ui';
import { PageIntro } from './PageIntro';

// Equal tiles on three isometric planes echo the app icon without a WebGL player.
// Each entry lights up the stickers of its stage, the rest grey; a whole
// solve, the whole cube. The stages split the cube between them: the cross
// (the centres and the bottom edges), F2L (the four pairs: the corners and
// edges of the two lower layers around it) and the last layer.
//
// Stickers are numbered row by row; a side's row 0 touches the top face, so
// on a side 4 is the centre, 7 the bottom edge (the cross, whose white is
// underneath, out of sight) and 3, 5, 6, 8 the pairs.
const lit = (stage: HomeEntryArt, face: string, i: number) => {
  switch (stage) {
    case 'solve': return true;
    case 'cross': return face !== 'top' && (i === 4 || i === 7);
    case 'f2l': return face !== 'top' && [3, 5, 6, 8].includes(i);
    case 'pll': return face === 'top' || i < 3;
    case 'oll': return face === 'top';
  }
};

const FACES = [
  { transform: 'matrix(.866 .5 -.866 .5 160 24)', color: 'fill-[#f5d83b]', face: 'top' },
  { transform: 'matrix(.866 .5 0 1 49.15 88)', color: 'fill-[#4779e8]', face: 'front' },
  { transform: 'matrix(.866 -.5 0 1 160 152)', color: 'fill-[#ee6262]', face: 'right' },
];

// Drawn as a real cube is: a dark body under the stickers, so the lines
// between them are dark in either theme rather than the page showing
// through, and the stickers out of the stage a mid grey that stands apart
// from both the body and the white sticker.
function Cube({ stage }: { stage: HomeEntryArt }) {
  return (
    <svg viewBox="0 0 320 300" fill="none" aria-hidden="true" className="h-full w-full">
      {FACES.map(({ transform, color, face }) => (
        <g key={face} transform={transform}>
          <rect x="-4" y="-4" width="136" height="136" rx="8" className="fill-zinc-800 dark:fill-black" />
          {Array.from({ length: 9 }, (_, i) => (
            <rect key={i} x={(i % 3) * 44} y={Math.floor(i / 3) * 44} width="40" height="40" rx="4"
              className={lit(stage, face, i) ? color : 'fill-zinc-400 dark:fill-zinc-600'} />
          ))}
        </g>
      ))}
    </svg>
  );
}

// Every entry is the same tile, three across at every width, the same
// height, its cube above its name, both centred; every name is two lines,
// a solve's first word over a small "solve", an algorithm set's over its
// case count. Full Solve takes the whole row of its group, in the same
// colours as the others. Only the cube and the name: no text or arrows. On the section's panel the tile's
// own border is faint, so the panel's outline is the one that reads.
const TILE = 'press-shrink flex h-32 flex-col items-center justify-center gap-2 rounded-xl border border-zinc-200/60 bg-white px-2 transition-colors hover:border-emerald-600 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 sm:h-40 sm:gap-3 dark:border-zinc-800/80 dark:bg-zinc-900 dark:hover:border-emerald-500';

/** A way into the app on the top page: a cube with its stage lit over its name. */
export function HomeTile({ entry }: { entry: HomeEntry }) {
  const { href, name, sub, art, wide } = entry;
  return (
    <Link data-ui="LandingPage.entry" href={href} aria-label={sub ? `${name} ${sub}` : undefined}
      className={wide ? `${TILE} col-span-full` : TILE}>
      <span className="size-14 sm:size-18"><Cube stage={art} /></span>
      {sub ? (
        <span className="flex flex-col items-center">
          <span className="text-lg leading-6 font-semibold tracking-tight sm:text-2xl sm:leading-7">{name}</span>
          <span className="text-[10px] leading-3 font-medium tracking-wide text-zinc-500 sm:text-xs sm:leading-4 dark:text-zinc-400">{sub}</span>
        </span>
      ) : (
        <span className="text-lg font-semibold tracking-tight sm:text-2xl">{name}</span>
      )}
    </Link>
  );
}

function Tiles({ entries }: { entries: readonly HomeEntry[] }) {
  return (
    <div className={`grid ${entries.length === 2 ? 'grid-cols-2' : entries.length === 1 ? 'grid-cols-1' : 'grid-cols-3'} gap-2 sm:gap-3`}>
      {entries.map((entry) => <HomeTile key={entry.id} entry={entry} />)}
    </div>
  );
}

// The drills: what the user's records point to first, then a row for each
// stage in the solve's order (a row of one or two fills its width as the
// groups' rows do), a drill without a stage last.
function DrillRows({ entries }: { entries: readonly HomeEntry[] }) {
  const rows = [...DRILL_STAGES.map((stage) => entries.filter((e) => e.stage === stage)), entries.filter((e) => !e.stage)]
    .flatMap((row) => (row.length ? [row] : []))
    // Rows of four or more wrap three to a line.
    .flatMap((row) => Array.from({ length: Math.ceil(row.length / 3) }, (_, i) => row.slice(i * 3, i * 3 + 3)));
  return (
    <div className="space-y-2 sm:space-y-3">
      <DrillAdvice drills={entries} />
      {rows.map((row) => <Tiles key={row[0].id} entries={row} />)}
    </div>
  );
}

// A group: its icon and name, then its entries.
function Group({ group }: { group: HomeGroup }) {
  const { t } = useT();
  return (
    <Panel id={group.id} title={t(group.title)} icon={SECTION_ICON[group.id]} as="nav"
      action={group.id === 'solve' && (
        <Link data-ui="LandingPage.stats" href="/stats" aria-label={t('stats.title')} title={t('stats.title')} className={iconButtonClass('ghost')}>
          <StatsIcon />
        </Link>
      )}>
      {group.id === 'drills' ? <DrillRows entries={group.entries} /> : <Tiles entries={group.entries} />}
    </Panel>
  );
}

// The top page: the app's name, then the algorithms, the solves and the
// settings, each in its section's panel, and a line on what CFOP is, one spacing between them, narrower
// than the other pages so the tiles stay near square on a wide screen.
export function LandingPage() {
  const { t } = useT();
  // A group still being tried out shows only in developer mode (never in the prerendered page).
  const { active: devMode } = useDevMode();
  return (
    <div data-ui="LandingPage" className="mx-auto max-w-4xl space-y-4 pb-6 sm:space-y-6 sm:pb-10">
      <div className="flex justify-center pt-2 pb-2 sm:pt-6 sm:pb-4">
        {/* The icon and the name on two lines, as tall as the icon (--h). */}
        <h1 className="flex items-center gap-3 [--h:52px] sm:gap-4 sm:[--h:68px]">
          <Image src="/logo.svg" alt="" width={100} height={98} preload className="h-[var(--h)] w-auto shrink-0" />
          <BrandStack label={`${t('landing.brandName')} ${t('landing.brandDescriptor')}`} />
        </h1>
      </div>
      {HOME_GROUPS.filter((group) => !group.dev || devMode).map((group) => <Group key={group.id} group={group} />)}
      <HomeSettings />
      <PageIntro title="CFOP" text="landing.intro" />
    </div>
  );
}
