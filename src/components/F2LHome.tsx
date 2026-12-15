'use client';

import { F2LGrid } from './F2LGrid';
import { PageIntro } from './PageIntro';

// The list; its random practice is a page of its own (lib/practice-pages.ts).
export function F2LHome() {
  return (
    <div className="space-y-6">
      <F2LGrid />
      <PageIntro text="list.intro.f2l" />
    </div>
  );
}
