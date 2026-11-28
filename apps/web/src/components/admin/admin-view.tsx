'use client';

import type { AdminStatsDto, UserDto } from '@gg-meet/shared';
import { Avatar, Brand, cn } from '@gg-meet/ui-web';
import { Activity, Ban, Clock, Languages, ShieldCheck, Users, Video, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { api, errorMessage, goToLogin, isUnauthorized } from '@/lib/api';
import { AdminRooms } from './admin-rooms';
import { formatDuration } from './admin-ui';
import { AdminUsers } from './admin-users';

type Tab = 'overview' | 'users' | 'rooms';
const TABS: { id: Tab; label: string }[] = [
  { id: 'overview', label: 'Tổng quan' },
  { id: 'users', label: 'Người dùng' },
  { id: 'rooms', label: 'Phòng họp' },
];

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  color,
  bg,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  hint?: string;
  color: string;
  bg: string;
}) {
  return (
    <div className="rounded-2xl border border-paper-2 bg-white p-5">
      <div className="flex items-center gap-2.5 text-sm font-semibold text-muted-ink">
        <span className="grid size-8 place-items-center rounded-[9px]" style={{ background: bg, color }}>
          <Icon size={17} aria-hidden />
        </span>
        {label}
      </div>
      <p className="mt-3 text-[30px] leading-none font-extrabold tracking-[-0.02em] tabular-nums">{value}</p>
      {hint && <p className="mt-2 text-[13px] text-muted-ink">{hint}</p>}
    </div>
  );
}

function Overview({ stats, error }: { stats: AdminStatsDto | null; error: string | null }) {
  if (error) {
    return (
      <p role="alert" className="rounded-2xl border border-paper-2 bg-white p-8 text-center text-sm text-danger">
        {error}
      </p>
    );
  }
  if (!stats) return <p className="p-8 text-center text-sm font-semibold text-muted-ink">Đang tải…</p>;
  const n = (v: number) => v.toLocaleString('vi-VN');
  return (
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      <StatCard icon={Users} label="Người dùng" value={n(stats.users)} hint={`+${n(stats.newUsers7d)} trong 7 ngày qua`} color="#2f62c9" bg="#eef3ff" />
      <StatCard icon={Activity} label="Cuộc họp đang diễn ra" value={n(stats.liveRooms)} hint={`${n(stats.rooms)} phòng đang lưu (phòng kết thúc bị xoá)`} color="#1f8f5c" bg="#e7f6ee" />
      <StatCard icon={Languages} label="Đang bật AI phiên dịch" value={n(stats.activeTranslations)} hint="Số phòng đang dịch giọng nói" color="#c2410c" bg="#fff0e8" />
      <StatCard icon={Clock} label="Tổng thời gian AI đã dùng" value={formatDuration(stats.translationUsedSec)} hint="Cộng dồn mọi tài khoản" color="#8a5a00" bg="#fdf3dc" />
      <StatCard icon={ShieldCheck} label="Quản trị viên" value={n(stats.admins)} color="#6d4fc2" bg="#f2eefc" />
      <StatCard icon={Ban} label="Tài khoản bị khoá" value={n(stats.disabledUsers)} color="#b4262b" bg="#fdecec" />
    </div>
  );
}

export function AdminView() {
  const [me, setMe] = useState<UserDto | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [tab, setTab] = useState<Tab>('overview');
  const [stats, setStats] = useState<AdminStatsDto | null>(null);
  const [statsError, setStatsError] = useState<string | null>(null);

  const loadStats = useCallback(() => {
    api.admin
      .stats()
      .then((s) => {
        setStats(s);
        setStatsError(null);
      })
      .catch((e: unknown) => setStatsError(errorMessage(e)));
  }, []);

  useEffect(() => {
    api.auth
      .me()
      .then((u) => {
        setMe(u);
        if (u.role === 'ADMIN') loadStats();
        else setForbidden(true);
      })
      .catch((e: unknown) => {
        if (isUnauthorized(e)) void goToLogin('/admin');
        else setStatsError(errorMessage(e));
      });
  }, [loadStats]);

  // Quay lại tab Tổng quan thì lấy số liệu mới
  useEffect(() => {
    if (tab === 'overview' && me?.role === 'ADMIN') loadStats();
  }, [tab, me, loadStats]);

  if (forbidden) {
    return (
      <div className="grid min-h-dvh place-items-center bg-white px-5 text-center text-ink">
        <div>
          <h1 className="text-2xl font-extrabold">Bạn không có quyền vào trang này</h1>
          <p className="mt-2 text-muted-ink">Trang quản trị chỉ dành cho quản trị viên Go Meet.</p>
          <Link href="/" className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-5 font-bold text-white hover:bg-ink-2">
            Về trang chủ
          </Link>
        </div>
      </div>
    );
  }

  const pad = 'px-5 sm:px-[clamp(20px,4vw,56px)]';

  return (
    <div className="min-h-dvh bg-[#f7faf9] text-ink">
      <header className={cn('flex items-center justify-between border-b border-paper-2 bg-white py-4', pad)}>
        <div className="flex items-center gap-3">
          <Link href="/" aria-label="Về trang chủ">
            <Brand tone="light" />
          </Link>
          <span className="rounded-md bg-ink px-2 py-0.5 text-xs font-bold tracking-wide text-white uppercase">Quản trị</span>
        </div>
        {me && (
          <div className="flex items-center gap-3 text-sm font-semibold text-muted-ink">
            <Link href="/" className="hidden rounded-lg px-2.5 py-1.5 hover:bg-paper hover:text-ink sm:inline">
              Về trang chủ
            </Link>
            <Avatar name={me.displayName} seed={me.id} size={30} />
            <span className="hidden md:inline">{me.displayName}</span>
          </div>
        )}
      </header>

      <main className={cn('mx-auto max-w-[1200px] py-6', pad)}>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="text-[26px] font-extrabold tracking-[-0.02em]">Bảng quản trị</h1>
          <div role="tablist" aria-label="Mục quản trị" className="flex gap-1 rounded-xl bg-paper p-1">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
                className={cn(
                  'h-9 rounded-lg px-4 text-sm font-semibold transition-colors',
                  tab === t.id ? 'bg-white text-ink shadow-sm' : 'text-muted-ink hover:text-ink',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-6">
          {!me ? (
            statsError ? (
              <p role="alert" className="p-8 text-center text-sm text-danger">
                {statsError}
              </p>
            ) : (
              <p className="p-8 text-center text-sm font-semibold text-muted-ink">Đang tải…</p>
            )
          ) : tab === 'overview' ? (
            <Overview stats={stats} error={statsError} />
          ) : tab === 'users' ? (
            <AdminUsers meId={me.id} />
          ) : (
            <AdminRooms />
          )}
        </div>

        {me && tab === 'overview' && (
          <div className="mt-6 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setTab('users')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border-[1.5px] border-paper-2 bg-white px-4 text-sm font-semibold hover:border-ink"
            >
              <Users size={16} aria-hidden /> Quản lý người dùng
            </button>
            <button
              type="button"
              onClick={() => setTab('rooms')}
              className="inline-flex h-10 items-center gap-2 rounded-lg border-[1.5px] border-paper-2 bg-white px-4 text-sm font-semibold hover:border-ink"
            >
              <Video size={16} aria-hidden /> Quản lý phòng họp
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
