'use client';

import { PllGrid } from './PllGrid';
import { PageIntro } from './PageIntro';

// The list; its random practice is a page of its own (lib/practice-pages.ts).
export function Home() {
  return (
    <div className="space-y-8">
      <PllGrid />
      <PageIntro title="PLL" text="list.intro.pll" />
    </div>
  );
}
