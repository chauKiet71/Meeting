import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import {
  adminListRoomsSchema,
  adminListUsersSchema,
  adminUpdateUserSchema,
  userIdSchema,
  type AdminListRoomsQuery,
  type AdminListUsersQuery,
  type AdminUpdateUserInput,
} from '@gg-meet/shared';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { CurrentUser, type AuthUser } from '../common/current-user';
import { ZodValidationPipe } from '../common/zod-validation.pipe';
import { RoomCode } from '../rooms/rooms.controller';
import { AdminGuard } from './admin.guard';
import { AdminService } from './admin.service';

/** API trang quản trị: chỉ tài khoản có role ADMIN */
@Controller('admin')
@UseGuards(JwtAuthGuard, AdminGuard)
export class AdminController {
  constructor(private readonly admin: AdminService) {}

  @Get('stats')
  stats() {
    return this.admin.stats();
  }

  @Get('users')
  listUsers(@Query(new ZodValidationPipe(adminListUsersSchema)) query: AdminListUsersQuery) {
    return this.admin.listUsers(query);
  }

  @Patch('users/:userId')
  updateUser(
    @CurrentUser() me: AuthUser,
    @Param('userId', new ZodValidationPipe(userIdSchema)) userId: string,
    @Body(new ZodValidationPipe(adminUpdateUserSchema)) body: AdminUpdateUserInput,
  ) {
    return this.admin.updateUser(me.id, userId, body);
  }

  @Get('rooms')
  listRooms(@Query(new ZodValidationPipe(adminListRoomsSchema)) query: AdminListRoomsQuery) {
    return this.admin.listRooms(query);
  }

  @Post('rooms/:code/end')
  @HttpCode(200)
  endRoom(@RoomCode() code: string) {
    return this.admin.endRoom(code);
  }
}
