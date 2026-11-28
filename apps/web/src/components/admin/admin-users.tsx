'use client';

import type { AdminUpdateUserInput, AdminUserDto, Page } from '@gg-meet/shared';
import { Avatar, cn } from '@gg-meet/ui-web';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';
import {
  Badge,
  FilterSelect,
  formatDate,
  formatDuration,
  Modal,
  Pagination,
  SearchBox,
  TableShell,
  td,
  th,
  useDebounced,
} from './admin-ui';

type Status = 'all' | 'active' | 'disabled' | 'admin';
const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'all', label: 'Tất cả' },
  { value: 'active', label: 'Đang hoạt động' },
  { value: 'disabled', label: 'Đã khoá' },
  { value: 'admin', label: 'Quản trị viên' },
];

/** Thanh mức dùng AI phiên dịch: đỏ khi đã hết hạn mức */
function QuotaBar({ user }: { user: AdminUserDto }) {
  const limit = user.translationLimitSec;
  const used = user.translationUsedSec;
  const ratio = limit === null ? 0 : limit === 0 ? 1 : Math.min(1, used / limit);
  return (
    <div className="min-w-40">
      <div className="flex justify-between gap-2 text-[13px]">
        <span className="font-semibold">{formatDuration(used)}</span>
        <span className="text-muted-ink">{limit === null ? 'Không giới hạn' : `/ ${formatDuration(limit)}`}</span>
      </div>
      {limit !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper">
          <div
            className={cn('h-full rounded-full', ratio >= 1 ? 'bg-danger' : ratio >= 0.8 ? 'bg-lang-vi' : 'bg-ok')}
            style={{ width: `${ratio * 100}%` }}
          />
        </div>
      )}
    </div>
  );
}

