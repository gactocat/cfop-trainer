import { SharedLinkNote } from '@/components/SharedSolvePage';

/** A short link that is not there: never made, mistyped, or deleted. */
export default function NoSuchLink() {
  return <SharedLinkNote kind="broken" />;
}
