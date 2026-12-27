'use client';

import { useRouter } from '@/hooks/useAppNavigation';
import { lazy, Suspense, useEffect } from 'react';
import { useDevMode } from '@/hooks/useDevMode';
import { LoaderArea } from './ui';

// The catalog of the app's shared parts (/components, docs/dev-mode.md), for
// developers only. What it draws is a chunk of its own, fetched once the
// database has said that this is one.
const Catalog = lazy(() => import('./catalog/Catalog'));

export function ComponentCatalog() {
  const router = useRouter();
  const { developer, known } = useDevMode();
  useEffect(() => {
    if (known && !developer) router.replace('/');
  }, [known, developer, router]);
  if (!developer) return null;
  return <Suspense fallback={<LoaderArea page />}><Catalog /></Suspense>;
}
