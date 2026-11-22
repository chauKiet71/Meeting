'use client';

import { isPrivileged, LANGUAGES, PARTICIPANT_ATTR, type TranslationLine } from '@gg-meet/shared';
import {
  parseRole,
  useInterpreter,
  useLobbyRequests,
  useInterpreterSpeaking,
  useMyRole,
  useRoomLocked,
  useRoomTranslation,
  useTranslationFeed,
  useRoomChatTranslation,
  useTranslationPaused,
} from '@gg-meet/meeting-core';
import { cn, InterpreterBar, Tabs, type InterpreterLine } from '@gg-meet/ui-web';
import { useParticipants, useRoomContext } from '@livekit/components-react';
import { RoomEvent, type Participant } from 'livekit-client';
import { Copy, Lock, Users } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { playTing } from '@/lib/sound';
import { useToast } from '../use-toast';
import { ChatPanel } from './chat-panel';
import { ControlBar } from './control-bar';
import { PeoplePanel } from './people-panel';
import { PermissionsPanel } from './permissions-panel';
import { TranslationPanel } from './translation-panel';
import { useTranslationQuota } from './use-translation-quota';
import { VideoGrid } from './video-grid';

export type PanelTab = 'chat' | 'people' | 'ai' | 'perm';

const toLine = (l: TranslationLine): InterpreterLine => ({
  speakerName: l.speakerName,
  sourceText: l.sourceText,
  sourceTone: l.sourceLang,
  sourceLabel: LANGUAGES[l.sourceLang].short,
  translatedText: l.translatedText,
  targetTone: l.targetLang,
  targetLabel: LANGUAGES[l.targetLang].short,
});

/** Thông báo khi: có người giơ tay (cả phòng nghe "ting", chủ phòng thấy thêm chữ), mình được cho phát biểu, mình đổi vai trò */
function useRoomNotifications(notify: (msg: string) => void, privileged: boolean) {
  const room = useRoomContext();

  useEffect(() => {
    const onAttributes = (changed: Record<string, string>, p: Participant) => {
      if (p.isLocal) {
        const speaker = changed[PARTICIPANT_ATTR.speaker];
        if (speaker === '1') notify('Chủ phòng đã cho bạn phát biểu. Bật mic để nói');
        else if (speaker === '') notify('Chủ phòng đã thu lại quyền nói của bạn');
      } else if (changed[PARTICIPANT_ATTR.hand]) {
        // Cả phòng nghe "ting"; chỉ chủ phòng / đồng chủ phòng thấy thêm thông báo chữ
        playTing();
        if (privileged) notify(`${p.name || 'Một người'} đang giơ tay`);
      }
    };
    const onMetadata = (prev: string | undefined, p: Participant) => {
      if (!p.isLocal) return;
      const before = parseRole(prev);
      const after = parseRole(p.metadata);
      if (before === after) return;
      if (after === 'CO_HOST') notify('Bạn đã được đặt làm đồng chủ phòng');
      else if (before === 'CO_HOST') notify('Bạn không còn là đồng chủ phòng');
    };

    room.on(RoomEvent.ParticipantAttributesChanged, onAttributes);
    room.on(RoomEvent.ParticipantMetadataChanged, onMetadata);
    return () => {
      room.off(RoomEvent.ParticipantAttributesChanged, onAttributes);
      room.off(RoomEvent.ParticipantMetadataChanged, onMetadata);
    };
  }, [room, notify, privileged]);
}

