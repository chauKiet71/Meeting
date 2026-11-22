'use client';

import type { TranslationQuotaDto } from '@gg-meet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

/** Đồng bộ lại với server bao lâu một lần khi phiên dịch đang chạy (server trừ thời gian 15 giây/lần) */
const SYNC_EVERY_MS = 15_000;
/** Còn bấy nhiêu giây thì báo sắp hết */
const WARN_AT_SEC = 60;
/** Đang hết lượt thì bao lâu hỏi lại xem đã được nâng cấp chưa */
const EXHAUSTED_RECHECK_MS = 30_000;

export interface TranslationQuota {
  /** null: chưa tải xong hoặc không phải chủ phòng / đồng chủ phòng */
  quota: TranslationQuotaDto | null;
  /** Số giây còn lại, đếm từng giây khi phiên dịch đang chạy. null = không giới hạn */
  remainingSec: number | null;
  exhausted: boolean;
  refresh: () => void;
}

/** Thời gian AI phiên dịch còn lại của chủ phòng. Báo trước khi còn 1 phút */
export function useTranslationQuota(
  code: string,
  privileged: boolean,
  running: boolean,
  notify: (msg: string) => void,
): TranslationQuota {
  const [quota, setQuota] = useState<TranslationQuotaDto | null>(null);
  const [fetchedAt, setFetchedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const warned = useRef(false);

  const refresh = useCallback(() => {
    if (!privileged) return;
    api.rooms
      .translationQuota(code)
      .then((q) => {
        setQuota(q);
        setFetchedAt(Date.now());
        setNow(Date.now());
      })
      .catch(() => undefined);
  }, [code, privileged]);

  // Tải lại khi bật / tắt phiên dịch, và định kỳ khi đang chạy
  useEffect(() => {
    refresh();
    if (!running) return;
    const id = setInterval(refresh, SYNC_EVERY_MS);
    return () => clearInterval(id);
  }, [refresh, running]);

  // Đếm ngược từng giây ở máy mình
  useEffect(() => {
    if (!running || quota?.limitSec == null) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [running, quota?.limitSec]);

  const elapsed = running && fetchedAt ? Math.max(0, Math.floor((now - fetchedAt) / 1000)) : 0;
  const remainingSec =
    quota && quota.limitSec !== null ? Math.max(0, quota.limitSec - quota.usedSec - elapsed) : null;
  const exhausted = remainingSec === 0;

  useEffect(() => {
    if (remainingSec === null) return;
    if (remainingSec > WARN_AT_SEC) warned.current = false;
    else if (running && remainingSec > 0 && !warned.current) {
      warned.current = true;
      notify('Còn 1 phút dùng thử AI phiên dịch');
    }
  }, [remainingSec, running, notify]);

  // Hết giờ ở máy mình: hỏi lại server (server tự tắt phiên dịch trong vài giây).
  // Đang hết lượt: hỏi lại định kỳ để hỗ trợ nâng cấp xong là bật lại được, không cần tải lại trang
  useEffect(() => {
    if (!exhausted) return;
    if (running) refresh();
    const id = setInterval(refresh, EXHAUSTED_RECHECK_MS);
    return () => clearInterval(id);
  }, [exhausted, running, refresh]);

  return { quota, remainingSec, exhausted, refresh };
}

/** 222 → "3:42" */
export const formatCountdown = (sec: number): string => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
