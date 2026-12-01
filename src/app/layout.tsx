import type { Metadata, Viewport } from 'next';
import { Geist, Geist_Mono } from 'next/font/google';
import { AppDialogs } from '@/components/AppDialogs';
import { DevMode } from '@/components/DevMode';
import { TestCubePanel } from '@/components/TestCubePanel';
import { HtmlLang } from '@/components/HtmlLang';
import { ServiceWorkerRegister } from '@/components/ServiceWorkerRegister';
import { WebAnalytics } from '@/components/WebAnalytics';
import { AccountBoundary, AccountSession } from '@/components/AccountBoundary';
import { ColorTheme } from '@/components/ColorTheme';
import { HeaderTitle } from '@/components/HeaderTitle';
import { NativeShell } from '@/components/NativeShell';
import { AppFooter } from '@/components/PublicLinks';
import { DISPLAY_INIT_SCRIPT } from '@/lib/display-init-script';
import { OPEN_GRAPH, SHARE_DESCRIPTION, SHARE_TITLE, SITE_URL } from '@/lib/site-metadata';
import { HEADER_ACTIONS_ID, HEADER_TOOLBAR_ID } from '@/lib/header-slots';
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
        {/* Before the first paint: theme and language from this device (see display-init-script.ts). */}
        <script dangerouslySetInnerHTML={{ __html: DISPLAY_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full flex flex-col bg-zinc-50 text-zinc-900 dark:bg-zinc-950 dark:text-zinc-100">
        <AccountSession />
        <ServiceWorkerRegister />
        <WebAnalytics />
        <HtmlLang />
        <ColorTheme />
        <NativeShell />
        {/* Opaque, no backdrop-filter: Safari 26+ samples the sticky header's colour for its top edge and may otherwise lay a blur over it that eats taps. The colour is the old 80% tint over the page. */}
        <header data-ui="AppHeader" className="pt-[env(safe-area-inset-top)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] border-b border-zinc-200 dark:border-zinc-800 bg-[color-mix(in_srgb,var(--color-white)_80%,var(--color-zinc-50))] dark:bg-[color-mix(in_srgb,var(--color-zinc-900)_80%,var(--color-zinc-950))] sticky top-0 z-10">
          {/* The logo (to the top page), back where the page up is not the top, and the page's title; then what the page adds: a list page's Select and Random, and its selection tools below. */}
          <div className="mx-auto max-w-6xl px-3 sm:px-4 py-3 flex min-h-[3.75rem] items-center gap-2">
            <HeaderTitle />
            <div id={HEADER_ACTIONS_ID} className="flex flex-1 items-center gap-2" />
          </div>
          <div id={HEADER_TOOLBAR_ID} />
        </header>
        <main data-ui="AppMain" className="mx-auto w-full max-w-6xl pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom),var(--test-cube-inset,0px))] flex-1">
          <AccountBoundary>{children}</AccountBoundary>
        </main>
        <AppDialogs />
        <TestCubePanel />
        <DevMode />
        <AppFooter />
      </body>
    </html>
  );
}
