import { useDataChannel, useRemoteParticipants, useRoomInfo } from '@livekit/components-react';
import { TRANSLATION_TOPIC, type ChatTranslationConfig, type TranslationConfig, type TranslationLine } from '@gg-meet/shared';
import { ParticipantEvent, type RemoteParticipant } from 'livekit-client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { parseChatTranslation, parseTranslation, parseTranslationPaused } from './metadata';

const MAX_LINES = 100;
const decoder = new TextDecoder();

/** Cấu hình AI phiên dịch của phòng (null = đang tắt). Tự cập nhật khi chủ phòng đổi */
export function useRoomTranslation(): TranslationConfig | null {
  const { metadata } = useRoomInfo();
  return useMemo(() => parseTranslation(metadata), [metadata]);
}

/** AI phiên dịch đang tạm dừng vì chủ phòng hết thời gian dùng */
export function useTranslationPaused(): boolean {
  const { metadata } = useRoomInfo();
  return useMemo(() => parseTranslationPaused(metadata), [metadata]);
}

/** Cấu hình dịch tin nhắn chat của phòng (null = đang tắt) */
export function useRoomChatTranslation(): ChatTranslationConfig | null {
  const { metadata } = useRoomInfo();
  return useMemo(() => parseChatTranslation(metadata), [metadata]);
}

/** Các câu đã dịch, nhận realtime từ agent qua data channel */
export function useTranslationFeed() {
  const [lines, setLines] = useState<TranslationLine[]>([]);

  useDataChannel(TRANSLATION_TOPIC, (packet) => {
    try {
      const line = JSON.parse(decoder.decode(packet.payload)) as TranslationLine;
      // Cùng một câu được gửi nhiều lần (câu gốc → bản dịch hiện dần → bản cuối): thay theo id.
      // Bỏ qua bản cũ về muộn sau bản cuối.
      setLines((prev) => {
        const i = prev.findIndex((l) => l.id === line.id);
        if (i === -1) return [...prev, line].slice(-MAX_LINES);
        if (prev[i]!.final) return prev;
        const next = prev.slice();
        next[i] = line;
        return next;
      });
    } catch {
      // bỏ qua gói tin không đúng định dạng
    }
  });

  const clear = useCallback(() => setLines([]), []);
  return { lines, latest: lines.at(-1) ?? null, clear };
}

/** Agent AI phiên dịch trong phòng (nếu đã vào) */
export function useInterpreter(): RemoteParticipant | undefined {
  return useRemoteParticipants().find((p) => p.isAgent);
}

/**
 * AI đang đọc bản dịch hay không.
 * Không dùng useIsSpeaking của LiveKit vì hook đó báo lỗi khi chưa có agent (participant undefined).
 */
export function useInterpreterSpeaking(interpreter: RemoteParticipant | undefined): boolean {
  const [speaking, setSpeaking] = useState(false);
  useEffect(() => {
    if (!interpreter) {
      setSpeaking(false);
      return;
    }
    setSpeaking(interpreter.isSpeaking);
    const onChange = (value: boolean) => setSpeaking(value);
    interpreter.on(ParticipantEvent.IsSpeakingChanged, onChange);
    return () => {
      interpreter.off(ParticipantEvent.IsSpeakingChanged, onChange);
    };
  }, [interpreter]);
  return speaking;
}

/**
 * Âm lượng giọng AI của riêng mình (0–1). Chỉ đổi ở máy mình, không ảnh hưởng người khác.
 */
export function useInterpreterVolume(interpreter: RemoteParticipant | undefined) {
  const [volume, setVolume] = useState(0.8);
  useEffect(() => {
    interpreter?.setVolume(volume);
  }, [interpreter, volume]);
  return { volume, setVolume };
}