export function MeetingLayout({ code, title }: { code: string; title: string }) {
  const role = useMyRole();
  const privileged = isPrivileged(role);
  // Không đếm agent AI phiên dịch là người tham gia
  const count = useParticipants().filter((p) => !p.isAgent).length;
  const locked = useRoomLocked();
  const translation = useRoomTranslation();
  const chatTranslation = useRoomChatTranslation();
  const interpreter = useInterpreter();
  const interpreterSpeaking = useInterpreterSpeaking(interpreter);
  const { lines, latest } = useTranslationFeed();
  const [showSource, setShowSource] = useState(true);
  const { notify, toast } = useToast();
  useRoomNotifications(notify, privileged);
  const translationPaused = useTranslationPaused();
  // Đặt ở đây (không trong bảng phiên dịch) để vẫn báo "còn 1 phút" khi đang mở tab khác
  const translationQuota = useTranslationQuota(code, privileged, translation !== null, notify);
  const lobby = useLobbyRequests(api, code, privileged);
  const [tab, setTab] = useState<PanelTab>('chat');
  const [panelOpen, setPanelOpen] = useState(false); // chỉ dùng trên điện thoại
  const [deskPanelOpen, setDeskPanelOpen] = useState(true); // chỉ dùng trên màn hình lớn

  // Điện thoại: phím Esc (bàn phím rời) cũng đóng bảng bên
  useEffect(() => {
    if (!panelOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setPanelOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [panelOpen]);

  const activeTab: PanelTab = tab === 'perm' && !privileged ? 'chat' : tab;
  const tabs = [
    { value: 'chat' as const, label: 'Chat' },
    { value: 'people' as const, label: 'Thành viên', badge: privileged ? lobby.requests.length : 0 },
    { value: 'ai' as const, label: 'Phiên dịch' },
    ...(privileged ? [{ value: 'perm' as const, label: 'Quyền' }] : []),
  ];

  async function copyLink() {
    await navigator.clipboard.writeText(`${window.location.origin}/r/${code}`);
    notify('Đã sao chép link cuộc họp');
  }

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <header className="flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-3.5">
          <h1 className="truncate text-base font-semibold">{title}</h1>
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink-2 px-3 py-1 text-[13px] text-mist">
            <Users size={15} aria-hidden />
            <span className="sr-only">Số người trong phòng:</span>
            {count}
          </span>
          {locked && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-lang-vi/15 px-3 py-1 text-[13px] whitespace-nowrap text-lang-vi">
              <Lock size={14} aria-hidden />
              Đã khóa
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={copyLink}
          className="inline-flex shrink-0 items-center gap-2 rounded-full bg-ink-2 px-3 py-1 text-[13px] text-mist hover:text-paper"
        >
          {code}
          <Copy size={14} aria-hidden />
          <span className="sr-only">Sao chép link cuộc họp</span>
        </button>
      </header>

      <div className="flex min-h-0 flex-1 gap-3 px-3">
        <section aria-label="Video" className="flex min-w-0 flex-1 flex-col">
          <VideoGrid />
          {translation && (
            <InterpreterBar
              speaking={interpreterSpeaking}
              line={latest ? toLine(latest) : null}
              showSource={showSource}
              idleText={
                interpreter
                  ? `AI đang nghe. Dịch ${LANGUAGES[translation.languageA].label} ↔ ${LANGUAGES[translation.languageB].label} sau khi mỗi người nói xong`
                  : 'AI phiên dịch đang vào phòng…'
              }
            />
          )}
        </section>

        {/* Điện thoại: chạm ra ngoài bảng thì bảng trượt xuống */}
        <div
          aria-hidden
          onClick={() => setPanelOpen(false)}
          className={cn(
            'fixed inset-0 z-10 bg-black/40 transition-opacity duration-300 md:hidden',
            panelOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
          )}
        />
        <aside
          aria-label="Bảng bên"
          className={cn(
            'flex w-[360px] shrink-0 flex-col overflow-hidden rounded-panel bg-ink-2 lg:w-[360px]',
            'max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:z-20 max-md:h-[62dvh] max-md:w-auto max-md:rounded-b-none',
            'max-md:transition-transform max-md:duration-300 max-md:ease-out',
            !panelOpen && 'max-md:translate-y-full',
            !deskPanelOpen && 'md:hidden',
          )}
        >
          <button
            type="button"
            onClick={() => setPanelOpen(false)}
            className="grid h-5 shrink-0 place-items-center md:hidden"
          >
            <span aria-hidden className="h-1 w-10 rounded-full bg-mist/50" />
            <span className="sr-only">Đóng bảng bên</span>
          </button>
          <Tabs label="Bảng bên" items={tabs} value={activeTab} onChange={setTab} />
          {activeTab === 'chat' && <ChatPanel code={code} />}
          {activeTab === 'people' && <PeoplePanel code={code} notify={notify} lobby={privileged ? lobby : null} />}
          {activeTab === 'ai' && (
            <TranslationPanel
              code={code}
              privileged={privileged}
              config={translation}
              chatConfig={chatTranslation}
              interpreter={interpreter}
              lines={lines}
              showSource={showSource}
              onShowSourceChange={setShowSource}
              notify={notify}
              quota={translationQuota}
              paused={translationPaused}
            />
          )}
          {activeTab === 'perm' && <PermissionsPanel code={code} notify={notify} />}
        </aside>
      </div>

      <ControlBar
        code={code}
        tab={deskPanelOpen ? activeTab : null}
        privileged={privileged}
        isHost={role === 'HOST'}
        onSelectTab={(t) => {
          // Bấm lại tab đang mở thì ẩn bảng bên, bấm tab khác thì mở tab đó
          if (deskPanelOpen && t === activeTab) {
            setDeskPanelOpen(false);
            return;
          }
          setTab(t);
          setDeskPanelOpen(true);
          setPanelOpen(true);
        }}
        onTogglePanel={() => setPanelOpen((o) => !o)}
        notify={notify}
      />
      {toast}
    </div>
  );
}
