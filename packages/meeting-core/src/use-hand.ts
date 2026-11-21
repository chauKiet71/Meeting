import { useLocalParticipant, useParticipantAttributes } from '@livekit/components-react';
import type { ApiClient } from '@gg-meet/api-client';
import type { Participant } from 'livekit-client';
import { useCallback, useState } from 'react';
import { handRaisedAt, isSpeaker } from './metadata';

/** Trạng thái giơ tay và quyền nói của một người (tự cập nhật theo attribute từ server) */
export function useParticipantHand(participant: Participant) {
  const { attributes } = useParticipantAttributes({ participant });
  return { raisedAt: handRaisedAt(attributes), canSpeak: isSpeaker(attributes) };
}

/** Giơ tay / hạ tay của chính mình. Đi qua api để server ghi attribute */
export function useMyHand(api: ApiClient, roomCode: string) {
  const { localParticipant } = useLocalParticipant();
  const { raisedAt, canSpeak } = useParticipantHand(localParticipant);
  const [pending, setPending] = useState(false);
  const raised = raisedAt !== null;

  const toggle = useCallback(async () => {
    setPending(true);
    try {
      await api.rooms.raiseHand(roomCode, !raised);
    } finally {
      setPending(false);
    }
  }, [api, roomCode, raised]);

  return { raised, canSpeak, pending, toggle };
}
