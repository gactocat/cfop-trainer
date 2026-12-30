// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/make-notices.mts
//
// Writes THIRD_PARTY_NOTICES.md from src/data/licenses/ (docs/licenses.md).
import { writeFileSync } from 'node:fs';
import { noticesMarkdown } from '@/lib/licenses/licenses';

writeFileSync('THIRD_PARTY_NOTICES.md', noticesMarkdown());
console.log('wrote THIRD_PARTY_NOTICES.md');
