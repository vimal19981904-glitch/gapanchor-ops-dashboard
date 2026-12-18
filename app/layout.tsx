import './globals.css';
import './light-theme.css';
import { ThemeProvider } from '@/components/ui/ThemeProvider';
import { NavigationProvider } from '@/components/NavigationContext';
import { Toaster } from 'sonner';
import { OpsToastController } from '@/components/notifications/OpsToastController';
import { PwaRegister } from '@/components/PwaRegister';
import { ViewportStability } from '@/components/ViewportStability';
import { Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';

import type { Viewport } from 'next';

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  variable: '--font-jakarta',
  display: 'swap',
});

const jetbrains = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--font-jetbrains',
  display: 'swap',
});

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#FFFFFF' },
    { media: '(prefers-color-scheme: dark)', color: '#0a0d14' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  interactiveWidget: 'resizes-content',
};

export const metadata = {
  metadataBase: new URL('https://gapanchor-ops-dashboard-two.vercel.app'),
  title: 'GapLink | Agentic CRM & Operations Dashboard',
  description: 'GapLink Agentic CRM: Finance intelligence, Training ops calendar, WhatsApp participant comms, and Lead intelligence.',
  manifest: '/manifest.json',
  openGraph: {
    title: 'GapLink | Your Agentic CRM',
    description: 'GapLink Agentic CRM: Finance intelligence, Training ops calendar, WhatsApp participant comms, and Lead intelligence.',
    images: [{ url: '/gaplink-og.png', width: 1200, height: 1080, alt: 'GapLink — Your Agentic CRM' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'GapLink | Your Agentic CRM',
    description: 'GapLink Agentic CRM: Finance intelligence, Training ops calendar, WhatsApp participant comms, and Lead intelligence.',
    images: ['/gaplink-og.png'],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'GapLink',
  },
  icons: {
    icon: [
      { url: '/gaplink-tab-light.svg?v=3', type: 'image/svg+xml', media: '(prefers-color-scheme: light)' },
      { url: '/gaplink-tab-dark.svg?v=3', type: 'image/svg+xml', media: '(prefers-color-scheme: dark)' },
      { url: '/favicon.png?v=3', type: 'image/png', sizes: '64x64' },
    ],
    shortcut: '/gaplink-tab-light.svg?v=3',
    apple: '/icons/apple-touch-icon.png?v=3',
  },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${jakarta.variable} ${jetbrains.variable}`} suppressHydrationWarning>
      <body className={`${jakarta.variable} ${jetbrains.variable} font-sans antialiased bg-surface-0 text-[var(--text-primary)]`}>
        <ThemeProvider>
          <NavigationProvider>
            {children}
          </NavigationProvider>
          <OpsToastController />
          <PwaRegister />
          <ViewportStability />
          <Toaster
            position="bottom-right"
            richColors
            toastOptions={{
              style: {
                fontFamily: 'var(--font-jakarta), sans-serif',
              },
            }}
          />
        </ThemeProvider>
      </body>
    </html>
  );
}

