import type { Metadata, Viewport } from 'next';
import { Inter } from 'next/font/google';
import './globals.css';
import AppShell from '@/components/app-shell/AppShell';

const inter = Inter({
  subsets: ['latin', 'latin-ext'],
  variable: '--font-ui',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Designer',
  description: 'Plataforma interna de criação e gestão de branding para redes sociais.',
  manifest: '/manifest.json',
  icons: {
    icon: [
      { url: '/icons/app-icon.svg', type: 'image/svg+xml' },
    ],
    shortcut: '/icons/app-icon.svg',
    apple: '/icons/app-icon.svg',
  },
};

export const viewport: Viewport = {
  themeColor: '#000000',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="pt-BR" data-scroll-behavior="smooth" className={inter.variable}>
      <body suppressHydrationWarning>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
