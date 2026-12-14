'use client';

// Asks the server for the page again every few seconds while something runs there.

import { useRouter } from 'next/navigation';
import { useEffect } from 'react';

export function Refresh({ seconds = 5 }: { seconds?: number }) {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), seconds * 1000);
    return () => clearInterval(timer);
  }, [router, seconds]);
  return null;
}
