import { HelpTexts } from '@/components/HelpTexts';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Help Texts', '/help-texts');

// Developer mode's list of help texts, for developers only (others are sent to the top page).
export default function HelpTextsPage() { return <HelpTexts />; }
