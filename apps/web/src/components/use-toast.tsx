'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Thông báo ngắn ở cuối màn hình, tự ẩn sau vài giây */
export function useToast(duration = 2600) {
  const [message, setMessage] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const notify = useCallback(
    (text: string) => {
      setMessage(text);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setMessage(null), duration);
    },
    [duration],
  );

  useEffect(() => () => clearTimeout(timer.current), []);

  const toast = (
    <div
      role="status"
      aria-live="polite"
      className={`pointer-events-none fixed bottom-24 left-1/2 z-50 -translate-x-1/2 rounded-full bg-paper px-4 py-2 text-[13.5px] font-medium whitespace-nowrap text-ink transition-opacity ${message ? 'opacity-100' : 'opacity-0'}`}
    >
      {message}
    </div>
  );

  return { notify, toast };
}
