'use client';

import { Fragment, useSyncExternalStore } from 'react';
import { jaPhrases } from '@/lib/ja-phrases';

const subscribe = () => () => {};
const needsMarks = () => !CSS.supports('word-break', 'auto-phrase');

/**
 * A sentence that wraps between phrases in Japanese, also where the browser
 * cannot find them itself (`.phrases` in globals.css). The marks are `<wbr>`,
 * so nothing is added to the text that is copied, searched or noted; as they
 * split it, role="text" has VoiceOver read it as one. The server's HTML has
 * them for every browser; one that needs none gets the plain sentence once
 * the page is live, so its page translation reads it whole. Any other
 * language's text is rendered as it is, with no element of its own.
 */
export function Phrases({ text }: { text: string }) {
  const marked = useSyncExternalStore(subscribe, needsMarks, () => true);
  const phrases = jaPhrases(text);
  if (phrases.length === 1) return phrases[0];
  if (!marked) return phrases.join('');
  return (
    <span role="text" className="phrases">
      {phrases.map((phrase, i) => <Fragment key={i}>{i > 0 && <wbr />}{phrase}</Fragment>)}
    </span>
  );
}
