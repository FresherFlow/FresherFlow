'use client';

import React, { ReactNode } from 'react';
import { usePathname } from 'next/navigation';

interface PageTransitionWrapperProps {
  children: ReactNode;
}

/**
 * Layout frame for non-admin routes. The former page-sweep overlay was
 * removed: triggerPageSweep had zero callers, so the sweep never ran.
 * Admin keeps its bypass (dynamic no-store, flat, no wrapper) per WS3.
 */
export function PageTransitionWrapper({ children }: PageTransitionWrapperProps) {
  const pathname = usePathname();
  const isAdmin = pathname?.startsWith('/admin') ?? false;

  if (isAdmin) {
    return <>{children}</>;
  }

  return (
    <div className="relative overflow-clip flex-1 flex flex-col min-h-screen w-full">
      <div className="relative z-10 flex-1 flex flex-col w-full">
        {children}
      </div>
    </div>
  );
}