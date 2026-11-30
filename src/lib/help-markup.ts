// The little markup a help text may use, parsed without HTML: lines
// starting with "- " make a list, other lines are paragraphs, and inline
// **bold** and `code`. Anything else is plain text.

export type HelpInline = { kind: 'text' | 'bold' | 'code'; text: string };
export type HelpBlock =
  | { kind: 'paragraph'; parts: HelpInline[] }
  | { kind: 'list'; items: HelpInline[][] };

const INLINE = /\*\*(.+?)\*\*|`([^`]+)`/g;

export function parseInline(line: string): HelpInline[] {
  const parts: HelpInline[] = [];
  let at = 0;
  for (const match of line.matchAll(INLINE)) {
    if (match.index > at) parts.push({ kind: 'text', text: line.slice(at, match.index) });
    parts.push(match[1] !== undefined ? { kind: 'bold', text: match[1] } : { kind: 'code', text: match[2] });
    at = match.index + match[0].length;
  }
  if (at < line.length) parts.push({ kind: 'text', text: line.slice(at) });
  return parts;
}

export function parseHelp(text: string): HelpBlock[] {
  const blocks: HelpBlock[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    if (line.startsWith('- ')) {
      const item = parseInline(line.slice(2));
      const last = blocks.at(-1);
      if (last?.kind === 'list') last.items.push(item);
      else blocks.push({ kind: 'list', items: [item] });
    } else {
      blocks.push({ kind: 'paragraph', parts: parseInline(line) });
    }
  }
  return blocks;
}
