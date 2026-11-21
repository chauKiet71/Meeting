'use client';

import { createRoomSchema, roomCodeSchema, type RoomDto, type UserDto } from '@gg-meet/shared';
import { Avatar, Brand, Button, cn } from '@gg-meet/ui-web';
import { Check, Link2, Plus, Video } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, goToLogin, isUnauthorized } from '@/lib/api';

const inputRow =
  'flex h-[52px] min-w-0 flex-1 overflow-hidden rounded-[14px] border-[1.5px] border-paper-2 bg-white focus-within:border-ink';
const inputClass = 'min-w-0 flex-1 bg-transparent px-4 text-ink outline-none placeholder:text-[#8aa29e]';

function createdLabel(room: RoomDto) {
  const d = new Date(room.createdAt);
  const time = d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
  const date = d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' });
  return `${room.status === 'ENDED' ? 'Đã kết thúc' : 'Tạo lúc'} ${time}, ${date}`;
}

/** Cuộc họp đang diễn ra lên đầu, các phòng còn lại giữ nguyên thứ tự */
function sortRooms(rooms: RoomDto[]) {
  return [...rooms].sort((a, b) => Number(b.status === 'LIVE') - Number(a.status === 'LIVE'));
}

/** Trạng thái đăng nhập lấy sẵn trên server (app/page.tsx) để render đúng ngay lần đầu */
export interface HomeInitial {
  user: UserDto | null;
  rooms: RoomDto[] | null;
  /** Có cookie nhưng đã hết hạn: cần xoá để /login không chuyển ngược về trang chủ */
  staleCookie: boolean;
}

