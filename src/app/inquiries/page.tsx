import { DevInquiries } from '@/components/DevInquiries';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Inquiries', '/inquiries');

// Inquiries sent with the contact form, for developers only (others are sent to the top page).
export default function InquiriesPage() { return <DevInquiries />; }
