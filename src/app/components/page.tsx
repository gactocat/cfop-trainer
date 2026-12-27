import { ComponentCatalog } from '@/components/ComponentCatalog';
import { privatePage } from '@/lib/page-metadata';

export const metadata = privatePage('Components', '/components');

// Developer mode's catalog of the app's shared parts, for developers only (others are sent to the top page).
export default function ComponentsPage() { return <ComponentCatalog />; }
