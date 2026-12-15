'use client';

import { OLLGrid } from './OLLGrid';
import { PageIntro } from './PageIntro';

// The list; its random practice is a page of its own (lib/practice-pages.ts).
export function OLLHome() {
  return (
    <div className="space-y-6">
      <OLLGrid />
      <PageIntro text="list.intro.oll" />
    </div>
  );
}
