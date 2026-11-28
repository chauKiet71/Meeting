import { z } from 'zod';
import { LANGUAGE_CODES, ROOM_CODE_PATTERN } from './constants';

const email = z.string().trim().toLowerCase().pipe(z.email('Email không hợp lệ'));

export const registerSchema = z.object({
  email,
  password: z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự').max(72, 'Mật khẩu tối đa 72 ký tự'),
  displayName: z.string().trim().min(2, 'Tên cần ít nhất 2 ký tự').max(60, 'Tên tối đa 60 ký tự'),
});
export type RegisterInput = z.infer<typeof registerSchema>;

export const loginSchema = z.object({
  email,
  password: z.string().min(1, 'Nhập mật khẩu'),
});
export type LoginInput = z.infer<typeof loginSchema>;

const password = z.string().min(8, 'Mật khẩu cần ít nhất 8 ký tự').max(72, 'Mật khẩu tối đa 72 ký tự');

/** Bước 1 quên mật khẩu: nhập email để nhận mã */
export const forgotPasswordSchema = z.object({ email });
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;

/** Bước 2: nhập mã 6 số đã gửi qua email */
export const verifyResetCodeSchema = z.object({
  email,
  code: z.string().trim().regex(/^\d{6}$/, 'Mã gồm 6 chữ số'),
});
export type VerifyResetCodeInput = z.infer<typeof verifyResetCodeSchema>;

/** Bước 3: đặt mật khẩu mới bằng resetToken nhận được ở bước 2 */
export const resetPasswordSchema = z.object({
  resetToken: z.string().min(1, 'Thiếu mã đặt lại, hãy làm lại từ đầu').max(200),
  password,
});
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

export const createRoomSchema = z.object({
  title: z.string().trim().min(1, 'Nhập tên cuộc họp').max(120, 'Tên cuộc họp tối đa 120 ký tự'),
});
export type CreateRoomInput = z.infer<typeof createRoomSchema>;

export const roomCodeSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(ROOM_CODE_PATTERN, 'Mã cuộc họp có dạng abc-defg-hij');

export const updatePermissionsSchema = z
  .object({
    allowMic: z.boolean().optional(),
    allowCamera: z.boolean().optional(),
    allowScreenShare: z.boolean().optional(),
    allowChat: z.boolean().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), {
    message: 'Cần ít nhất một quyền để cập nhật',
  });
export type UpdatePermissionsInput = z.infer<typeof updatePermissionsSchema>;

export const raiseHandSchema = z.object({ raised: z.boolean() });
export type RaiseHandInput = z.infer<typeof raiseHandSchema>;

/** Xin / trả quyền chia sẻ màn hình. Mỗi lúc chỉ một người được chia sẻ */
export const screenShareSchema = z.object({ active: z.boolean() });
export type ScreenShareInput = z.infer<typeof screenShareSchema>;

export const allowSpeakSchema = z.object({ allowed: z.boolean() });
export type AllowSpeakInput = z.infer<typeof allowSpeakSchema>;

/** Chủ phòng chỉ đổi được giữa đồng chủ phòng và thành viên */
export const setRoleSchema = z.object({ role: z.enum(['CO_HOST', 'MEMBER']) });
export type SetRoleInput = z.infer<typeof setRoleSchema>;

export const lockRoomSchema = z.object({ locked: z.boolean() });
export type LockRoomInput = z.infer<typeof lockRoomSchema>;

export const userIdSchema = z.string().trim().min(1).max(64);

const languageCode = z.enum(LANGUAGE_CODES);

export const updateTranslationSchema = z
  .object({
    enabled: z.boolean(),
    languageA: languageCode.default('zh'),
    languageB: languageCode.default('vi'),
    voice: z.boolean().default(true),
    /** Từ khoá của buổi họp (mã sản phẩm, tên riêng…): tối đa 100 từ, mỗi từ tối đa 60 ký tự */
    keywords: z.array(z.string().trim().min(1).max(60)).max(100).default([]),
  })
  .refine((v) => v.languageA !== v.languageB, { message: 'Hai ngôn ngữ phải khác nhau' });
/** Dữ liệu client gửi (các trường có mặc định thì không bắt buộc) */
export type UpdateTranslationInput = z.input<typeof updateTranslationSchema>;
/** Dữ liệu sau khi server validate (đã điền mặc định) */
export type UpdateTranslationData = z.output<typeof updateTranslationSchema>;

/** Bật / tắt dịch tin nhắn chat (độc lập với AI phiên dịch giọng nói) */
export const updateChatTranslationSchema = z
  .object({
    enabled: z.boolean(),
    languageA: languageCode.default('zh'),
    languageB: languageCode.default('vi'),
  })
  .refine((v) => v.languageA !== v.languageB, { message: 'Hai ngôn ngữ phải khác nhau' });
export type UpdateChatTranslationInput = z.input<typeof updateChatTranslationSchema>;
export type UpdateChatTranslationData = z.output<typeof updateChatTranslationSchema>;


export const sendMessageSchema = z.object({
  content: z.string().trim().min(1, 'Tin nhắn trống').max(2000, 'Tin nhắn tối đa 2000 ký tự'),
  clientId: z.string().trim().min(1).max(64).optional(),
});
export type SendMessageInput = z.infer<typeof sendMessageSchema>;

// ---------- Trang quản trị (/admin) ----------

const page = z.coerce.number().int().min(1).max(10_000).catch(1);
const search = z.string().trim().max(120).optional().catch(undefined);

/** Query GET /admin/users */
export const adminListUsersSchema = z.object({
  q: search,
  page,
  status: z.enum(['all', 'active', 'disabled', 'admin']).catch('all'),
});
export type AdminListUsersQuery = z.infer<typeof adminListUsersSchema>;

/** Query GET /admin/rooms */
export const adminListRoomsSchema = z.object({
  q: search,
  page,
  status: z.enum(['all', 'SCHEDULED', 'LIVE', 'ENDED']).catch('all'),
});
export type AdminListRoomsQuery = z.infer<typeof adminListRoomsSchema>;

/**
 * PATCH /admin/users/:id – chỉ gửi trường cần đổi.
 * translationLimitMin: số phút hạn mức AI phiên dịch, null = không giới hạn.
 * addTranslationMin: cộng thêm số phút vào hạn mức hiện tại.
 */
export const adminUpdateUserSchema = z
  .object({
    role: z.enum(['USER', 'ADMIN']).optional(),
    disabled: z.boolean().optional(),
    translationLimitMin: z.number().int('Nhập số phút nguyên').min(0).max(1_000_000).nullable().optional(),
    addTranslationMin: z.number().int('Nhập số phút nguyên').min(1).max(1_000_000).optional(),
    resetTranslationUsage: z.literal(true).optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Không có thay đổi nào' })
  .refine((v) => v.translationLimitMin === undefined || v.addTranslationMin === undefined, {
    message: 'Chỉ đặt hạn mức hoặc cộng thêm, không làm cả hai',
  });
export type AdminUpdateUserInput = z.infer<typeof adminUpdateUserSchema>;
