'use client';

import { createRoomSchema, roomCodeSchema, type RoomDto, type UserDto } from '@gg-meet/shared';
import { Avatar, Brand, Button, cn } from '@gg-meet/ui-web';
import { Plus } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { api, errorMessage, goToLogin, isUnauthorized } from '@/lib/api';

const inputRow =
  'flex h-[52px] min-w-0 flex-1 overflow-hidden rounded-[14px] border-[1.5px] border-paper-2 bg-white focus-within:border-ink';
const inputClass = 'min-w-0 flex-1 bg-transparent px-4 text-ink outline-none placeholder:text-[#8aa29e]';

function whenLabel(room: RoomDto) {
  if (room.status === 'LIVE') return { big: 'Đang họp', small: 'tham gia ngay' };
  const d = new Date(room.createdAt);
  return {
    big: d.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }),
    small: d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit' }),
  };
}

export function HomeView() {
  const router = useRouter();
  const [me, setMe] = useState<UserDto | null>(null);
  const [rooms, setRooms] = useState<RoomDto[] | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([api.auth.me(), api.rooms.list()])
      .then(([user, list]) => {
        setMe(user);
        setRooms(list);
      })
      .catch((e: unknown) => {
        if (isUnauthorized(e)) void goToLogin();
        else setRooms([]);
      });
  }, []);

  async function onCreate(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const parsed = createRoomSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) return setCreateError(parsed.error.issues[0]?.message ?? 'Nhập tên cuộc họp');
    setCreateError(null);
    setCreating(true);
    try {
      const room = await api.rooms.create(parsed.data);
      router.push(`/r/${room.code}`);
    } catch (err) {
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
    router.push(`/r/${parsed.data}`);
  }

  async function copyLink(code: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/r/${code}`);
    setCopied(code);
    setTimeout(() => setCopied((c) => (c === code ? null : c)), 2000);
  }

  async function logout() {
    await api.auth.logout().catch(() => undefined);
    window.location.assign('/login');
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
      </header>

      <main className="mx-auto grid w-full max-w-[1240px] gap-12 px-5 py-10 sm:px-10 sm:py-14 xl:grid-cols-[1.1fr_1fr] xl:gap-14">
        <section>
          <h1 className="max-w-[14ch] text-[clamp(32px,4vw,44px)] leading-[1.16] font-extrabold tracking-[-0.03em]">
            {me ? `Chào ${me.displayName}, hôm nay họp với ai?` : 'Hôm nay họp với ai?'}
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
          {rooms === null && <p className="text-muted-ink">Đang tải…</p>}
          {rooms?.length === 0 && (
            <p className="border-y border-paper-2 py-6 text-muted-ink">
              Chưa có cuộc họp nào. Tạo cuộc họp đầu tiên rồi gửi link cho mọi người.
            </p>
          )}
          {rooms && rooms.length > 0 && (
            <ul className="border-b border-paper-2">
              {rooms.map((room) => {
                const when = whenLabel(room);
                return (
                  <li
                    key={room.id}
                    className="grid grid-cols-[88px_1fr] items-center gap-x-4 gap-y-2.5 border-t border-paper-2 py-4 sm:grid-cols-[88px_1fr_auto]"
                  >
                    <div className="text-[13px] leading-tight text-muted-ink">
                      <b className="block text-[19px] tracking-[-0.02em] whitespace-nowrap text-ink">{when.big}</b>
                      {when.small}
                    </div>
                    <div className="min-w-0">
                      <h3 className="truncate text-[15.5px] font-semibold">{room.title}</h3>
                      <p className="mt-0.5 text-[13px] text-muted-ink">
                        {room.hostId === me?.id ? 'Bạn là chủ phòng' : `Chủ phòng: ${room.hostName}`}, mã {room.code}
                      </p>
                    </div>
                    <div className="col-start-2 flex gap-2 sm:col-start-auto">
                      <Button variant="outline" size="sm" onClick={() => copyLink(room.code)}>
                        {copied === room.code ? 'Đã sao chép' : 'Sao chép link'}
                      </Button>
                      <Link
                        href={`/r/${room.code}`}
                        className={cn(
                          'inline-flex h-9 items-center rounded-lg px-3.5 text-[13.5px] font-semibold',
                          room.status === 'LIVE' ? 'bg-ink text-paper' : 'border-[1.5px] border-paper-2 bg-white',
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
