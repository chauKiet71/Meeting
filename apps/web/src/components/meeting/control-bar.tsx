'use client';

import { supportsScreenShare, useMediaControl, useMyHand, useScreenShare, type MediaKind } from '@gg-meet/meeting-core';
import { Button, ConfirmDialog, IconButton, MediaToggle } from '@gg-meet/ui-web';
import { useRoomContext } from '@livekit/components-react';
import {
  Hand,
  Languages,
  MessageSquare,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  PhoneOff,
  ShieldCheck,
  Users,
  Video,
  VideoOff,
  type LucideIcon,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { ApiError } from '@gg-meet/api-client';
import { api, errorMessage } from '@/lib/api';
import type { PanelTab } from './meeting-layout';

interface MediaButtonProps {
  kind: MediaKind;
  icon: LucideIcon;
  offIcon: LucideIcon;
  label: string;
  lockedReason: string;
  deniedMessage: string;
  offVariant?: 'danger' | 'default';
  notify: (msg: string) => void;
}

function MediaButton({ kind, icon, offIcon, label, lockedReason, deniedMessage, offVariant, notify }: MediaButtonProps) {
  const { enabled, pending, allowed, toggle } = useMediaControl(kind);
  return (
    <MediaToggle
      icon={icon}
      offIcon={offIcon}
      label={label}
      enabled={enabled}
      pending={pending}
      locked={!allowed}
      lockedReason={lockedReason}
      offVariant={offVariant}
      onLockedClick={() => notify(lockedReason)}
      onToggle={() => toggle().catch(() => notify(deniedMessage))}
    />
  );
}

/** Mỗi lúc chỉ một người chia sẻ màn hình: có người đang chia sẻ thì nút bị khóa */
function ScreenShareButton({ code, notify }: { code: string; notify: (msg: string) => void }) {
  const { enabled, pending, allowed, sharerName, toggle } = useScreenShare(api, code);
  const busy = !enabled && sharerName !== null;
  const lockedReason = busy ? `${sharerName} đang chia sẻ màn hình` : 'Chủ phòng chưa cho phép chia sẻ màn hình';

  return (
    <MediaToggle
      icon={MonitorUp}
      offIcon={MonitorOff}
      label="chia sẻ màn hình"
      enabled={enabled}
      pending={pending}
      locked={!allowed || busy}
      lockedReason={lockedReason}
      offVariant="default"
      onLockedClick={() => notify(lockedReason)}
      onToggle={() =>
        toggle().catch((e: unknown) => notify(e instanceof ApiError ? e.message : 'Đã huỷ chia sẻ màn hình'))
      }
    />
  );
}

function HandButton({ code, notify }: { code: string; notify: (msg: string) => void }) {
  const { raised, pending, toggle } = useMyHand(api, code);
  return (
    <IconButton
      label={raised ? 'Hạ tay' : 'Giơ tay'}
      variant={raised ? 'active' : 'default'}
      aria-pressed={raised}
      disabled={pending}
      onClick={() =>
        toggle()
          .then(() => notify(raised ? 'Đã hạ tay' : 'Bạn đã giơ tay'))
          .catch((e: unknown) => notify(errorMessage(e)))
      }
    >
      <Hand size={20} aria-hidden />
    </IconButton>
  );
}

interface ControlBarProps {
  code: string;
  /** Tab đang mở ở bảng bên, null khi bảng bên đang ẩn */
  tab: PanelTab | null;
  privileged: boolean;
  /** Chủ phòng thấy nút "Kết thúc" thay vì "Rời cuộc họp" */
  isHost: boolean;
  onSelectTab: (tab: PanelTab) => void;
  onTogglePanel: () => void;
  notify: (msg: string) => void;
}

export function ControlBar({ code, tab, privileged, isHost, onSelectTab, onTogglePanel, notify }: ControlBarProps) {
  const room = useRoomContext();
  const router = useRouter();
  // Kiểm tra sau khi mount để không lệch giữa server và trình duyệt
  const [canShare, setCanShare] = useState(false);
  useEffect(() => setCanShare(supportsScreenShare()), []);

  const [confirmEnd, setConfirmEnd] = useState(false);
  const [ending, setEnding] = useState(false);

  async function leave() {
    await room.disconnect();
    router.push('/');
  }

  /** Chủ phòng kết thúc cuộc họp cho tất cả mọi người */
  async function endMeeting() {
    setEnding(true);
    try {
      await api.rooms.end(code);
      await room.disconnect();
      router.push('/');
    } catch (e) {
      notify(errorMessage(e));
      setEnding(false);
      setConfirmEnd(false);
    }
  }

  const sideTabs: { value: PanelTab; label: string; icon: LucideIcon }[] = [
    { value: 'chat', label: 'Chat', icon: MessageSquare },
    { value: 'people', label: 'Thành viên', icon: Users },
    { value: 'ai', label: 'Phiên dịch', icon: Languages },
    ...(privileged ? [{ value: 'perm' as const, label: 'Quyền', icon: ShieldCheck }] : []),
  ];

  return (
    <footer className="flex items-center justify-center gap-3 px-3 py-3 md:justify-between md:px-5">
      <div className="hidden w-[150px] md:block" />
      <div className="flex items-center gap-2 sm:gap-2.5">
        <MediaButton
          kind="microphone"
          icon={Mic}
          offIcon={MicOff}
          label="mic"
          lockedReason="Chủ phòng đã khóa mic. Giơ tay để xin phát biểu"
          deniedMessage="Không dùng được mic. Hãy cho phép trình duyệt truy cập mic."
          notify={notify}
        />
        <MediaButton
          kind="camera"
          icon={Video}
          offIcon={VideoOff}
          label="camera"
          lockedReason="Chủ phòng đã khóa camera"
          deniedMessage="Không dùng được camera. Hãy cho phép trình duyệt truy cập camera."
          notify={notify}
        />
        {canShare && <ScreenShareButton code={code} notify={notify} />}
        {/* Ai cũng giơ tay được, kể cả chủ phòng / đồng chủ phòng */}
        <HandButton code={code} notify={notify} />
        <IconButton label="Mở chat và thành viên" className="md:hidden" onClick={onTogglePanel}>
          <MessageSquare size={20} aria-hidden />
        </IconButton>
        {isHost ? (
          <>
            <Button variant="danger" size="pill" onClick={() => setConfirmEnd(true)} aria-label="Kết thúc cuộc họp">
              <PhoneOff size={20} aria-hidden />
              <span className="max-sm:hidden">Kết thúc</span>
            </Button>
            <ConfirmDialog
              open={confirmEnd}
              tone="danger"
              icon={PhoneOff}
              title="Kết thúc cuộc họp?"
              description="Mọi người trong phòng sẽ bị ngắt kết nối và không thể vào lại cuộc họp này."
              confirmLabel="Kết thúc cho mọi người"
              pendingLabel="Đang kết thúc…"
              pending={ending}
              onConfirm={endMeeting}
              onCancel={() => setConfirmEnd(false)}
            />
          </>
        ) : (
          <Button variant="danger" size="pill" onClick={leave} aria-label="Rời cuộc họp">
            <PhoneOff size={20} aria-hidden />
            <span className="max-sm:hidden">Rời cuộc họp</span>
          </Button>
        )}
      </div>
      <div className="hidden w-[150px] justify-end gap-2.5 md:flex">
        {sideTabs.map(({ value, label, icon: Icon }) => (
          <IconButton
            key={value}
            label={label}
            variant={tab === value ? 'active' : 'default'}
            aria-pressed={tab === value}
            onClick={() => onSelectTab(value)}
          >
            <Icon size={20} aria-hidden />
          </IconButton>
        ))}
      </div>
    </footer>
  );
}
