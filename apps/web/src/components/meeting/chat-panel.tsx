'use client';

import { isPrivileged, LANGUAGES } from '@gg-meet/shared';
import { useChat, useMyRole, useRoomPermissions } from '@gg-meet/meeting-core';
import { ChatMessage } from '@gg-meet/ui-web';
import { SendHorizontal } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { api, formatTime } from '@/lib/api';

export function ChatPanel({ code }: { code: string }) {
  const { messages, send, error } = useChat(api, code);
  const permissions = useRoomPermissions();
  const role = useMyRole();
  const canChat = permissions.allowChat || isPrivileged(role);
  const [text, setText] = useState('');
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [messages.length]);

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const content = text.trim();
    if (!content) return;
    setText('');
    try {
      await send(content);
    } catch {
      setText(content); // giữ lại để gửi lại
    }
  }

  return (
    <>
      <div ref={listRef} className="flex-1 overflow-y-auto px-4 py-3.5">
        {messages.length === 0 && <p className="text-sm text-mist">Chưa có tin nhắn. Gửi lời chào tới mọi người.</p>}
        {messages.map((m) => (
          <ChatMessage
            key={m.id}
            authorId={m.userId}
            authorName={m.displayName}
            time={formatTime(m.createdAt)}
            content={m.content}
            translating={m.translating}
            pending={m.pending}
            translation={
              m.translation && {
                lang: m.translation.targetLang,
                label: LANGUAGES[m.translation.targetLang].short,
                text: m.translation.text,
              }
            }
          />
        ))}
      </div>
      {error && <p className="px-4 pb-1 text-[13px] text-danger">{error}</p>}
      {canChat ? (
        <form onSubmit={onSubmit} className="flex gap-2 border-t border-line p-3">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Nhắn cho mọi người"
            aria-label="Tin nhắn"
            maxLength={2000}
            className="h-[42px] min-w-0 flex-1 rounded-xl border border-line bg-ink px-3.5 outline-none focus:border-mist"
          />
          <button
            type="submit"
            aria-label="Gửi"
            className="grid size-[42px] shrink-0 place-items-center rounded-xl bg-paper text-ink disabled:opacity-50"
            disabled={!text.trim()}
          >
            <SendHorizontal size={18} aria-hidden />
          </button>
        </form>
      ) : (
        <p className="border-t border-line p-3 text-center text-[13px] text-mist">Chủ phòng đã tắt chat</p>
      )}
    </>
  );
}
