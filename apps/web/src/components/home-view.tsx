'use client';

import { createRoomSchema, roomCodeSchema, type RoomDto, type UserDto } from '@gg-meet/shared';
import { Avatar, Brand, cn } from '@gg-meet/ui-web';
import { Check, Clock, Link2, LogIn, Plus, Users, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type FormEvent } from 'react';
import { SiteFooter } from '@/components/site-footer';
import { api, errorMessage, goToLogin, isUnauthorized } from '@/lib/api';

/** Xanh đậm hơn --color-ok để chữ xanh trên nền trắng (và chữ trắng trên nút xanh) đủ tương phản; trùng #1f8f5c trong class bên dưới */
const OK_INK = '#1f8f5c';

/**
 * Hai thông tin về phòng họp, chạy lần lượt phía trên lời chào.
 * Nền trắng: chữ dùng bản đậm của màu (màu gốc quá nhạt), ô biểu tượng dùng bản rất nhạt.
 */
const FACTS: { icon: LucideIcon; color: string; bg: string; text: string }[] = [
  { icon: Users, color: '#2f62c9', bg: '#eef3ff', text: 'Tối đa 1.000 người mỗi phòng' },
  { icon: Clock, color: OK_INK, bg: '#e7f6ee', text: 'Không giới hạn thời gian cuộc họp' },
];

const LANGS = [
  { label: 'Việt', color: 'var(--color-lang-vi)', zh: false },
  { label: '中文', color: 'var(--color-lang-zh)', zh: true },
  { label: 'English', color: 'var(--color-lang-en)', zh: false },
  { label: '日本語', color: 'var(--color-lang-ja)', zh: true },
];

/** Lấy mã phòng nếu người dùng nhập mã hoặc dán cả link cuộc họp */
function parseCode(raw: string) {
  const parsed = roomCodeSchema.safeParse(raw.trim().split('/').pop() ?? '');
  return parsed.success ? parsed.data : null;
}

