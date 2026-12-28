'use client';

import { F2LGrid } from './F2LGrid';
import { PageIntro } from './PageIntro';

// The list; its random practice is a page of its own (lib/practice-pages.ts).
export function F2LHome() {
  return (
    <div className="space-y-group">
      <F2LGrid />
      <PageIntro title="F2L" text="list.intro.f2l" />
    </div>
  );
}
