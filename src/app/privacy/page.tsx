import { PublicPage } from '@/components/PublicPage';
import { publicMetadata } from '@/lib/page-metadata';

export const metadata = publicMetadata('privacy');

export default function PrivacyPage() { return <PublicPage kind="privacy" />; }
