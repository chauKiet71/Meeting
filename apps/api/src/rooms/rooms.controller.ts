import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post, Query, Res, UseGuards } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  allowSpeakSchema,
  createRoomSchema,
  LOBBY_POLL_TIMEOUT_MS,
  lockRoomSchema,
  raiseHandSchema,
  roomCodeSchema,
  screenShareSchema,
  setRoleSchema,
  updatePermissionsSchema,
  updateTranslationSchema,
  updateChatTranslationSchema,
  type UpdateChatTranslationData,
  userIdSchema,
  type UpdateTranslationData,
  type AllowSpeakInput,
  type CreateRoomInput,
  type LockRoomInput,
  type RaiseHandInput,
  type ScreenShareInput,
  type SetRoleInput,
  type UpdatePermissionsInput,
} from '@gg-meet/shared';
import type { Response } from 'express';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RoomsService } from './rooms.service';

export const RoomCode = () => Param('code', new ZodValidationPipe(roomCodeSchema));
const TargetUser = () => Param('userId', new ZodValidationPipe(userIdSchema));

@Controller('rooms')
@UseGuards(JwtAuthGuard)
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodValidationPipe(createRoomSchema)) body: CreateRoomInput) {
    return this.rooms.create(user.id, body);
  }

  @Get()
  list(@CurrentUser() user: AuthUser) {
    return this.rooms.listForUser(user.id);
  }

  @Get(':code')
  get(@RoomCode() code: string) {
    return this.rooms.get(code);
  }

  @Post(':code/join')
  @HttpCode(200)
  join(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.join(code, user.id);
  }

  // ---------- Phòng chờ ----------

  /** Người chờ hỏi trạng thái. `?wait=1`: giữ request tới khi được duyệt / từ chối (tối đa ~25 giây) */
  @Get(':code/lobby/me')
  @Throttle({ default: { limit: 30, ttl: 10_000 } })
  lobbyStatus(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Query('wait') wait: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const closed = new Promise<void>((resolve) => res.once('close', () => resolve()));
    return this.rooms.lobbyStatus(code, user.id, wait === '1' ? LOBBY_POLL_TIMEOUT_MS : 0, closed);
  }

  /** Người chờ tự huỷ yêu cầu tham gia */
  @Delete(':code/lobby/me')
  cancelKnock(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.cancelKnock(code, user.id);
  }

  /** Danh sách người đang chờ (chỉ chủ phòng / đồng chủ phòng) */
  @Get(':code/lobby')
  listLobby(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.listLobby(code, user.id);
  }

  @Post(':code/lobby/admit-all')
  @HttpCode(200)
  admitAll(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.admitAll(code, user.id);
  }

  @Post(':code/lobby/:userId/admit')
  @HttpCode(200)
  admit(@RoomCode() code: string, @TargetUser() targetId: string, @CurrentUser() user: AuthUser) {
    return this.rooms.admit(code, user.id, targetId);
  }

  @Post(':code/lobby/:userId/deny')
  @HttpCode(200)
  deny(@RoomCode() code: string, @TargetUser() targetId: string, @CurrentUser() user: AuthUser) {
    return this.rooms.deny(code, user.id, targetId);
  }

  @Patch(':code/permissions')
  updatePermissions(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updatePermissionsSchema)) body: UpdatePermissionsInput,
  ) {
    return this.rooms.updatePermissions(code, user.id, body);
  }

  @Post(':code/mute-all')
  @HttpCode(200)
  muteAll(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.muteAll(code, user.id);
  }

  @Post(':code/end')
  @HttpCode(200)
  end(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.endMeeting(code, user.id);
  }

  @Patch(':code/lock')
  setLocked(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(lockRoomSchema)) body: LockRoomInput,
  ) {
    return this.rooms.setLocked(code, user.id, body.locked);
  }

  @Patch(':code/translation')
  setTranslation(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateTranslationSchema)) body: UpdateTranslationData,
  ) {
    return this.rooms.setTranslation(code, user.id, body);
  }

  @Get(':code/translation/quota')
  translationQuota(@RoomCode() code: string, @CurrentUser() user: AuthUser) {
    return this.rooms.translationQuota(code, user.id);
  }

  @Patch(':code/chat-translation')
  setChatTranslation(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(updateChatTranslationSchema)) body: UpdateChatTranslationData,
  ) {
    return this.rooms.setChatTranslation(code, user.id, body);
  }

  @Post(':code/hand')
  @HttpCode(200)
  // Chống bấm liên tục
  @Throttle({ default: { limit: 10, ttl: 10_000 } })
  raiseHand(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(raiseHandSchema)) body: RaiseHandInput,
  ) {
    return this.rooms.raiseHand(code, user.id, body.raised);
  }

  @Post(':code/screen-share')
  @HttpCode(200)
  @Throttle({ default: { limit: 10, ttl: 10_000 } })
  screenShare(
    @RoomCode() code: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(screenShareSchema)) body: ScreenShareInput,
  ) {
    return this.rooms.setScreenShare(code, user.id, body.active);
  }

  @Post(':code/participants/:userId/speak')
  @HttpCode(200)
  allowSpeak(
    @RoomCode() code: string,
    @TargetUser() targetId: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(allowSpeakSchema)) body: AllowSpeakInput,
  ) {
    return this.rooms.allowSpeak(code, user.id, targetId, body.allowed);
  }

  @Post(':code/participants/:userId/role')
  @HttpCode(200)
  setRole(
    @RoomCode() code: string,
    @TargetUser() targetId: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodValidationPipe(setRoleSchema)) body: SetRoleInput,
  ) {
    return this.rooms.setRole(code, user.id, targetId, body.role);
  }

  @Post(':code/participants/:userId/remove')
  @HttpCode(200)
  remove(@RoomCode() code: string, @TargetUser() targetId: string, @CurrentUser() user: AuthUser) {
    return this.rooms.removeMember(code, user.id, targetId);
  }
}
