import { Injectable } from '@nestjs/common';
import type { TranslationSession, User } from '../generated/prisma/client';
import { PrismaService } from '../prisma/prisma.service';

type Billable = Pick<TranslationSession, 'id' | 'billedUserId' | 'lastBilledAt' | 'startedAt'>;

/** Đã dùng hết thời gian AI phiên dịch (null = không giới hạn) */
export const isQuotaExhausted = (u: Pick<User, 'translationLimitSec' | 'translationUsedSec'>): boolean =>
  u.translationLimitSec !== null && u.translationUsedSec >= u.translationLimitSec;

/** Số giây chưa trừ của một phiên đang chạy */
export const unbilledSec = (s: Billable, now = new Date()): number =>
  Math.max(0, Math.floor((now.getTime() - (s.lastBilledAt ?? s.startedAt).getTime()) / 1000));

/**
 * Trừ thời gian dùng AI phiên dịch vào tài khoản chủ phòng.
 * Thời gian tính từ lúc bật tới lúc tắt, kể cả khi không ai nói.
 */
@Injectable()
export class TranslationQuotaService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Trừ phần thời gian chưa trừ của một phiên. Chạy được trên nhiều instance cùng lúc:
   * chỉ instance nào "giành" được mốc lastBilledAt cũ mới được cộng, nên không bị trừ hai lần.
   */
  async bill(session: Billable, now = new Date()): Promise<void> {
    if (!session.billedUserId) return;
    const sec = unbilledSec(session, now);
    if (sec <= 0) return;
    const from = session.lastBilledAt ?? session.startedAt;
    const to = new Date(from.getTime() + sec * 1000);
    await this.prisma.$transaction(async (tx) => {
      const claimed = await tx.translationSession.updateMany({
        where: { id: session.id, lastBilledAt: session.lastBilledAt },
        data: { lastBilledAt: to },
      });
      if (claimed.count !== 1) return;
      await tx.user.update({ where: { id: session.billedUserId! }, data: { translationUsedSec: { increment: sec } } });
    });
  }

  /** Trừ thời gian mọi phiên đang chạy. Trả về mã các phòng có chủ phòng vừa hết thời gian */
  async billActive(): Promise<string[]> {
    const sessions = await this.prisma.translationSession.findMany({
      where: { endedAt: null, enabled: true, billedUserId: { not: null } },
      include: { room: { select: { code: true } } },
    });
    if (!sessions.length) return [];
    const now = new Date();
    for (const s of sessions) await this.bill(s, now);

    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(sessions.map((s) => s.billedUserId!))] } },
      select: { id: true, translationLimitSec: true, translationUsedSec: true },
    });
    const exhausted = new Set(users.filter(isQuotaExhausted).map((u) => u.id));
    return sessions.filter((s) => exhausted.has(s.billedUserId!)).map((s) => s.room.code);
  }
}
