import { useEffect, useState } from 'react';

/** Milliseconds since `startTime`, ticking once a second. */
export function useElapsed(startTime?: number): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startTime) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startTime]);
  return startTime ? Math.max(0, now - startTime) : 0;
}
