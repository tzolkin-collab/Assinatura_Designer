'use client';

import React, { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import Sidebar from '@/components/sidebar/Sidebar';
import AppFeedbackProvider from '@/components/ui/AppFeedbackProvider';
import NativeAiGate from '@/components/ai/NativeAiGate';
import { NO_SIDEBAR_PREFIXES, NO_SIDEBAR_ROUTES } from '@/lib/navigation/routes';
import { installGlobalErrorHandlers } from '@/lib/sentry';
import styles from './AppShell.module.css';

interface AppShellProps {
  children: React.ReactNode;
}

export default function AppShell({ children }: AppShellProps) {
  useEffect(() => installGlobalErrorHandlers(), []);

  const pathname = usePathname();
  const hideSidebar = (NO_SIDEBAR_ROUTES as readonly string[]).includes(pathname)
    || NO_SIDEBAR_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  if (hideSidebar) {
    return <AppFeedbackProvider>{children}</AppFeedbackProvider>;
  }

  const isFullBleed = /\/editor\/.+|\/fabrica/.test(pathname);

  return (
    <AppFeedbackProvider>
      <div className={styles.shell}>
        <Sidebar />
        <main className={isFullBleed ? styles.mainFull : styles.main}>
          {children}
        </main>
      </div>
      <NativeAiGate />
    </AppFeedbackProvider>
  );
}
