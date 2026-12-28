import { GoogleReturn } from '@/components/GoogleReturn';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Account', '/account');

// Where Google's sign-in on the web returns to (lib/google-return.ts). Not
// in the iOS app, which signs in natively.
export default function GoogleReturnPage() { return <GoogleReturn />; }
