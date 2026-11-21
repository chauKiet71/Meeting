'use client';

import { useParticipantHand, useParticipantRole } from '@gg-meet/meeting-core';
import { cn, TileFrame } from '@gg-meet/ui-web';
import {
  isTrackReference,
  useIsMuted,
  useIsSpeaking,
  useParticipantInfo,
  useTracks,
  VideoTrack,
  type TrackReferenceOrPlaceholder,
} from '@livekit/components-react';
import { Track } from 'livekit-client';
import type React from 'react';
import { ROLE_LABEL } from '@/lib/api';

/** Phòng 1000 người: chỉ hiện một số ô, phần còn lại gom thành "+N người khác" */
const MAX_TILES = 12;

export function VideoGrid() {
  const tracks = useTracks(
    [
      { source: Track.Source.ScreenShare, withPlaceholder: false },
      { source: Track.Source.Camera, withPlaceholder: true },
    ],
    { onlySubscribed: false },
  );

  // Agent AI phiên dịch không có ô video riêng – hiện ở thanh phiên dịch
  const people = tracks.filter((ref) => !ref.participant.isAgent);
  const visible = people.slice(0, MAX_TILES);
  const hidden = people.length - visible.length;
  // Số cột theo số ô: ít người thì ô to, nhiều người thì chia nhỏ. Điện thoại tối đa 2 cột
  const tiles = visible.length + (hidden > 0 ? 1 : 0);
  const cols = tiles <= 1 ? 1 : tiles <= 4 ? 2 : tiles <= 9 ? 3 : 4;

  return (
    <div
      className="grid min-h-0 flex-1 auto-rows-fr grid-cols-[repeat(var(--cols),minmax(0,1fr))] gap-2 max-md:grid-cols-[repeat(min(var(--cols),2),minmax(0,1fr))]"
      style={{ '--cols': cols } as React.CSSProperties}
    >
      {visible.map((ref) => (
        <ParticipantTile key={`${ref.participant.identity}-${ref.source}`} trackRef={ref} />
      ))}
      {hidden > 0 && (
        <div className="grid place-items-center rounded-tile border border-dashed border-line text-center text-sm text-mist">
          <div>
            <b className="block text-2xl tracking-[-0.02em] text-paper">+{hidden}</b>
            người khác
          </div>
        </div>
      )}
    </div>
  );
}

function ParticipantTile({ trackRef }: { trackRef: TrackReferenceOrPlaceholder }) {
  const participant = trackRef.participant;
  const { name } = useParticipantInfo({ participant });
  const role = useParticipantRole(participant);
  const speaking = useIsSpeaking(participant);
  const micMuted = useIsMuted({ participant, source: Track.Source.Microphone });
  const videoMuted = useIsMuted(trackRef);
  const { raisedAt } = useParticipantHand(participant);

  const isShare = trackRef.source === Track.Source.ScreenShare;
  const showVideo = isTrackReference(trackRef) && !videoMuted;
  const displayName = name || participant.identity;

  return (
    <TileFrame
      id={participant.identity}
      name={displayName}
      suffix={participant.isLocal && !isShare ? '(bạn)' : undefined}
      muted={micMuted}
      speaking={speaking && !isShare}
      badge={!isShare && role !== 'MEMBER' ? ROLE_LABEL[role] : undefined}
      isScreenShare={isShare}
      handRaised={!isShare && raisedAt !== null}
      className={cn(isShare && 'col-span-2 row-span-2')}
    >
      {showVideo ? (
        <VideoTrack
          trackRef={trackRef}
          className={cn(
            'absolute inset-0 size-full',
            isShare ? 'object-contain' : 'object-cover',
            participant.isLocal && !isShare && '-scale-x-100',
          )}
        />
      ) : undefined}
    </TileFrame>
  );
}
