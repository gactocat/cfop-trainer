// Run with Node 24:
// node --import ./scripts/register-src-alias.mjs scripts/case-captions.mts [locale...]
//
// Prints every case's caption (i18n/case-captions.ts) in each language, or in
// those named, to be read before a change to its words goes out.
import { caseCaption } from '@/i18n/case-captions';
import { LOCALES, type Locale } from '@/i18n/messages';
import { F2L_IDS } from '@/types/f2l';
import { OLL_IDS } from '@/types/oll';
import { PLL_IDS } from '@/types/pll';

const asked = process.argv.slice(2) as Locale[];
for (const locale of asked.length > 0 ? asked : LOCALES) {
  console.log(`\n${locale}`);
  for (const [practice, ids] of [['pll', PLL_IDS], ['oll', OLL_IDS], ['f2l', F2L_IDS]] as const) {
    for (const id of ids) console.log(`${practice} ${id} ${caseCaption(practice, id, locale)}`);
  }
}
