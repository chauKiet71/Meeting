import type {
  AdminRoomDto,
  AdminStatsDto,
  AdminUpdateUserInput,
  AdminUserDto,
  Page,
  ChatMessageDto,
  CreateRoomInput,
  ForgotPasswordInput,
  JoinResult,
  LobbyRequestDto,
  LobbyStatusDto,
  LoginInput,
  MemberRole,
  RegisterInput,
  ResetPasswordInput,
  RoomDto,
  RoomPermissions,
  SendMessageInput,
  TranslationConfig,
  TranslationQuotaDto,
  ChatTranslationConfig,
  UpdateChatTranslationInput,
  UpdatePermissionsInput,
  UpdateTranslationInput,
  UserDto,
  VerifyResetCodeInput,
} from '@gg-meet/shared';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

interface RequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  /** Vẫn gửi được khi trang đang đóng */
  keepalive?: boolean;
}

/**
 * Client gọi API backend. Phiên đăng nhập nằm trong cookie httpOnly do api đặt,
 * nên mọi request đều gửi kèm `credentials: 'include'`.
 */
export function createApiClient(baseUrl: string) {
  async function request<T>(path: string, { method = 'GET', body, signal, keepalive }: RequestOptions = {}): Promise<T> {
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      credentials: 'include',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
      keepalive,
    });

    if (res.status === 204) return undefined as T;

    const data: unknown = await res.json().catch(() => null);
    if (!res.ok) {
      const raw = (data as { message?: unknown } | null)?.message;
      const message = Array.isArray(raw) ? String(raw[0]) : typeof raw === 'string' ? raw : 'Có lỗi xảy ra, thử lại sau';
      throw new ApiError(res.status, message);
    }
    return data as T;
  }

  /** { q: 'a', page: 2 } → "?q=a&page=2" (bỏ giá trị rỗng) */
  const query = (params: Record<string, string | number | undefined>) => {
    const entries = Object.entries(params).filter((e): e is [string, string | number] => e[1] !== undefined && e[1] !== '');
    return entries.length ? `?${new URLSearchParams(entries.map(([k, v]) => [k, String(v)]))}` : '';
  };
  const room = (code: string) => `/rooms/${encodeURIComponent(code)}`;
  const participant = (code: string, userId: string) => `${room(code)}/participants/${encodeURIComponent(userId)}`;

  return {
    auth: {
      register: (input: RegisterInput) => request<UserDto>('/auth/register', { method: 'POST', body: input }),
      login: (input: LoginInput) => request<UserDto>('/auth/login', { method: 'POST', body: input }),
      logout: () => request<void>('/auth/logout', { method: 'POST' }),
      forgotPassword: (input: ForgotPasswordInput) =>
        request<void>('/auth/forgot-password', { method: 'POST', body: input }),
      verifyResetCode: (input: VerifyResetCodeInput) =>
        request<{ resetToken: string }>('/auth/verify-reset-code', { method: 'POST', body: input }),
      resetPassword: (input: ResetPasswordInput) =>
        request<UserDto>('/auth/reset-password', { method: 'POST', body: input }),
      me: () => request<UserDto>('/auth/me'),
    },
    rooms: {
      list: () => request<RoomDto[]>('/rooms'),
      create: (input: CreateRoomInput) => request<RoomDto>('/rooms', { method: 'POST', body: input }),
      get: (code: string) => request<RoomDto>(room(code)),
      join: (code: string) => request<JoinResult>(`${room(code)}/join`, { method: 'POST' }),
      updatePermissions: (code: string, input: UpdatePermissionsInput) =>
        request<RoomPermissions>(`${room(code)}/permissions`, { method: 'PATCH', body: input }),
      end: (code: string) => request<{ ended: true }>(`${room(code)}/end`, { method: 'POST' }),
      muteAll: (code: string) => request<{ muted: number }>(`${room(code)}/mute-all`, { method: 'POST' }),
      setLocked: (code: string, locked: boolean) =>
        request<{ locked: boolean }>(`${room(code)}/lock`, { method: 'PATCH', body: { locked } }),
      setTranslation: (code: string, input: UpdateTranslationInput) =>
        request<TranslationConfig | null>(`${room(code)}/translation`, { method: 'PATCH', body: input }),
      translationQuota: (code: string) => request<TranslationQuotaDto>(`${room(code)}/translation/quota`),
      setChatTranslation: (code: string, input: UpdateChatTranslationInput) =>
        request<ChatTranslationConfig | null>(`${room(code)}/chat-translation`, { method: 'PATCH', body: input }),
      screenShare: (code: string, active: boolean) =>
        request<{ active: boolean }>(`${room(code)}/screen-share`, { method: 'POST', body: { active } }),
      raiseHand: (code: string, raised: boolean) =>
        request<{ raised: boolean }>(`${room(code)}/hand`, { method: 'POST', body: { raised } }),
    },
    participants: {
      allowSpeak: (code: string, userId: string, allowed: boolean) =>
        request<{ canSpeak: boolean }>(`${participant(code, userId)}/speak`, { method: 'POST', body: { allowed } }),
      setRole: (code: string, userId: string, role: 'CO_HOST' | 'MEMBER') =>
        request<{ role: MemberRole }>(`${participant(code, userId)}/role`, { method: 'POST', body: { role } }),
      remove: (code: string, userId: string) =>
        request<{ removed: true }>(`${participant(code, userId)}/remove`, { method: 'POST' }),
    },
    lobby: {
      /** Trạng thái của chính mình trong phòng chờ. `wait`: long-poll tới khi có thay đổi */
      myStatus: (code: string, opts: { wait?: boolean; signal?: AbortSignal } = {}) =>
        request<LobbyStatusDto>(`${room(code)}/lobby/me${opts.wait ? '?wait=1' : ''}`, { signal: opts.signal }),
      cancel: (code: string) => request<{ cancelled: true }>(`${room(code)}/lobby/me`, { method: 'DELETE', keepalive: true }),
      list: (code: string) => request<LobbyRequestDto[]>(`${room(code)}/lobby`),
      admit: (code: string, userId: string) =>
        request<{ admitted: true }>(`${room(code)}/lobby/${encodeURIComponent(userId)}/admit`, { method: 'POST' }),
      deny: (code: string, userId: string) =>
        request<{ denied: true }>(`${room(code)}/lobby/${encodeURIComponent(userId)}/deny`, { method: 'POST' }),
      admitAll: (code: string) => request<{ admitted: number }>(`${room(code)}/lobby/admit-all`, { method: 'POST' }),
    },
    chat: {
      list: (code: string) => request<ChatMessageDto[]>(`${room(code)}/messages`),
      send: (code: string, input: SendMessageInput) =>
        request<ChatMessageDto>(`${room(code)}/messages`, { method: 'POST', body: input }),
    },
    /** Trang quản trị: chỉ tài khoản role ADMIN gọi được */
    admin: {
      stats: () => request<AdminStatsDto>('/admin/stats'),
      users: (params: { q?: string; page?: number; status?: string } = {}) =>
        request<Page<AdminUserDto>>(`/admin/users${query(params)}`),
      updateUser: (userId: string, input: AdminUpdateUserInput) =>
        request<AdminUserDto>(`/admin/users/${encodeURIComponent(userId)}`, { method: 'PATCH', body: input }),
      rooms: (params: { q?: string; page?: number; status?: string } = {}) =>
        request<Page<AdminRoomDto>>(`/admin/rooms${query(params)}`),
      endRoom: (code: string) => request<{ ended: true }>(`/admin/rooms/${encodeURIComponent(code)}/end`, { method: 'POST' }),
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
