import { LandingPage } from '@/components/LandingPage';
import { accountMetadata } from '@/lib/page-metadata';

export const metadata = accountMetadata();

// Email callbacks keep their existing URL: the top page, where the settings
// are, with the account dialog open.
export default function AccountPage() { return <LandingPage />; }
