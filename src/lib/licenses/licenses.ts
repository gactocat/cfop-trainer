// What the Licenses page and THIRD_PARTY_NOTICES.md are made of: the entries
// (src/data/licenses/entries.ts) with the licences' texts, each text once.
// Reads files, so only the server's page (when it is prerendered) and scripts
// import it.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { LICENSE_ENTRIES, LICENSE_GROUPS, LICENSE_TEXTS, type LicenseEntry, type LicenseGroupId, type LicenseTextId } from '@/data/licenses/entries';

export const licenseText = (id: LicenseTextId) => readFileSync(join(process.cwd(), 'src/data/licenses/texts', `${id}.txt`), 'utf8').trim();

export const licensesOf = (entry: LicenseEntry): readonly LicenseTextId[] => (typeof entry.license === 'string' ? [entry.license] : entry.license);
const licenseNames = (entry: LicenseEntry) => licensesOf(entry).map((id) => LICENSE_TEXTS[id]).join(', ');
const groupIds = Object.keys(LICENSE_GROUPS) as LicenseGroupId[];
const textIds = Object.keys(LICENSE_TEXTS) as LicenseTextId[];

/**
 * A licence's text without the line breaks of its file, which was wrapped for
 * 80 columns: a line about as long as the longest goes on in the next one,
 * unless that begins something of its own (a blank line, a list's item). No
 * word is changed.
 */
export function unwrapped(text: string): string {
  return text.split(/\n\s*\n/).map((block) => {
    const lines = block.split('\n').map((line) => line.trim()).filter((line) => line && !/^[-=]{3,}$/.test(line));
    const out: string[] = [];
    let full = false;
    for (const line of lines) {
      if (full && !/^(?:[*•-] |\(?[0-9a-z]{1,2}[.)] )/.test(line)) out[out.length - 1] += ` ${line}`;
      else out.push(line);
      full = line.length > 45;
    }
    return out.join('\n');
  }).filter(Boolean).join('\n\n');
}

export interface LicensesContent {
  groups: { id: LicenseGroupId; entries: { name: string; licenses: string; copyright: readonly string[]; source?: string }[] }[];
  texts: { id: LicenseTextId; name: string; text: string }[];
}

/** What the page shows. */
export function licensesContent(): LicensesContent {
  return {
    groups: groupIds.map((id) => ({
      id,
      entries: LICENSE_ENTRIES.filter((entry) => entry.group === id)
        .map((entry) => ({ name: entry.name, licenses: licenseNames(entry), copyright: entry.copyright, ...(entry.source ? { source: entry.source } : {}) })),
    })),
    texts: textIds.map((id) => ({ id, name: LICENSE_TEXTS[id], text: unwrapped(licenseText(id)) })),
  };
}

/** THIRD_PARTY_NOTICES.md. */
export function noticesMarkdown(): string {
  const entry = (item: LicenseEntry) => [
    `### ${item.name}`,
    `${licenseNames(item)}, ${item.url}`,
    ...(item.source ? [`Source code: ${item.source}`] : []),
    ...(item.note ? [item.note] : []),
    ['```text', ...item.copyright, '```'].join('\n'),
  ];
  return [
    '# Third-party notices',
    'The open source code and fonts CFOP Trainer ships. The website and the app show the same on the Licenses page (`/licenses`). Made by `scripts/make-notices.mts` from `src/data/licenses/`: change that, not this file ([docs/licenses.md](docs/licenses.md)).',
    ...groupIds.flatMap((id) => [`## ${LICENSE_GROUPS[id]}`, ...LICENSE_ENTRIES.filter((item) => item.group === id).flatMap(entry)]),
    '## License texts',
    ...textIds.flatMap((id) => [`### ${LICENSE_TEXTS[id]}`, `\`\`\`text\n${licenseText(id)}\n\`\`\``]),
  ].join('\n\n') + '\n';
}
