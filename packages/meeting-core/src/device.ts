/**
 * Trình duyệt trên điện thoại không hỗ trợ getDisplayMedia,
 * nên nút chia sẻ màn hình chỉ hiện trên máy tính.
 */
export function supportsScreenShare(): boolean {
  if (typeof navigator === 'undefined') return false;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  return !isMobile && typeof navigator.mediaDevices?.getDisplayMedia === 'function';
}
