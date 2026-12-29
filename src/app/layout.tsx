import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { Suspense } from 'react';
import { AppDialogs } from '@/components/AppDialogs';
import { DevMode } from '@/components/DevMode';
import { TestCubePanel } from '@/components/TestCubePanel';
import { HeadTaken } from '@/components/HeadTaken';
import { HtmlLang } from '@/components/HtmlLang';
import { LocaleUrl } from '@/components/LocaleUrl';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { DeployWatch } from '@/components/DeployWatch';
import { SupportTrail } from '@/components/SupportTrail';
import { WordsGate } from '@/components/WordsGate';
import { WebAnalytics } from '@/components/WebAnalytics';
import { AccountBoundary, AccountSession } from '@/components/AccountBoundary';
import { AccountChoice } from '@/components/AccountChoice';
import { AccountWaiting } from '@/components/AccountWaiting';
import { ColorTheme } from '@/components/ColorTheme';
import { EarlyInput } from '@/components/EarlyInput';
import { KeyboardWatch } from '@/components/KeyboardWatch';
import { PressFeedback } from '@/components/PressFeedback';
import { AppHeader } from '@/components/AppHeader';
import { NativeShell } from '@/components/NativeShell';
import { AppUpdate } from '@/components/AppUpdate';
import { PageTransition } from '@/components/PageTransition';
import { AppFooter } from '@/components/PublicLinks';
import { DISPLAY_INIT_SCRIPT } from '@/lib/display-init-script';
import { TRANSLATION_GUARD_SCRIPT } from '@/lib/translation-guard';
import { ANDROID_TESTERS_SCRIPT } from '@/lib/android-testers';
import { EARLY_INPUT_SCRIPT } from '@/lib/early-input';
import { GOOGLE_RETURN_SCRIPT } from '@/lib/google-return';
import { OLD_CACHES_SCRIPT } from '@/lib/old-caches';
import { OPEN_GRAPH, SHARE_DESCRIPTION, SHARE_TITLE, SITE_URL } from '@/lib/site-metadata';
import './globals.css';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: 'CFOP Trainer',
  description:
    'Manage CFOP F2L, OLL and PLL algorithms, record solve times, and train recognition with random cases.',
  applicationName: 'CFOP Trainer',
  appleWebApp: {
    capable: true,
    title: 'CFOP Trainer',
    statusBarStyle: 'black-translucent',
  },
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-touch-icon.png',
  },
  openGraph: OPEN_GRAPH,
  twitter: { card: 'summary_large_image', title: SHARE_TITLE, description: SHARE_DESCRIPTION },
};

export const viewport: Viewport = {
  themeColor: '#0f172a',
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  // Block accidental pinch-zoom in the trainer surfaces; UI is already
  // mobile-sized.
  maximumScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
      // The head script sets lang, data-theme and the pending language flag
      // before hydration, so these attributes differ from the server's.
      suppressHydrationWarning
    >
      <head>
        {/* First, to be before the router's requests: what an early service worker kept goes (see old-caches.ts). The iOS app has no service worker. */}
        {process.env.NEXT_PUBLIC_NATIVE_APP !== '1' && <script dangerouslySetInnerHTML={{ __html: OLD_CACHES_SCRIPT }} />}
        {/* Before anything that reads the address: a sign-in's ID token leaves the address (see google-return.ts). The iOS app has no such page. */}
        {process.env.NEXT_PUBLIC_NATIVE_APP !== '1' && <script dangerouslySetInnerHTML={{ __html: GOOGLE_RETURN_SCRIPT }} />}
        {/* Before the first paint: theme and language from this device (see display-init-script.ts). */}
        <script dangerouslySetInnerHTML={{ __html: DISPLAY_INIT_SCRIPT }} />
        {/* Before the first paint: whether the search for Android testers shows, and where (see android-testers.ts). */}
        {process.env.NEXT_PUBLIC_NATIVE_APP !== '1' && <script dangerouslySetInnerHTML={{ __html: ANDROID_TESTERS_SCRIPT }} />}
        {/* Before React: a page translated by the browser does not stop it (see translation-guard.ts). */}
        <script dangerouslySetInnerHTML={{ __html: TRANSLATION_GUARD_SCRIPT }} />
        {/* What is chosen or typed before React has the page is not lost (see early-input.ts). */}
        <script dangerouslySetInnerHTML={{ __html: EARLY_INPUT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-50 text-body dark:bg-zinc-950">
        <WordsGate>
          <AccountSession />
          <ServiceWorkerRegister />
          <DeployWatch />
          <SupportTrail />
          <WebAnalytics />
          <HtmlLang />
          <LocaleUrl />
          <Suspense><HeadTaken /></Suspense>
          <ColorTheme />
          <EarlyInput />
          <PressFeedback />
          <KeyboardWatch />
          <NativeShell />
          <AppHeader />
          {/* Its content moves between pages; the header stays (PageTransition). */}
          <PageTransition>
            <main data-ui="AppMain" className="mx-auto w-full max-w-6xl pl-[max(var(--spacing-area),env(safe-area-inset-left))] pr-[max(var(--spacing-area),env(safe-area-inset-right))] pt-area pb-[max(var(--spacing-area),env(safe-area-inset-bottom),var(--test-cube-inset,0px))] flex-1">
              <AccountChoice />
              <AccountBoundary>{children}</AccountBoundary>
            </main>
          </PageTransition>
          <AppDialogs />
          <AccountWaiting />
          <AppUpdate />
          <TestCubePanel />
          <DevMode />
          <AppFooter />
        </WordsGate>
      </body>
    </html>
  );
}
