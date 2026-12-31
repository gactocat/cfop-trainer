import { DeleteAccountPage } from '@/components/DeleteAccountPage';
import { publicMetadata } from '@/lib/page-metadata';

export const metadata = publicMetadata('delete-account');

export default function DeleteAccountRoute() { return <DeleteAccountPage />; }
