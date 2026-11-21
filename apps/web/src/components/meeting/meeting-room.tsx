'use client';

import type { JoinRoomResponse, RoomDto } from '@gg-meet/shared';
import { useLobbyWait } from '@gg-meet/meeting-core';
import { LiveKitRoom, RoomAudioRenderer, useConnectionState } from '@livekit/components-react';
import { ConnectionState, DisconnectReason } from 'livekit-client';
import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { api, errorMessage, goToLogin, isUnauthorized } from '@/lib/api';
import { MeetingLayout } from './meeting-layout';

type State =
  | { status: 'joining' }
  | { status: 'waiting'; room: RoomDto }
  | { status: 'error'; message: string; title?: string }
  | { status: 'ready'; join: JoinRoomResponse };

/**
 * Lấy token từ api rồi kết nối LiveKit. Vào phòng với mic và camera tắt.
 * Người chưa từng vào phòng thì api không cấp token mà xếp vào phòng chờ, đợi chủ phòng duyệt.
 */
export function MeetingRoom({ code }: { code: string }) {
  const [state, setState] = useState<State>({ status: 'joining' });
  const alive = useRef(true);

  const requestJoin = useCallback(() => {
    api.rooms
      .join(code)
      .then((res) => {
        if (!alive.current) return;
        setState(res.status === 'joined' ? { status: 'ready', join: res } : { status: 'waiting', room: res.room });
      })
      .catch((e: unknown) => {
        if (isUnauthorized(e)) void goToLogin(`/r/${code}`);
        else if (alive.current) setState({ status: 'error', message: errorMessage(e) });
      });
  }, [code]);

  useEffect(() => {
    alive.current = true;
    requestJoin();
    return () => {
      alive.current = false;
    };
  }, [requestJoin]);

  if (state.status === 'joining') return <CenterMessage title="Đang vào phòng…" />;
  if (state.status === 'waiting') {
    return (
      <WaitingRoom
        code={code}
        room={state.room}
        onAdmitted={() => {
          setState({ status: 'joining' });
          requestJoin();
        }}
        onExpired={() => {
          setState({ status: 'joining' });
          requestJoin();
        }}
        onResult={(title, message) => setState({ status: 'error', title, message })}
      />
    );
  }
  if (state.status === 'error') return <CenterMessage title={state.title ?? 'Không vào được cuộc họp'} detail={state.message} withHomeLink />;

  const { join } = state;
  return (
    <LiveKitRoom
      serverUrl={join.livekitUrl}
      token={join.token}
      connect
      audio={false}
      video={false}
      options={{ adaptiveStream: true, dynacast: true }}
      onDisconnected={(reason) => {
        // Tự rời phòng (bấm "Rời cuộc họp") thì đã chuyển trang, không cần báo
        if (reason === DisconnectReason.ROOM_DELETED) {
          setState({ status: 'error', title: 'Cuộc họp đã kết thúc', message: 'Chủ phòng đã kết thúc cuộc họp.' });
        } else if (reason !== undefined && reason !== DisconnectReason.CLIENT_INITIATED) {
          setState({
            status: 'error',
            message:
              reason === DisconnectReason.PARTICIPANT_REMOVED
                ? 'Chủ phòng đã mời bạn ra khỏi cuộc họp.'
                : 'Mất kết nối tới cuộc họp. Kiểm tra mạng rồi vào lại.',
          });
        }
      }}
      onError={(e) => setState({ status: 'error', message: `Lỗi kết nối: ${e.message}` })}
      className="h-dvh"
    >
      <RoomAudioRenderer />
      <ConnectedOnly>
        <MeetingLayout code={code} title={join.room.title} />
      </ConnectedOnly>
    </LiveKitRoom>
  );
}

/** Màn hình chờ chủ phòng duyệt */
function WaitingRoom({
  code,
  room,
  onAdmitted,
  onExpired,
  onResult,
}: {
  code: string;
  room: RoomDto;
  onAdmitted: () => void;
  /** Yêu cầu không còn trên server (vd. api khởi động lại): xin vào lại */
  onExpired: () => void;
  onResult: (title: string, message: string) => void;
}) {
  const { status, cancel } = useLobbyWait(api, code, true);
  const settled = useRef(false);

  useEffect(() => {
    // Chỉ xử lý kết quả một lần (callback từ cha đổi mỗi lần render)
    if (status === 'waiting' || settled.current) return;
    settled.current = true;
    if (status === 'admitted') onAdmitted();
    else if (status === 'denied') onResult('Không được vào cuộc họp', 'Chủ phòng đã từ chối yêu cầu tham gia của bạn.');
    else if (status === 'ended') onResult('Cuộc họp đã kết thúc', 'Chủ phòng đã kết thúc cuộc họp.');
    else onExpired();
  }, [status, onAdmitted, onExpired, onResult]);

  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-md" role="status" aria-live="polite">
        <div className="mx-auto mb-6 size-12 animate-spin rounded-full border-4 border-ink-3 border-t-lang-vi" aria-hidden />
        <h1 className="text-xl font-semibold">Đang chờ phê duyệt</h1>
        <p className="mt-2 text-mist">
          Bạn đã gửi yêu cầu tham gia <span className="font-semibold text-paper">{room.title}</span>. {room.hostName} hoặc
          người quản lý phòng sẽ duyệt cho bạn.
        </p>
        <p className="mt-1 text-[13px] text-mist">Giữ trang này mở trong lúc chờ.</p>
        <Link
          href="/"
          onClick={() => {
            settled.current = true;
            void cancel();
          }}
          className="mt-6 inline-flex h-11 items-center rounded-lg border border-line px-5 font-semibold text-paper hover:bg-ink-2"
        >
          Huỷ yêu cầu
        </Link>
      </div>
    </main>
  );
}

/** Chờ kết nối xong mới hiện phòng, tránh nhấp nháy nút bị khóa khi chưa nhận quyền */
function ConnectedOnly({ children }: { children: ReactNode }) {
  const state = useConnectionState();
  if (state === ConnectionState.Connecting) return <CenterMessage title="Đang kết nối…" />;
  return <>{children}</>;
}

function CenterMessage({ title, detail, withHomeLink }: { title: string; detail?: string; withHomeLink?: boolean }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-md">
        <h1 className="text-xl font-semibold">{title}</h1>
        {detail && <p className="mt-2 text-mist">{detail}</p>}
        {withHomeLink && (
          <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-lg bg-paper px-5 font-semibold text-ink">
            Về trang chủ
          </Link>
        )}
      </div>
    </main>
  );
}