export function HomeView({ initial }: { initial?: HomeInitial }) {
  const router = useRouter();
  const [me, setMe] = useState<UserDto | null>(initial?.user ?? null);
  /** Khách chưa đăng nhập vẫn xem được trang chủ; các thao tác sẽ dẫn tới /login */
  const [guest, setGuest] = useState(initial ? !initial.user : false);
  const [rooms, setRooms] = useState<RoomDto[] | null>(initial?.rooms ?? null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (initial) {
      // Server đã biết trạng thái, không cần gọi lại api (tránh nháy giao diện)
      if (initial.staleCookie) void api.auth.logout().catch(() => undefined);
      return;
    }
    // Dự phòng: server không gọi được api thì trình duyệt tự tải
    Promise.all([api.auth.me(), api.rooms.list()])
      .then(([user, list]) => {
        setMe(user);
        setRooms(list);
      })
      .catch((e: unknown) => {
        if (isUnauthorized(e)) {
          // Xoá cookie cũ (nếu hết hạn) để /login không bị chuyển ngược về trang chủ
          void api.auth.logout().catch(() => undefined);
          setGuest(true);
        } else setRooms([]);
      });
  // eslint-disable-next-line react-hooks/exhaustive-deps -- chỉ chạy một lần khi mở trang
  }, []);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    // Chưa đăng nhập: chuyển tới trang đăng nhập, xong quay lại trang chủ để tạo
    if (guest) return goToLogin('/');
    const parsed = createRoomSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setCreateError(parsed.error.issues[0]?.message ?? 'Nhập tên cuộc họp');
    setCreateError(null);
    setCreating(true);
    try {
      const room = await api.rooms.create(parsed.data);
      router.push(`/r/${room.code}`);
    } catch (err) {
      // Bấm trước khi trang kịp biết là khách, hoặc phiên vừa hết hạn
      if (isUnauthorized(err)) return goToLogin('/');
      setCreateError(errorMessage(err));
      setCreating(false);
    }
  }

  function onJoin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const raw = String(new FormData(e.currentTarget).get('code') ?? '');
    // Cho phép dán cả đường link cuộc họp
    const parsed = roomCodeSchema.safeParse(raw.split('/').pop() ?? '');
    if (!parsed.success) return setJoinError(parsed.error.issues[0]?.message ?? 'Mã không hợp lệ');
    setJoinError(null);
    // Chưa đăng nhập: đăng nhập xong vào thẳng phòng này
    if (guest) return goToLogin(`/r/${parsed.data}`);
    router.push(`/r/${parsed.data}`);
  }

  async function copyLink(code: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/r/${code}`);
    setCopied(code);
    setTimeout(() => setCopied((c) => (c === code ? null : c)), 2000);
  }

  async function logout() {
    await api.auth.logout().catch(() => undefined);
    window.location.assign('/');
  }

  return (
    <div className="flex min-h-dvh flex-col bg-paper text-ink">
      <header className="flex items-center justify-between border-b border-paper-2 px-5 py-4 sm:px-10">
        <Brand tone="light" />
        {me && (
          <div className="flex items-center gap-3 text-sm font-semibold">
            <Avatar name={me.displayName} seed={me.id} />
            <span className="hidden sm:inline">{me.displayName}</span>
            <Button variant="outline" size="sm" onClick={logout}>
              Đăng xuất
            </Button>
          </div>
        )}
        {guest && (
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Link href="/login" className="rounded-lg px-3.5 py-2 hover:bg-paper-2">
              Đăng nhập
            </Link>
            <Link href="/register" className="rounded-lg bg-ink px-3.5 py-2 text-paper hover:bg-ink-3">
              Tạo tài khoản
            </Link>
          </div>
        )}
      </header>

      <main className="mx-auto grid w-full max-w-[1240px] gap-12 px-5 py-10 sm:px-10 sm:py-14 xl:grid-cols-[1.1fr_1fr] xl:gap-14">
        <section>
          <h1 className="max-w-[14ch] text-[clamp(32px,4vw,44px)] leading-[1.16] font-extrabold tracking-[-0.03em]">
            {me ? `Chào ${me.displayName}, bắt đầu cuộc họp nào!` : 'Bắt đầu cuộc họp nào!'}
          </h1>
          <p className="mt-3 max-w-[44ch] text-[16.5px] text-muted-ink">
            Tạo cuộc họp mới rồi gửi link cho mọi người, hoặc nhập mã để vào phòng có sẵn.
          </p>

          <form onSubmit={onCreate} className="mt-8" noValidate>
            <label htmlFor="title" className="mb-1.5 block text-[13.5px] font-semibold">
              Cuộc họp mới
            </label>
            <div className="flex flex-wrap gap-3">
              <div className={inputRow}>
                <input id="title" name="title" placeholder="Tên cuộc họp" className={inputClass} maxLength={120} />
              </div>
              <Button type="submit" size="lg" disabled={creating}>
                <Plus size={20} aria-hidden />
                {creating ? 'Đang tạo…' : 'Tạo cuộc họp'}
              </Button>
            </div>
            {createError && <p className="mt-2 text-sm text-danger">{createError}</p>}
          </form>

          <form onSubmit={onJoin} className="mt-6" noValidate>
            <label htmlFor="code" className="mb-1.5 block text-[13.5px] font-semibold">
              Vào bằng mã
            </label>
            <div className={inputRow}>
              <input id="code" name="code" placeholder="Ví dụ hpq-tqzm-781" className={inputClass} autoComplete="off" />
              <button type="submit" className="px-[18px] font-semibold whitespace-nowrap text-ink">
                Vào phòng
              </button>
            </div>
            {joinError && <p className="mt-2 text-sm text-danger">{joinError}</p>}
          </form>
        </section>

        <section aria-labelledby="recent">
          <h2 id="recent" className="mb-3 text-[15px] font-bold">
            Cuộc họp gần đây
          </h2>
          {guest && (
            <p className="border-y border-paper-2 py-6 text-muted-ink">
              <Link href="/login" className="font-semibold text-ink underline underline-offset-[3px]">
                Đăng nhập
              </Link>{' '}
              để xem các cuộc họp của bạn.
            </p>
          )}
          {!guest && rooms === null && <p className="text-muted-ink">Đang tải…</p>}
          {rooms?.length === 0 && (
            <p className="border-y border-paper-2 py-6 text-muted-ink">
              Chưa có cuộc họp nào. Tạo cuộc họp mới rồi gửi link cho mọi người.
            </p>
          )}
          {rooms && rooms.length > 0 && (
            <ul className="flex flex-col gap-2.5">
              {sortRooms(rooms).map((room) => {
                const live = room.status === 'LIVE';
                return (
                  <li
                    key={room.id}
                    className={cn(
                      'flex flex-wrap items-center gap-x-4 gap-y-3 rounded-2xl border-[1.5px] bg-white p-3.5 pr-4 transition-colors',
                      live ? 'border-ok/40' : 'border-paper-2 hover:border-mist',
                    )}
                  >
                    <div
                      className={cn(
                        'grid size-11 shrink-0 place-items-center rounded-xl',
                        live ? 'bg-ok/15 text-[#1f8a5a]' : 'bg-paper text-muted-ink',
                      )}
                    >
                      <Video size={20} aria-hidden />
                    </div>
                    <div className="min-w-0 flex-1">
                      <h3 className="line-clamp-2 text-[15.5px] leading-snug font-semibold break-words sm:line-clamp-1" title={room.title}>
                        {room.title}
                      </h3>
                      {live ? (
                        <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-semibold text-[#1f8a5a]">
                          <span className="relative flex size-2" aria-hidden>
                            <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-60" />
                            <span className="relative inline-flex size-2 rounded-full bg-ok" />
                          </span>
                          Đang diễn ra
                        </p>
                      ) : (
                        <p className="mt-0.5 text-[13px] text-muted-ink">{createdLabel(room)}</p>
                      )}
                    </div>
                    <div className="ml-auto flex shrink-0 gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="w-9 px-0"
                        onClick={() => copyLink(room.code)}
                        title={copied === room.code ? 'Đã sao chép' : 'Sao chép liên kết'}
                        aria-label={copied === room.code ? 'Đã sao chép' : 'Sao chép liên kết'}
                      >
                        {copied === room.code ? <Check size={16} aria-hidden /> : <Link2 size={17} className="-rotate-45" aria-hidden />}
                      </Button>
                      <Link
                        href={`/r/${room.code}`}
                        className={cn(
                          'inline-flex h-9 items-center rounded-lg px-3.5 text-[13.5px] font-semibold',
                          live ? 'bg-ink text-paper hover:bg-ink-3' : 'border-[1.5px] border-paper-2 bg-white hover:border-ink',
                        )}
                      >
                        Tham gia
                      </Link>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </main>
    </div>
  );
}
