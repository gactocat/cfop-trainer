import { PublicPage } from '@/components/PublicPage';
import { publicMetadata } from '@/lib/page-metadata';

export const metadata = publicMetadata('support');

export default function SupportPage() { return <PublicPage kind="support" />; }
