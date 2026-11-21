import { useDataChannel } from '@livekit/components-react';
import type { ApiClient } from '@gg-meet/api-client';
import { CHAT_TOPIC, type ChatMessageDto } from '@gg-meet/shared';
import { useCallback, useEffect, useState } from 'react';

const MAX_IN_MEMORY = 500;
const decoder = new TextDecoder();

/**
 * Chat trong cuộc họp.
 * - Gửi: qua api (server kiểm tra quyền chat, lưu DB, rồi phát cho cả phòng)
 * - Nhận: qua LiveKit data channel, topic "chat"
 */
export function useChat(api: ApiClient, roomCode: string) {
  const [messages, setMessages] = useState<ChatMessageDto[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Tin nhắn có thể về không theo thứ tự (phản hồi api và data channel chạy song song),
  // nên luôn sắp xếp theo thời gian tạo trên server
  const append = useCallback((message: ChatMessageDto) => {
    setMessages((prev) => {
      if (prev.some((m) => m.id === message.id)) return prev;
      const next = [...prev, message].sort((a, b) => a.createdAt.localeCompare(b.createdAt));
      return next.slice(-MAX_IN_MEMORY);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    api.chat
      .list(roomCode)
      .then((history) => alive && setMessages(history))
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

  const send = useCallback(
    async (content: string) => {
      setError(null);
      try {
        append(await api.chat.send(roomCode, { content }));
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Không gửi được tin nhắn');
        throw e;
      }
    },
    [api, roomCode, append],
  );

  return { messages, send, error };
}
