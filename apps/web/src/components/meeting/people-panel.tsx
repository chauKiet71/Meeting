'use client';

import { isPrivileged, type MemberRole } from '@gg-meet/shared';
import { handRaisedAt, isSpeaker, parseRole, useMyRole } from '@gg-meet/meeting-core';
import { Menu, ParticipantRow, type MenuItem } from '@gg-meet/ui-web';
import { useParticipants } from '@livekit/components-react';
import { RoomEvent, type Participant } from 'livekit-client';
import { useMemo, useState } from 'react';
import { api, errorMessage, ROLE_LABEL } from '@/lib/api';
import { LobbySection, type LobbyControls } from './lobby-requests';

/** Giới hạn số dòng hiển thị để danh sách 1000 người vẫn mượt */
const MAX_ROWS = 200;

/** Cập nhật danh sách khi có người vào/ra, giơ tay, đổi vai trò, bật/tắt mic, camera */
const UPDATE_ON = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.ParticipantAttributesChanged,
  RoomEvent.ParticipantMetadataChanged,
  RoomEvent.ParticipantNameChanged,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.LocalTrackPublished,
  RoomEvent.LocalTrackUnpublished,
];

interface Row {
  p: Participant;
  name: string;
  role: MemberRole;
  raisedAt: number | null;
  speaker: boolean;
}

export function PeoplePanel({
  code,
  notify,
  lobby,
}: {
  code: string;
  notify: (msg: string) => void;
  /** Phòng chờ, chỉ truyền cho chủ phòng / đồng chủ phòng */
  lobby: LobbyControls | null;
}) {
  const participants = useParticipants({ updateOnlyOn: UPDATE_ON });
  const myRole = useMyRole();
  const privileged = isPrivileged(myRole);
  const [query, setQuery] = useState('');

  const rows = useMemo<Row[]>(
    () =>
      participants
        .filter((p) => !p.isAgent)
        .map((p) => ({
        p,
        name: p.name || p.identity,
        role: parseRole(p.metadata),
        raisedAt: handRaisedAt(p.attributes),
        speaker: isSpeaker(p.attributes),
      })),
    [participants],
  );

  const q = query.trim().toLowerCase();
  const filtered = q ? rows.filter((r) => r.name.toLowerCase().includes(q)) : rows;
  const raised = filtered.filter((r) => r.raisedAt !== null).sort((a, b) => a.raisedAt! - b.raisedAt!);
  const others = filtered.filter((r) => r.raisedAt === null);

  async function run(action: () => Promise<unknown>, success: string) {
    try {
      await action();
      notify(success);
    } catch (e) {
      notify(errorMessage(e));
    }
  }

  const allowSpeak = (r: Row, allowed: boolean) =>
    run(
      () => api.participants.allowSpeak(code, r.p.identity, allowed),
      allowed ? `Đã cho ${r.name} phát biểu` : `Đã thu quyền nói của ${r.name}`,
    );

  function menuItems(r: Row): MenuItem[] {
    // Không có tùy chọn cho chính mình và cho chủ phòng
    if (!privileged || r.p.isLocal || r.role === 'HOST') return [];
    const items: MenuItem[] = [];
    if (r.role === 'MEMBER') {
      items.push({ label: r.speaker ? 'Thu quyền nói' : 'Cho phát biểu', onSelect: () => allowSpeak(r, !r.speaker) });
    }
    if (myRole === 'HOST') {
      const toCoHost = r.role !== 'CO_HOST';
      items.push({
        label: toCoHost ? 'Đặt làm đồng chủ phòng' : 'Bỏ đồng chủ phòng',
        onSelect: () =>
          run(
            () => api.participants.setRole(code, r.p.identity, toCoHost ? 'CO_HOST' : 'MEMBER'),
            toCoHost ? `${r.name} đã là đồng chủ phòng` : `${r.name} không còn là đồng chủ phòng`,
          ),
      });
    }
    if (!(myRole === 'CO_HOST' && r.role === 'CO_HOST')) {
      items.push({
        label: 'Mời ra khỏi phòng',
        confirmLabel: 'Bấm lần nữa để mời ra',
        tone: 'danger',
        onSelect: () => run(() => api.participants.remove(code, r.p.identity), `Đã mời ${r.name} ra khỏi phòng`),
      });
    }
    return items;
  }

  function renderRow(r: Row, quickSpeak = false) {
    const subtitle = [
      r.role !== 'MEMBER' ? ROLE_LABEL[r.role] : null,
      r.speaker && r.role === 'MEMBER' ? 'Được phát biểu' : null,
      r.p.isLocal ? 'là bạn' : null,
    ]
      .filter(Boolean)
      .join(', ');
    const items = menuItems(r);
    return (
      <ParticipantRow
        key={r.p.identity}
        id={r.p.identity}
        name={r.name}
        subtitle={subtitle || undefined}
        micOn={r.p.isMicrophoneEnabled}
        camOn={r.p.isCameraEnabled}
        handRaised={r.raisedAt !== null}
        hideMediaStatus={quickSpeak}
        action={
          privileged && (items.length > 0 || quickSpeak) ? (
            <>
              {quickSpeak && r.role === 'MEMBER' && !r.speaker && (
                <button
                  type="button"
                  onClick={() => allowSpeak(r, true)}
                  className="rounded-full bg-lang-vi px-2.5 py-1 text-xs font-semibold whitespace-nowrap text-ink"
                >
                  Cho phát biểu
                </button>
              )}
              <Menu label={`Tùy chọn cho ${r.name}`} items={items} />
            </>
          ) : undefined
        }
      />
    );
  }

  return (
    <>
      <input
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder={`Tìm trong ${participants.length} người`}
        aria-label="Tìm thành viên"
        className="mx-4 mt-3 mb-1 h-[38px] rounded-[10px] border border-line bg-ink px-3 outline-none focus:border-mist"
      />
      <div className="flex-1 overflow-y-auto px-4 pb-24">
        {lobby && <LobbySection lobby={lobby} notify={notify} />}
        {raised.length > 0 && (
          <section aria-label="Đang giơ tay">
            <h3 className="mt-3 mb-1 text-[12.5px] text-mist">Đang giơ tay ({raised.length})</h3>
            {raised.map((r) => renderRow(r, true))}
          </section>
        )}
        <section aria-label="Trong phòng">
          <h3 className="mt-3 mb-1 text-[12.5px] text-mist">Trong phòng ({others.length})</h3>
          {others.slice(0, MAX_ROWS).map((r) => renderRow(r))}
        </section>
        {others.length > MAX_ROWS && (
          <p className="mt-3 text-[12.5px] text-mist">
            Đang hiện {MAX_ROWS} trên {others.length} người. Tìm theo tên để thấy người khác.
          </p>
        )}
        {filtered.length === 0 && <p className="mt-3 text-sm text-mist">Không có ai trùng với “{query}”.</p>}
      </div>
    </>
  );
}
