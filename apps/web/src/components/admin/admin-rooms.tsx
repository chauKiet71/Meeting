'use client';

import type { AdminRoomDto, Page, RoomStatus } from '@gg-meet/shared';
import { cn } from '@gg-meet/ui-web';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import {
  Badge,
  FilterSelect,
  formatDateTime,
  Modal,
  Pagination,
  SearchBox,
  TableShell,
  td,
  th,
  useDebounced,
} from './admin-ui';

type Status = 'all' | RoomStatus;
const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'LIVE', label: 'Đang diễn ra' },
  { value: 'SCHEDULED', label: 'Chưa bắt đầu' },
  { value: 'ENDED', label: 'Đã kết thúc' },
];

const STATUS_BADGE: Record<RoomStatus, { tone: 'ok' | 'neutral' | 'warn'; label: string }> = {
  LIVE: { tone: 'ok', label: 'Đang diễn ra' },
  SCHEDULED: { tone: 'warn', label: 'Chưa bắt đầu' },
  ENDED: { tone: 'neutral', label: 'Đã kết thúc' },
};

export function AdminRooms({ onChanged }: { onChanged?: () => void }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [status, setStatus] = useState<Status>('all');
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Page<AdminRoomDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ending, setEnding] = useState<AdminRoomDto | null>(null);
  const [endBusy, setEndBusy] = useState(false);
  const [endError, setEndError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setLoading(true);
    api.admin
      .rooms({ q: query, status, page })
      .then((d) => {
        if (!current) return;
        setData(d);
        setError(null);
      })
      .catch((e: unknown) => current && setError(errorMessage(e)))
      .finally(() => current && setLoading(false));
    return () => {
      current = false;
    };
  }, [query, status, page, reload]);

  async function endRoom() {
    if (!ending) return;
    setEndBusy(true);
    setEndError(null);
    try {
      await api.admin.endRoom(ending.code);
      setEnding(null);
      setReload((n) => n + 1);
      onChanged?.();
    } catch (e) {
      setEndError(errorMessage(e));
    } finally {
      setEndBusy(false);
    }
  }

  return (
    <section aria-label="Phòng họp" className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm theo tên, mã phòng hoặc chủ phòng"
        />
        <FilterSelect
          label="Lọc trạng thái"
          value={status}
          onChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
          options={STATUS_OPTIONS}
        />
        <button
          type="button"
          onClick={() => setReload((n) => n + 1)}
          className="h-10 shrink-0 rounded-lg border-[1.5px] border-paper-2 bg-white px-3.5 text-sm font-semibold hover:border-ink"
        >
          Làm mới
        </button>
      </div>

      <TableShell loading={loading} error={error} empty={!!data && data.items.length === 0}>
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead className="border-b border-paper-2 bg-[#f7faf9]">
            <tr>
              <th className={th}>Cuộc họp</th>
              <th className={th}>Chủ phòng</th>
              <th className={th}>Trạng thái</th>
              <th className={th}>Đang kết nối</th>
              <th className={th}>Đã vào</th>
              <th className={th}>Tạo lúc</th>
              <th className={th}>
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((r) => {
              const badge = STATUS_BADGE[r.status];
              return (
                <tr key={r.id} className="border-b border-paper-2 last:border-0 hover:bg-[#fafcfb]">
                  <td className={td}>
                    <p className="max-w-64 truncate font-semibold">{r.title}</p>
                    <p className="font-mono text-[12.5px] text-muted-ink">{r.code}</p>
                  </td>
                  <td className={td}>
                    <p className="max-w-52 truncate">{r.hostName}</p>
                    <p className="max-w-52 truncate text-[12.5px] text-muted-ink">{r.hostEmail}</p>
                  </td>
                  <td className={td}>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone={badge.tone}>{badge.label}</Badge>
                      {r.translationActive && <Badge tone="info">AI phiên dịch</Badge>}
                      {r.locked && <Badge>Đã khoá</Badge>}
                    </div>
                  </td>
                  <td className={cn(td, 'tabular-nums')}>
                    {r.online === null ? <span className="text-muted-ink">–</span> : r.online.toLocaleString('vi-VN')}
                  </td>
                  <td className={cn(td, 'tabular-nums')}>{r.members.toLocaleString('vi-VN')}</td>
                  <td className={cn(td, 'whitespace-nowrap text-muted-ink')}>{formatDateTime(r.createdAt)}</td>
                  <td className={cn(td, 'text-right')}>
                    {r.status !== 'ENDED' && (
                      <button
                        type="button"
                        onClick={() => {
                          setEndError(null);
                          setEnding(r);
                        }}
                        className="h-9 rounded-lg border-[1.5px] border-[#f5c9cb] bg-white px-3.5 text-[13.5px] font-semibold text-danger hover:border-danger hover:bg-[#fdecec]"
                      >
                        Kết thúc
                      </button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </TableShell>

      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Modal open={!!ending} title="Kết thúc cuộc họp?" onClose={() => !endBusy && setEnding(null)} width={440}>
        {ending && (
          <>
            <p className="text-[14.5px] leading-relaxed text-muted-ink">
              Mọi người trong <b className="font-semibold text-ink">{ending.title}</b> ({ending.code}) sẽ bị ngắt kết nối.
              Phòng, tin nhắn chat và cấu hình phiên dịch bị xoá hẳn, không khôi phục được.
            </p>
            {endError && (
              <p role="alert" className="mt-3 text-sm text-danger">
                {endError}
              </p>
            )}
            <div className="mt-6 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={endBusy}
                onClick={() => setEnding(null)}
                className="h-10 rounded-lg px-4 text-sm font-semibold text-muted-ink hover:bg-paper hover:text-ink"
              >
                Huỷ
              </button>
              <button
                type="button"
                disabled={endBusy}
                onClick={endRoom}
                className="h-10 rounded-lg bg-danger px-4 text-sm font-semibold text-white hover:brightness-110 disabled:opacity-60"
              >
                {endBusy ? 'Đang kết thúc…' : 'Kết thúc cuộc họp'}
              </button>
            </div>
          </>
        )}
      </Modal>
    </section>
  );
}