function startedAt(room: RoomDto) {
  return new Date(room.createdAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
}

/** Gõ từng chữ, xoay vòng các thông tin; không chạy hiệu ứng khi người dùng chọn giảm chuyển động */
function FactTicker() {
  const [index, setIndex] = useState(0);
  const [shown, setShown] = useState(FACTS[0]!.text);

  useEffect(() => {
    const text = FACTS[index]!.text;
    let typing: ReturnType<typeof setInterval> | undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setShown(text);
    } else {
      const chars = [...text];
      let n = 0;
      setShown('');
      typing = setInterval(() => {
        n += 1;
        setShown(chars.slice(0, n).join(''));
        if (n >= chars.length) clearInterval(typing);
      }, 45);
    }
    const next = setTimeout(() => setIndex((i) => (i + 1) % FACTS.length), 4400);
    return () => {
      clearTimeout(next);
      clearInterval(typing);
    };
  }, [index]);

  const fact = FACTS[index]!;
  const Icon = fact.icon;
  return (
    <>
      <p className="sr-only">{FACTS.map((f) => f.text).join('. ')}.</p>
      <div aria-hidden className="flex min-h-7 items-center justify-center gap-2.5" style={{ color: fact.color }}>
        <span className="grid size-[26px] shrink-0 place-items-center rounded-[7px]" style={{ background: fact.bg }}>
          <Icon size={16} strokeWidth={2.2} />
        </span>
        <p className="min-w-0 truncate text-[15.5px] font-medium">{shown}</p>
      </div>
    </>
  );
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
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [showAllLive, setShowAllLive] = useState(false);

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

  /** Một ô cho cả hai việc: nhận ra mã phòng (hoặc link) thì vào phòng, còn lại là tên cuộc họp mới */
  const code = parseCode(value);
  const title = value.trim();
  /** Cuộc họp đang diễn ra, mới nhất trước; mặc định chỉ hiện một để trang giữ một trọng tâm */
  const liveRooms = (rooms ?? [])
    .filter((r) => r.status === 'LIVE')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const visibleRooms = showAllLive ? liveRooms : liveRooms.slice(0, 1);
  const hiddenCount = liveRooms.length - visibleRooms.length;

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (code) {
      setError(null);
      // Chưa đăng nhập: đăng nhập xong vào thẳng phòng này
      if (guest) return goToLogin(`/r/${code}`);
      return router.push(`/r/${code}`);
    }
    // Chưa đăng nhập: chuyển tới trang đăng nhập, xong quay lại trang chủ để tạo
    if (guest) return goToLogin('/');
    const parsed = createRoomSchema.safeParse({ title: value });
    if (!parsed.success) return setError(parsed.error.issues[0]?.message ?? 'Nhập tên cuộc họp');
    setError(null);
    setCreating(true);
    try {
      const room = await api.rooms.create(parsed.data);
      router.push(`/r/${room.code}`);
    } catch (err) {
      // Bấm trước khi trang kịp biết là khách, hoặc phiên vừa hết hạn
      if (isUnauthorized(err)) return goToLogin('/');
      setError(errorMessage(err));
      setCreating(false);
    }
  }

  async function copyLink(roomCode: string) {
    await navigator.clipboard.writeText(`${window.location.origin}/r/${roomCode}`);
    setCopied(roomCode);
    setTimeout(() => setCopied((c) => (c === roomCode ? null : c)), 2000);
  }

  async function logout() {
    await api.auth.logout().catch(() => undefined);
    window.location.assign('/');
  }

  const pad = 'px-5 sm:px-[clamp(20px,6vw,96px)]';
  const strong = 'font-semibold text-ink';

  return (
    <div className="flex min-h-dvh flex-col bg-white text-ink">
      <header className={cn('flex items-center justify-between border-b border-paper-2 py-5', pad)}>
        <Brand tone="light" />
        {me && (
          <div className="flex items-center gap-3 text-sm font-semibold text-muted-ink">
            {me.role === 'ADMIN' && (
              <Link href="/admin" className="rounded-lg px-2.5 py-1.5 hover:bg-paper hover:text-ink">
                Quản trị
              </Link>
            )}
            <Avatar name={me.displayName} seed={me.id} size={30} />
            <span className="hidden sm:inline">{me.displayName}</span>
            <button type="button" onClick={logout} className="rounded-lg px-2.5 py-1.5 hover:bg-paper hover:text-ink">
              Đăng xuất
            </button>
          </div>
        )}
        {guest && (
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Link href="/login" className="rounded-lg px-3.5 py-2 text-muted-ink hover:bg-paper hover:text-ink">
              Đăng nhập
            </Link>
            <Link href="/register" className="rounded-lg bg-ink px-3.5 py-2 text-white hover:bg-ink-2">
              Tạo tài khoản
            </Link>
          </div>
        )}
      </header>

      <main className={cn('flex flex-1 flex-col justify-center py-6', pad)}>
        <div className="mx-auto w-full max-w-[720px] text-center">
          <FactTicker />
          <h1 className="mx-auto mt-4 max-w-[16ch] text-[clamp(30px,4vw,52px)] leading-[1.1] font-extrabold tracking-[-0.03em] text-balance break-words">
            {me ? `Chào ${me.displayName}, bắt đầu cuộc họp nào!` : 'Bắt đầu cuộc họp nào!'}
          </h1>

          <form onSubmit={onSubmit} className="mt-[clamp(32px,5vh,48px)]" noValidate>
            <label htmlFor="cmd" className="block text-sm font-semibold text-muted-ink">
              Tên cuộc họp, hoặc dán mã phòng để vào
            </label>
            {/* Màn rộng: gạch chân cả hàng; màn hẹp: nút xuống dòng, gạch chân chỉ dưới ô nhập */}
            <div className="flex flex-wrap items-end gap-x-4 transition-colors sm:flex-nowrap sm:border-b-2 sm:border-paper-2 sm:focus-within:border-ink">
              <input
                id="cmd"
                name="cmd"
                value={value}
                onChange={(e) => {
                  setValue(e.target.value);
                  setError(null);
                }}
                placeholder="Họp tuần với đối tác"
                autoComplete="off"
                aria-invalid={!!error}
                aria-describedby="cmd-hint"
                className="h-[60px] min-w-0 flex-1 basis-full border-b-2 border-paper-2 bg-transparent text-left text-[clamp(19px,2vw,24px)] font-semibold tracking-[-0.02em] caret-lang-vi outline-none placeholder:text-[#a9bbb7] focus:border-ink sm:basis-auto sm:border-b-0"
              />
              <button
                type="submit"
                disabled={creating}
                className={cn(
                  'mt-1 inline-flex h-11 w-full shrink-0 items-center justify-center gap-2 rounded-full px-5 text-[15px] font-bold whitespace-nowrap transition-colors disabled:opacity-60 sm:mt-0 sm:mb-2.5 sm:w-auto',
                  code ? 'bg-lang-vi text-ink hover:brightness-95' : 'bg-ink text-white hover:bg-ink-2',
                )}
              >
                {code ? <LogIn size={18} aria-hidden /> : <Plus size={18} aria-hidden />}
                {code ? 'Vào phòng' : creating ? 'Đang tạo…' : 'Tạo cuộc họp'}
              </button>
            </div>
            <p
              id="cmd-hint"
              role={error ? 'alert' : undefined}
              className={cn('mt-3.5 text-sm break-words', error ? 'text-danger' : 'text-muted-ink')}
            >
              {error ??
                (code ? (
                  <>
                    Sẽ vào phòng <b className={strong}>{code}</b>.
                  </>
                ) : title ? (
                  <>
                    Sẽ tạo cuộc họp <b className={strong}>{title}</b> và mở phòng cho bạn.
                  </>
                ) : (
                  <>
                    Mã phòng có dạng <b className={strong}>hpq-tqzm-rbx</b>. Dán cả đường link cũng được.
                  </>
                ))}
            </p>
          </form>
        </div>
      </main>

      <div className={cn('pb-6', pad)}>
        {liveRooms.length > 0 ? (
          <div className="mx-auto max-w-[720px]">
            <ul className="flex max-h-[40dvh] flex-col gap-2.5 overflow-y-auto" aria-label="Cuộc họp đang diễn ra">
              {visibleRooms.map((room) => {
                const done = copied === room.code;
                return (
                  <li
                    key={room.id}
                    className="flex flex-wrap items-center gap-3.5 rounded-2xl border border-[#bfe6d1] bg-[#f6fcf9] py-3 pr-3 pl-[18px]"
                  >
                    <span className="relative flex size-2.5 shrink-0" aria-hidden>
                      <span className="absolute inline-flex size-full animate-ping rounded-full bg-ok opacity-60" />
                      <span className="relative inline-flex size-2.5 rounded-full bg-ok" />
                    </span>
                    <p className="min-w-0 flex-[1_1_200px] text-[15px] break-words">
                      <b className="font-bold">{room.title}</b>{' '}
                      <span className="text-muted-ink">
                        <span className="font-semibold" style={{ color: OK_INK }}>
                          đang diễn ra
                        </span>
                        , bắt đầu {startedAt(room)}
                      </span>
                    </p>
                    <span className="hidden sm:inline-flex" title={`Chủ phòng: ${room.hostName}`}>
                      <Avatar name={room.hostName} seed={room.hostId} size={28} />
                    </span>
                    <button
                      type="button"
                      onClick={() => copyLink(room.code)}
                      title={done ? 'Đã sao chép' : 'Sao chép liên kết'}
                      aria-label={done ? 'Đã sao chép' : 'Sao chép liên kết'}
                      className={cn(
                        'grid size-10 shrink-0 place-items-center rounded-[10px] border bg-white transition-colors',
                        done ? 'border-ok text-[#1f8f5c]' : 'border-paper-2 text-ink hover:border-[#a9bbb7]',
                      )}
                    >
                      {done ? <Check size={16} aria-hidden /> : <Link2 size={17} className="-rotate-45" aria-hidden />}
                    </button>
                    <Link
                      href={`/r/${room.code}`}
                      className="inline-flex h-10 flex-1 items-center justify-center rounded-[10px] bg-[#1f8f5c] px-[18px] text-[14.5px] font-bold whitespace-nowrap text-white hover:bg-[#1a7d50] sm:flex-none"
                    >
                      Vào lại phòng
                    </Link>
                  </li>
                );
              })}
            </ul>
            {(hiddenCount > 0 || showAllLive) && liveRooms.length > 1 && (
              <button
                type="button"
                onClick={() => setShowAllLive((v) => !v)}
                aria-expanded={showAllLive}
                className="mx-auto mt-2.5 block rounded-lg px-3 py-1.5 text-[13.5px] font-semibold text-muted-ink hover:bg-paper hover:text-ink"
              >
                {showAllLive ? 'Thu gọn' : `${hiddenCount} cuộc họp khác đang diễn ra`}
              </button>
            )}
          </div>
        ) : rooms !== null || guest ? (
          <div className="flex flex-wrap items-center justify-center gap-2.5 text-sm text-muted-ink">
            AI phiên dịch trực tiếp giữa
            {LANGS.map((l) => (
              <span
                key={l.label}
                className={cn(
                  'inline-flex items-center gap-1.5 rounded-[7px] bg-paper px-2 py-1 text-[12.5px] font-bold text-ink',
                  l.zh && 'font-zh',
                )}
              >
                <span className="size-2 rounded-full" style={{ background: l.color }} aria-hidden />
                {l.label}
              </span>
            ))}
          </div>
        ) : null}
      </div>
      <SiteFooter />
    </div>
  );
}
