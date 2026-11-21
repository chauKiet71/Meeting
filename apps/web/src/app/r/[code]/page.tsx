import type { Metadata } from 'next';
import { MeetingRoom } from '@/components/meeting/meeting-room';

export const metadata: Metadata = { title: 'Phòng họp' };

export default async function MeetingPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  return <MeetingRoom code={decodeURIComponent(code).toLowerCase()} />;
}
