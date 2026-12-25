import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { cache } from 'react';
import { SharedLinkNote, SharedSolvePage } from '@/components/SharedSolvePage';
import { sharedPageMetadata } from '@/lib/share-link/page-metadata';
import { createShareLinkReader } from '@/lib/share-link/read-share-link';
import { shareLinkPath } from '@/lib/share-link/share-link';

// A short share link: /s/<id> (docs/share-links.md). The same page as
// /s?d=<data> (../page.web.tsx), its data read from the database by the id;
// the address stays the short one. A link that is not there answers 404 with
// the note for one that cannot be read (not-found.web.tsx); when the
// database does not answer, the page says to try again.

export const dynamic = 'force-dynamic';

const read = createShareLinkReader({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  supabaseKey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
});
/** Asked once for the metadata and the page of one request. */
const open = cache(read);

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const link = await open(id);
  return sharedPageMetadata(link.state === 'found' ? link.data : null, shareLinkPath(id));
}

export default async function ShortSharedSolve({ params }: Props) {
  const link = await open((await params).id);
  if (link.state === 'missing') notFound();
  if (link.state === 'unavailable') return <SharedLinkNote kind="unavailable" />;
  return <SharedSolvePage data={link.data} short />;
}
