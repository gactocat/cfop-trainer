// Writes src/lib/dev-mode/samples/scrambles.ts: the sample data's scrambles
// (docs/dev-mode.md), made once by the app's own generator from a fixed
// seed, as making hundreds in the browser would take many seconds.
// Run with Node 24:
//   node --import ./scripts/register-src-alias.mjs scripts/sample-scrambles.mts
import { writeFileSync } from 'node:fs';
import { seeded } from '@/lib/dev-mode/samples/seeded';
import { generateScramble } from '@/lib/solve/scramble';

const COUNT = 800;
const random = seeded(20261221);
const scrambles = Array.from({ length: COUNT }, () => generateScramble(random));
writeFileSync(new URL('../src/lib/dev-mode/samples/scrambles.ts', import.meta.url),
  `// Made by scripts/sample-scrambles.mts with the app's scramble generator; not edited by hand.\nexport const SAMPLE_SCRAMBLES: readonly string[] = \`\\\n${scrambles.join('\n')}\`.split('\\n');\n`);
console.log(`${scrambles.length} scrambles`);