export function AdminUsers({ meId }: { meId: string }) {
  const [q, setQ] = useState('');
  const query = useDebounced(q.trim());
  const [status, setStatus] = useState<Status>('all');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Page<AdminUserDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<AdminUserDto | null>(null);

  useEffect(() => {
    // Bỏ kết quả của request cũ nếu người dùng đã đổi bộ lọc
    let current = true;
    setLoading(true);
    api.admin
      .users({ q: query, status, page })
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
  }, [query, status, page]);

  const onUpdated = (u: AdminUserDto) => {
    setSelected(u);
    setData((d) => d && { ...d, items: d.items.map((x) => (x.id === u.id ? u : x)) });
  };

  return (
    <section aria-label="Người dùng" className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-3">
        <SearchBox
          value={q}
          onChange={(v) => {
            setQ(v);
            setPage(1);
          }}
          placeholder="Tìm theo email hoặc tên"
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
      </div>

      <TableShell loading={loading} error={error} empty={!!data && data.items.length === 0}>
        <table className="w-full min-w-[860px] border-collapse text-sm">
          <thead className="border-b border-paper-2 bg-[#f7faf9]">
            <tr>
              <th className={th}>Người dùng</th>
              <th className={th}>Trạng thái</th>
              <th className={th}>AI phiên dịch</th>
              <th className={th}>Phòng đã tạo</th>
              <th className={th}>Ngày tạo</th>
              <th className={th}>
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data?.items.map((u) => (
              <tr key={u.id} className="border-b border-paper-2 last:border-0 hover:bg-[#fafcfb]">
                <td className={td}>
                  <div className="flex items-center gap-3">
                    <Avatar name={u.displayName} seed={u.id} size={34} />
                    <div className="min-w-0">
                      <p className="truncate font-semibold">
                        {u.displayName}
                        {u.id === meId && <span className="ml-1.5 font-normal text-muted-ink">(bạn)</span>}
                      </p>
                      <p className="truncate text-[13px] text-muted-ink">{u.email}</p>
                    </div>
                  </div>
                </td>
                <td className={td}>
                  <div className="flex flex-wrap gap-1.5">
                    {u.disabledAt ? <Badge tone="danger">Đã khoá</Badge> : <Badge tone="ok">Hoạt động</Badge>}
                    {u.role === 'ADMIN' && <Badge tone="info">Quản trị</Badge>}
                    {u.hasGoogle && <Badge>Google</Badge>}
                  </div>
                </td>
                <td className={td}>
                  <QuotaBar user={u} />
                </td>
                <td className={cn(td, 'tabular-nums')}>{u.hostedRooms}</td>
                <td className={cn(td, 'whitespace-nowrap text-muted-ink')}>{formatDate(u.createdAt)}</td>
                <td className={cn(td, 'text-right')}>
                  <button
                    type="button"
                    onClick={() => setSelected(u)}
                    className="h-9 rounded-lg border-[1.5px] border-paper-2 bg-white px-3.5 text-[13.5px] font-semibold hover:border-ink"
                  >
                    Quản lý
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </TableShell>

      {data && data.total > 0 && <Pagination page={data.page} pageSize={data.pageSize} total={data.total} onPage={setPage} />}

      <Modal open={!!selected} title="Quản lý tài khoản" onClose={() => setSelected(null)}>
        {selected && <UserManager user={selected} isMe={selected.id === meId} onUpdated={onUpdated} />}
      </Modal>
    </section>
  );
}

function UserManager({
  user,
  isMe,
  onUpdated,
}: {
  user: AdminUserDto;
  isMe: boolean;
  onUpdated: (u: AdminUserDto) => void;
}) {
  const [minutes, setMinutes] = useState(user.translationLimitSec === null ? '' : String(Math.round(user.translationLimitSec / 60)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [confirmLock, setConfirmLock] = useState(false);

  async function update(input: AdminUpdateUserInput, done: string) {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const u = await api.admin.updateUser(user.id, input);
      onUpdated(u);
      setMinutes(u.translationLimitSec === null ? '' : String(Math.round(u.translationLimitSec / 60)));
      setNotice(done);
      setConfirmLock(false);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  const minutesValue = Number(minutes);
  const minutesValid = minutes.trim() !== '' && Number.isInteger(minutesValue) && minutesValue >= 0;
  const section = 'rounded-xl border border-paper-2 p-4';
  const smallBtn =
    'h-9 rounded-lg border-[1.5px] border-paper-2 bg-white px-3 text-[13.5px] font-semibold hover:border-ink disabled:pointer-events-none disabled:opacity-50';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-3">
        <Avatar name={user.displayName} seed={user.id} size={44} />
        <div className="min-w-0">
          <p className="truncate font-bold">{user.displayName}</p>
          <p className="truncate text-sm text-muted-ink">{user.email}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {user.disabledAt ? <Badge tone="danger">Khoá từ {formatDate(user.disabledAt)}</Badge> : <Badge tone="ok">Hoạt động</Badge>}
        {user.role === 'ADMIN' && <Badge tone="info">Quản trị viên</Badge>}
        <Badge>{[user.hasPassword && 'Mật khẩu', user.hasGoogle && 'Google'].filter(Boolean).join(' + ') || 'Chưa có cách đăng nhập'}</Badge>
        <Badge>Tạo ngày {formatDate(user.createdAt)}</Badge>
      </div>

      <div className={section}>
        <h3 className="text-sm font-bold">Thời gian AI phiên dịch</h3>
        <div className="mt-3">
          <QuotaBar user={user} />
        </div>
        <form
          className="mt-4 flex flex-wrap items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (minutesValid) void update({ translationLimitMin: minutesValue }, `Đã đặt hạn mức ${minutesValue} phút`);
          }}
        >
          <label className="flex-1 basis-32">
            <span className="mb-1 block text-xs font-semibold text-muted-ink">Hạn mức (phút)</span>
            <input
              inputMode="numeric"
              value={minutes}
              onChange={(e) => setMinutes(e.target.value.replace(/[^\d]/g, ''))}
              placeholder={user.translationLimitSec === null ? 'Không giới hạn' : '0'}
              className="h-9 w-full rounded-lg border-[1.5px] border-paper-2 px-3 text-sm outline-none focus:border-ink"
            />
          </label>
          <button type="submit" disabled={busy || !minutesValid} className={cn(smallBtn, 'border-ink bg-ink text-white hover:bg-ink-2')}>
            Đặt hạn mức
          </button>
        </form>
        <div className="mt-2 flex flex-wrap gap-2">
          {[60, 300, 1000].map((m) => (
            <button
              key={m}
              type="button"
              disabled={busy || user.translationLimitSec === null}
              onClick={() => update({ addTranslationMin: m }, `Đã cộng thêm ${m} phút`)}
              className={smallBtn}
            >
              +{m} phút
            </button>
          ))}
          <button
            type="button"
            disabled={busy || user.translationLimitSec === null}
            onClick={() => update({ translationLimitMin: null }, 'Đã bỏ giới hạn')}
            className={smallBtn}
          >
            Không giới hạn
          </button>
          <button
            type="button"
            disabled={busy || user.translationUsedSec === 0}
            onClick={() => update({ resetTranslationUsage: true }, 'Đã xoá số phút đã dùng')}
            className={smallBtn}
          >
            Xoá số đã dùng
          </button>
        </div>
      </div>

      <div className={cn(section, 'flex items-center justify-between gap-4')}>
        <div>
          <h3 className="text-sm font-bold">Quyền quản trị</h3>
          <p className="mt-0.5 text-[13px] text-muted-ink">
            {isMe ? 'Không thể tự bỏ quyền của chính mình' : 'Vào được trang quản trị này'}
          </p>
        </div>
        <button
          type="button"
          disabled={busy || isMe}
          onClick={() =>
            update(
              { role: user.role === 'ADMIN' ? 'USER' : 'ADMIN' },
              user.role === 'ADMIN' ? 'Đã bỏ quyền quản trị' : 'Đã cấp quyền quản trị',
            )
          }
          className={smallBtn}
        >
          {user.role === 'ADMIN' ? 'Bỏ quyền' : 'Cấp quyền'}
        </button>
      </div>

      <div className={cn(section, user.disabledAt ? 'border-[#bfe6d1]' : 'border-[#f5c9cb]')}>
        <div className="flex items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-bold">{user.disabledAt ? 'Mở khoá tài khoản' : 'Khoá tài khoản'}</h3>
            <p className="mt-0.5 text-[13px] text-muted-ink">
              {isMe
                ? 'Không thể tự khoá tài khoản của chính mình'
                : user.disabledAt
                  ? 'Cho phép đăng nhập và dùng Go Meet trở lại'
                  : 'Đăng xuất ngay, không đăng nhập được và bị ngắt khỏi cuộc họp đang tham gia'}
            </p>
          </div>
          {user.disabledAt ? (
            <button type="button" disabled={busy} onClick={() => update({ disabled: false }, 'Đã mở khoá')} className={smallBtn}>
              Mở khoá
            </button>
          ) : (
            !confirmLock && (
              <button
                type="button"
                disabled={busy || isMe}
                onClick={() => setConfirmLock(true)}
                className={cn(smallBtn, 'border-danger text-danger hover:border-danger hover:bg-[#fdecec]')}
              >
                Khoá
              </button>
            )
          )}
        </div>
        {confirmLock && !user.disabledAt && (
          <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-paper-2 pt-3">
            <span className="mr-auto text-[13px] font-semibold">Khoá tài khoản {user.email}?</span>
            <button type="button" disabled={busy} onClick={() => setConfirmLock(false)} className={smallBtn}>
              Huỷ
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => update({ disabled: true }, 'Đã khoá tài khoản')}
              className={cn(smallBtn, 'border-danger bg-danger text-white hover:brightness-110')}
            >
              {busy ? 'Đang khoá…' : 'Khoá tài khoản'}
            </button>
          </div>
        )}
      </div>

      <p role="status" className={cn('min-h-5 text-sm', error ? 'text-danger' : 'text-[#1f7a50]')}>
        {error ?? notice}
      </p>
    </div>
  );
}
