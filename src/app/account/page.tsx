import { LandingPage } from '@/components/LandingPage';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Account', '/account');

// Email callbacks keep their existing URL: the top page, where the settings
// are, with the account dialog open.
export default function AccountPage() { return <LandingPage />; }
