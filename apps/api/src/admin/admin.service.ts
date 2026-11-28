import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import type {
  AdminListRoomsQuery,
  AdminListUsersQuery,
  AdminRoomDto,
  AdminStatsDto,
  AdminUpdateUserInput,
  AdminUserDto,
  Page,
} from '@gg-meet/shared';
import type { Prisma, Room, User } from '../generated/prisma/client';
import { LivekitService } from '../livekit/livekit.service';
import { PrismaService } from '../prisma/prisma.service';
import { RoomsService } from '../rooms/rooms.service';

const PAGE_SIZE = 20;
const DAY_MS = 24 * 60 * 60 * 1000;

type UserRow = User & { _count: { hostedRooms: number } };

const toAdminUser = (u: UserRow): AdminUserDto => ({
  id: u.id,
  email: u.email,
  displayName: u.displayName,
  avatarUrl: u.avatarUrl,
  role: u.role,
  disabledAt: u.disabledAt?.toISOString() ?? null,
  hasPassword: u.passwordHash !== null,
  hasGoogle: u.googleId !== null,
  translationLimitSec: u.translationLimitSec,
  translationUsedSec: u.translationUsedSec,
  hostedRooms: u._count.hostedRooms,
  createdAt: u.createdAt.toISOString(),
});

const withHostedCount = { _count: { select: { hostedRooms: true } } } as const;

@Injectable()
export class AdminService {
  private readonly logger = new Logger(AdminService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly livekit: LivekitService,
    private readonly rooms: RoomsService,
  ) {}

  async stats(): Promise<AdminStatsDto> {
    const weekAgo = new Date(Date.now() - 7 * DAY_MS);
    const [users, newUsers7d, disabledUsers, admins, rooms, liveRooms, activeTranslations, usage] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
      this.prisma.user.count({ where: { disabledAt: { not: null } } }),
      this.prisma.user.count({ where: { role: 'ADMIN' } }),
      this.prisma.room.count(),
      this.prisma.room.count({ where: { status: 'LIVE' } }),
      this.prisma.translationSession.count({ where: { endedAt: null, enabled: true } }),
      this.prisma.user.aggregate({ _sum: { translationUsedSec: true } }),
    ]);
    return {
      users,
      newUsers7d,
      disabledUsers,
      admins,
      rooms,
      liveRooms,
      activeTranslations,
      translationUsedSec: usage._sum.translationUsedSec ?? 0,
    };
  }

  async listUsers({ q, page, status }: AdminListUsersQuery): Promise<Page<AdminUserDto>> {
    const where: Prisma.UserWhereInput = {
      ...(q && {
        OR: [
          { email: { contains: q, mode: 'insensitive' } },
          { displayName: { contains: q, mode: 'insensitive' } },
        ],
      }),
      ...(status === 'active' && { disabledAt: null }),
      ...(status === 'disabled' && { disabledAt: { not: null } }),
      ...(status === 'admin' && { role: 'ADMIN' }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({
        where,
        include: withHostedCount,
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);
    return { items: rows.map(toAdminUser), total, page, pageSize: PAGE_SIZE };
  }

  async updateUser(adminId: string, targetId: string, input: AdminUpdateUserInput): Promise<AdminUserDto> {
    const user = await this.prisma.user.findUnique({ where: { id: targetId } });
    if (!user) throw new NotFoundException('Không tìm thấy tài khoản');

    // Không tự khoá / tự bỏ quyền: tránh trường hợp không còn ai vào được trang quản trị
    if (targetId === adminId && (input.disabled === true || input.role === 'USER')) {
      throw new BadRequestException('Không thể tự khoá hoặc tự bỏ quyền quản trị của chính mình');
    }

    const data: Prisma.UserUpdateInput = {};
    if (input.role) data.role = input.role;
    if (input.disabled !== undefined) data.disabledAt = input.disabled ? (user.disabledAt ?? new Date()) : null;
    if (input.translationLimitMin !== undefined) {
      data.translationLimitSec = input.translationLimitMin === null ? null : input.translationLimitMin * 60;
    }
    if (input.addTranslationMin !== undefined) {
      if (user.translationLimitSec === null) {
        throw new BadRequestException('Tài khoản đang không giới hạn, đặt hạn mức cụ thể trước khi cộng thêm');
      }
      data.translationLimitSec = user.translationLimitSec + input.addTranslationMin * 60;
    }
    if (input.resetTranslationUsage) data.translationUsedSec = 0;

    const updated = await this.prisma.user.update({ where: { id: targetId }, data, include: withHostedCount });
    if (input.disabled === true && !user.disabledAt) await this.kickFromLiveRooms(targetId);
    return toAdminUser(updated);
  }

  async listRooms({ q, page, status }: AdminListRoomsQuery): Promise<Page<AdminRoomDto>> {
    const where: Prisma.RoomWhereInput = {
      ...(q && {
        OR: [
          { title: { contains: q, mode: 'insensitive' } },
          { code: { contains: q.toLowerCase() } },
          { host: { email: { contains: q, mode: 'insensitive' } } },
          { host: { displayName: { contains: q, mode: 'insensitive' } } },
        ],
      }),
      ...(status !== 'all' && { status }),
    };
    const [total, rows] = await Promise.all([
      this.prisma.room.count({ where }),
      this.prisma.room.findMany({
        where,
        include: {
          host: { select: { displayName: true, email: true } },
          _count: { select: { members: true } },
          translations: { where: { endedAt: null, enabled: true }, select: { id: true }, take: 1 },
        },
        orderBy: { createdAt: 'desc' },
        skip: (page - 1) * PAGE_SIZE,
        take: PAGE_SIZE,
      }),
    ]);

    const live = rows.filter((r) => r.status === 'LIVE').map((r) => r.code);
    const online = await this.livekit.onlineCounts(live);
    const items: AdminRoomDto[] = rows.map((r) => ({
      id: r.id,
      code: r.code,
      title: r.title,
      status: r.status,
      hostId: r.hostId,
      hostName: r.host.displayName,
      hostEmail: r.host.email,
      online: r.status !== 'LIVE' ? 0 : online ? (online.get(r.code) ?? 0) : null,
      members: r._count.members,
      locked: r.locked,
      translationActive: r.translations.length > 0,
      createdAt: r.createdAt.toISOString(),
      startedAt: r.startedAt?.toISOString() ?? null,
    }));
    return { items, total, page, pageSize: PAGE_SIZE };
  }

  /** Quản trị viên kết thúc cuộc họp: giống chủ phòng bấm "Kết thúc" (ngắt mọi người, xoá dữ liệu phòng) */
  async endRoom(code: string): Promise<{ ended: true }> {
    const room: Room = await this.rooms.findByCode(code);
    return this.rooms.terminate(room);
  }

  /** Tài khoản vừa bị khoá: ngắt khỏi các cuộc họp đang tham gia (token LiveKit cũ vẫn còn hạn) */
  private async kickFromLiveRooms(userId: string): Promise<void> {
    const memberships = await this.prisma.roomMember.findMany({
      where: { userId, removedAt: null, room: { status: 'LIVE' } },
      select: { room: { select: { code: true } } },
    });
    await Promise.allSettled(memberships.map((m) => this.livekit.removeParticipant(m.room.code, userId)));
    if (memberships.length) this.logger.log(`Đã ngắt tài khoản bị khoá ${userId} khỏi ${memberships.length} phòng`);
  }
}
