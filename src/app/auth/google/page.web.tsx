import { GoogleReturn } from '@/components/GoogleReturn';
import { accountMetadata } from '@/lib/page-metadata';

export const metadata = accountMetadata();

// Where Google's sign-in on the web returns to (lib/google-return.ts). Not
// in the iOS app, which signs in natively.
export default function GoogleReturnPage() { return <GoogleReturn />; }
