import { useDataChannel, useLocalParticipant } from '@livekit/components-react';
import type { ApiClient } from '@gg-meet/api-client';
import { CHAT_TOPIC, CHAT_TRANSLATION_TOPIC, type ChatMessageDto, type ChatTranslationEvent } from '@gg-meet/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

const MAX_IN_MEMORY = 500;
const decoder = new TextDecoder();

/**
 * Chat trong cuộc họp.
 * - Gửi: tin hiện NGAY ở máy người gửi (đang gửi), rồi qua api (server kiểm tra quyền chat, phát cho cả phòng,
 *   vài giây sau mới ghi xuống database). Tin từ server thay tin hiện tạm nhờ `clientId`.
 * - Nhận: qua LiveKit data channel, topic "chat"
 * - Bản dịch (khi phòng bật dịch chat): tới sau qua topic "chat-translation", ghép vào tin theo id
 */
export function useChat(api: ApiClient, roomCode: string) {
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const { localParticipant } = useLocalParticipant();
  // Bản dịch tới trước khi có tin tương ứng (hiếm): giữ lại để ghép khi tin tới
  const earlyTranslations = useRef(new Map<string, ChatTranslationEvent>());

  // Tin nhắn có thể về không theo thứ tự (phản hồi api và data channel chạy song song),
  // nên luôn sắp xếp theo thời gian tạo trên server
  const append = useCallback((message: ChatMessageDto) => {
    const early = earlyTranslations.current.get(message.id);
    if (early) {
      earlyTranslations.current.delete(message.id);
      message = { ...message, translation: early.translation, translating: false };
    }
    setMessages((prev) => {
      const existing = prev.find((m) => m.id === message.id);
      // Đã có từ server (data channel tới trước phản hồi api hoặc ngược lại): giữ bản đã có bản dịch
      if (existing && !existing.pending) return prev;
      const rest = prev.filter((m) => !(message.clientId && m.pending && m.clientId === message.clientId));
      const next = [...rest, message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return next.slice(-MAX_IN_MEMORY);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    api.chat
      .list(roomCode)
      .then((history) =>
        alive && setMessages((prev) => {
          // Giữ các tin tới qua data channel trong lúc đang tải lịch sử
          const ids = new Set(history.map((m) => m.id));
          return [...history, ...prev.filter((m) => !ids.has(m.id))].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
        }),
      )
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : 'Không tải được tin nhắn'));
    return () => {
      alive = false;
    };
  }, [api, roomCode]);

  useDataChannel(CHAT_TOPIC, (packet) => {
    try {
      append(JSON.parse(decoder.decode(packet.payload)) as ChatMessageDto);
    } catch {
      // bỏ qua gói tin không đúng định dạng
    }
  });

  useDataChannel(CHAT_TRANSLATION_TOPIC, (packet) => {
    try {
      const event = JSON.parse(decoder.decode(packet.payload)) as ChatTranslationEvent;
      setMessages((prev) => {
        if (!prev.some((m) => m.id === event.messageId)) {
          earlyTranslations.current.set(event.messageId, event);
          return prev;
        }
        return prev.map((m) => (m.id === event.messageId ? { ...m, translation: event.translation, translating: false } : m));
      });
    } catch {
      // bỏ qua gói tin không đúng định dạng
    }
  });

  const send = useCallback(
    async (content: string) => {
      setError(null);
      const clientId = crypto.randomUUID();
      // Hiện ngay ở máy mình, không chờ server
      const local: ChatMessageDto = {
        id: `local-${clientId}`,
        clientId,
        pending: true,
        roomCode,
        userId: localParticipant.identity,
        displayName: localParticipant.name || 'Bạn',
        content,
        createdAt: new Date().toISOString(),
        translation: null,
      };
      setMessages((prev) => [...prev, local].slice(-MAX_IN_MEMORY));
      try {
        append(await api.chat.send(roomCode, { content, clientId }));
      } catch (e) {
        setMessages((prev) => prev.filter((m) => m.id !== local.id));
        setError(e instanceof Error ? e.message : 'Không gửi được tin nhắn');
        throw e;
      }
    },
    [api, roomCode, append, localParticipant],
  );

  return { messages, send, error };
}
