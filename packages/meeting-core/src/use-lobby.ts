import { useDataChannel } from '@livekit/components-react';
import type { ApiClient } from '@gg-meet/api-client';
import { LOBBY_TOPIC, type LobbyRequestDto, type LobbyStatus } from '@gg-meet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

/** Mạng lỗi thì đợi chút rồi hỏi lại, tránh dội request */
const RETRY_DELAY_MS = 3000;

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(t);
      resolve();
    });
  });

/**
 * Người xin vào: chờ chủ phòng duyệt. Dùng long-poll (chạy được cả web lẫn mobile, không cần LiveKit
 * vì người chờ chưa có token). Trả về trạng thái mới nhất; `waiting` khi vẫn đang chờ.
 * Dùng bên ngoài <LiveKitRoom>.
 */
export function useLobbyWait(api: ApiClient, roomCode: string, active: boolean) {
  const [status, setStatus] = useState<LobbyStatus>('waiting');

  useEffect(() => {
    if (!active) return;
    setStatus('waiting');
    const ctrl = new AbortController();
    void (async () => {
      while (!ctrl.signal.aborted) {
        try {
          const { status: next } = await api.lobby.myStatus(roomCode, { wait: true, signal: ctrl.signal });
          if (ctrl.signal.aborted) return;
          if (next !== 'waiting') {
            setStatus(next);
            return;
          }
        } catch {
          if (ctrl.signal.aborted) return;
          await sleep(RETRY_DELAY_MS, ctrl.signal);
        }
      }
    })();
    return () => ctrl.abort();
  }, [api, roomCode, active]);

  const cancel = useCallback(() => api.lobby.cancel(roomCode).catch(() => undefined), [api, roomCode]);

  // Đóng tab / rời trang khi còn chờ thì huỷ yêu cầu, để chủ phòng không thấy người đã đi.
  // Không huỷ khi component unmount (React StrictMode unmount rồi mount lại ngay); trường hợp khác
  // server tự xoá người không còn hỏi trạng thái sau ít giây.
  useEffect(() => {
    if (!active || status !== 'waiting' || typeof window === 'undefined') return;
    const onPageHide = () => void cancel();
    window.addEventListener('pagehide', onPageHide);
    return () => window.removeEventListener('pagehide', onPageHide);
  }, [active, status, cancel]);

  return { status, cancel };
}

/**
 * Chủ phòng / đồng chủ phòng: danh sách người đang chờ, tự tải lại khi api báo qua data channel "lobby".
 * Dùng bên trong <LiveKitRoom>. `enabled` = false (thành viên thường) thì không gọi api.
 */
export function useLobbyRequests(api: ApiClient, roomCode: string, enabled: boolean) {
  const [requests, setRequests] = useState<LobbyRequestDto[]>([]);
  // Bỏ kết quả cũ nếu có lần tải mới hơn đã chạy
  const seq = useRef(0);

  const refresh = useCallback(async () => {
    if (!enabled) return;
    const mine = ++seq.current;
    try {
      const list = await api.lobby.list(roomCode);
      if (mine === seq.current) setRequests(list);
    } catch {
      // mất quyền quản lý hoặc lỗi mạng: lần báo sau sẽ tải lại
    }
  }, [api, roomCode, enabled]);

  useEffect(() => {
    if (enabled) void refresh();
    else setRequests([]);
  }, [enabled, refresh]);

  useDataChannel(LOBBY_TOPIC, () => {
    void refresh();
  });

  const act = useCallback(
    async (action: () => Promise<unknown>, userId?: string) => {
      // Ẩn ngay trên giao diện, server sẽ báo lại danh sách đúng
      if (userId) setRequests((prev) => prev.filter((r) => r.userId !== userId));
      try {
        await action();
      } finally {
        void refresh();
      }
    },
    [refresh],
  );

  const admit = useCallback((userId: string) => act(() => api.lobby.admit(roomCode, userId), userId), [act, api, roomCode]);
  const deny = useCallback((userId: string) => act(() => api.lobby.deny(roomCode, userId), userId), [act, api, roomCode]);
  const admitAll = useCallback(() => act(() => api.lobby.admitAll(roomCode)), [act, api, roomCode]);

  return { requests, admit, deny, admitAll, refresh };
}
