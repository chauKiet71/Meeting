'use client';

import type { LobbyRequestDto } from '@gg-meet/shared';
import { ParticipantRow } from '@gg-meet/ui-web';
import { errorMessage } from '@/lib/api';

/** Danh sách và thao tác phòng chờ, lấy từ useLobbyRequests (meeting-core) */
export interface LobbyControls {
  requests: LobbyRequestDto[];
  admit: (userId: string) => Promise<void>;
  deny: (userId: string) => Promise<void>;
  admitAll: () => Promise<void>;
}

async function run(action: () => Promise<void>, success: string, notify: (msg: string) => void) {
  try {
    await action();
    notify(success);
  } catch (e) {
    notify(errorMessage(e));
  }
}

function DecisionButtons({ r, lobby, notify }: { r: LobbyRequestDto; lobby: LobbyControls; notify: (msg: string) => void }) {
  return (
    <>
      <button
        type="button"
        onClick={() => run(() => lobby.deny(r.userId), `Đã từ chối ${r.displayName}`, notify)}
        className="rounded-full px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-mist hover:bg-ink-3 hover:text-paper"
      >
        Từ chối
      </button>
      <button
        type="button"
        onClick={() => run(() => lobby.admit(r.userId), `Đã cho ${r.displayName} vào`, notify)}
        className="rounded-full bg-lang-vi px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-ink"
      >
        Duyệt
      </button>
    </>
  );
}

/** Mục "Đang chờ vào" trong bảng Thành viên (chỉ chủ phòng / đồng chủ phòng thấy) */
export function LobbySection({ lobby, notify }: { lobby: LobbyControls; notify: (msg: string) => void }) {
  const { requests } = lobby;
  if (requests.length === 0) return null;
  return (
    <section aria-label="Đang chờ vào">
      <div className="mt-3 mb-1 flex items-center justify-between">
        <h3 className="text-[12.5px] text-mist">Đang chờ vào ({requests.length})</h3>
        {requests.length > 1 && (
          <button
            type="button"
            onClick={() => run(lobby.admitAll, `Đã cho ${requests.length} người vào`, notify)}
            className="text-xs font-semibold text-lang-vi hover:underline"
          >
            Duyệt tất cả
          </button>
        )}
      </div>
      {requests.map((r) => (
        <ParticipantRow
          key={r.userId}
          id={r.userId}
          name={r.displayName}
          subtitle="Xin tham gia"
          micOn={false}
          camOn={false}
          hideMediaStatus
          action={<DecisionButtons r={r} lobby={lobby} notify={notify} />}
        />
      ))}
    </section>
  );
}
