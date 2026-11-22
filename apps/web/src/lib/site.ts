/** Thông tin chung của trang web, dùng cho footer và các trang chính sách */
export const CONTACT_EMAIL = 'lck.dev7014@gmail.com';
/** Số hiển thị cho người đọc; CONTACT_PHONE_TEL dùng cho link gọi điện */
export const CONTACT_PHONE = '032 714 2982';
export const CONTACT_PHONE_TEL = '+84327142982';

/** Ngày cập nhật gần nhất của các trang chính sách */
export const POLICY_UPDATED = '22/11/2026';

export const FOOTER_LINKS = [
  { href: '/terms', label: 'Điều khoản sử dụng' },
  { href: '/privacy', label: 'Quyền riêng tư' },
  { href: '/security', label: 'Bảo mật' },
  { href: '/contact', label: 'Liên hệ' },
] as const;
