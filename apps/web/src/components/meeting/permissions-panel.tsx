'use client';

import type { RoomPermissions } from '@gg-meet/shared';
import { useRoomLocked, useRoomPermissions } from '@gg-meet/meeting-core';
import { Button, Switch } from '@gg-meet/ui-web';
import { useEffect, useState } from 'react';
import { api, errorMessage } from '@/lib/api';

const ITEMS: { key: keyof RoomPermissions; title: string; hint?: string; on: string; off: string }[] = [
  {
    key: 'allowMic',
    title: 'Cho phép bật mic',
    hint: 'Khi tắt, mic của thành viên bị tắt và không bật lại được',
    on: 'Đã cho phép thành viên bật mic',
    off: 'Đã khóa mic của thành viên',
  },
  { key: 'allowCamera', title: 'Cho phép bật camera', on: 'Đã cho phép bật camera', off: 'Đã khóa camera của thành viên' },
  {
    key: 'allowScreenShare',
    title: 'Cho phép chia sẻ màn hình',
    on: 'Đã cho phép chia sẻ màn hình',
    off: 'Đã khóa chia sẻ màn hình',
  },
  { key: 'allowChat', title: 'Cho phép chat', on: 'Đã mở chat', off: 'Đã tắt chat của thành viên' },
];

/** Bảng quyền của chủ phòng. Mọi thay đổi đều đi qua api để server áp dụng */
export function PermissionsPanel({ code, notify }: { code: string; notify: (msg: string) => void }) {
  const live = useRoomPermissions();
  const [override, setOverride] = useState<RoomPermissions | null>(null);
  const [busy, setBusy] = useState(false);

  // Chỉ bỏ giá trị tạm khi metadata phòng từ server đã khớp. Nếu bỏ ngay khi có bất kỳ
  // cập nhật nào, một bản cập nhật cũ về muộn (của lần bấm trước) sẽ làm công tắc nhảy ngược
  useEffect(() => {
    if (override && ITEMS.every(({ key }) => override[key] === live[key])) setOverride(null);
  }, [live, override]);
  const permissions = override ?? live;

  async function change(key: keyof RoomPermissions, value: boolean) {
    const item = ITEMS.find((i) => i.key === key)!;
    // Cập nhật dạng hàm để nhiều lần bấm liên tiếp cộng dồn, không ghi đè nhau
    setOverride((prev) => ({ ...(prev ?? live), [key]: value }));
    try {
      await api.rooms.updatePermissions(code, { [key]: value });
      notify(value ? item.on : item.off);
    } catch (e) {
      setOverride(null);
      notify(errorMessage(e));
    }
  }

  const liveLocked = useRoomLocked();
  const [lockOverride, setLockOverride] = useState<boolean | null>(null);
  useEffect(() => {
    if (lockOverride === liveLocked) setLockOverride(null);
  }, [liveLocked, lockOverride]);
  const locked = lockOverride ?? liveLocked;

  async function toggleLock(value: boolean) {
    setLockOverride(value);
    try {
      await api.rooms.setLocked(code, value);
      notify(value ? 'Đã khóa phòng. Người mới không vào được' : 'Đã mở khóa phòng');
    } catch (e) {
      setLockOverride(null);
      notify(errorMessage(e));
    }
  }

  async function muteAll() {
    setBusy(true);
    try {
      const { muted } = await api.rooms.muteAll(code);
      notify(muted > 0 ? `Đã tắt mic của ${muted} người` : 'Không có ai đang bật mic');
    } catch (e) {
      notify(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex-1 overflow-y-auto px-4 py-3.5">
      <div className="mb-3 flex items-center gap-3 border-b border-line pb-3">
        <div className="flex-1">
          <b className="block text-sm font-semibold">Khóa phòng</b>
          <small className="text-[12.5px] text-mist">Người chưa từng vào phòng sẽ không vào được</small>
        </div>
        <Switch label="Khóa phòng" checked={locked} onCheckedChange={toggleLock} />
      </div>
      <p className="mb-1 text-[12.5px] text-mist">
        Áp dụng cho mọi thành viên. Chủ phòng và đồng chủ phòng luôn có đủ quyền.
      </p>
      {ITEMS.map((item) => (
        <div key={item.key} className="flex items-center gap-3 border-b border-line py-3">
          <div className="flex-1">
            <b className="block text-sm font-semibold">{item.title}</b>
            {item.hint && <small className="text-[12.5px] text-mist">{item.hint}</small>}
          </div>
          <Switch label={item.title} checked={permissions[item.key]} onCheckedChange={(v) => change(item.key, v)} />
        </div>
      ))}
      <Button variant="dangerSoft" block className="mt-3 h-[42px] rounded-xl text-sm" onClick={muteAll} disabled={busy}>
        {busy ? 'Đang tắt mic…' : 'Tắt mic của mọi người'}
      </Button>
    </div>
  );
}
