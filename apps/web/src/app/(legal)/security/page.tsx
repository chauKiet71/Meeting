import type { Metadata } from 'next';
import Link from 'next/link';
import { POLICY_UPDATED } from '@/lib/site';

export const metadata: Metadata = { title: 'Bảo mật' };

export default function SecurityPage() {
  return (
    <>
      <h1>Bảo mật</h1>
      <p className="text-sm text-muted-ink">Cập nhật ngày {POLICY_UPDATED}</p>

      <p>Những cách Go Meet bảo vệ tài khoản và cuộc họp của bạn.</p>

      <h2>Tài khoản</h2>
      <ul>
        <li>Mật khẩu được mã hoá một chiều bằng bcrypt trước khi lưu.</li>
        <li>
          Phiên đăng nhập nằm trong cookie mà mã JavaScript trên trang không đọc được, và tự hết hạn sau 7 ngày.
        </li>
      </ul>

      <h2>Cuộc họp</h2>
      <ul>
        <li>Mã phòng được tạo ngẫu nhiên, khó đoán.</li>
        <li>Người mới vào phòng phải chờ chủ phòng duyệt. Chủ phòng có thể khoá phòng để không ai vào thêm.</li>
        <li>Chủ phòng có thể tắt micro, camera, chia sẻ màn hình, chat của người tham gia và mời người lạ ra khỏi phòng.</li>
        <li>Âm thanh và hình ảnh được truyền qua kết nối mã hoá.</li>
      </ul>

      <h2>Bạn có thể làm gì</h2>
      <ul>
        <li>Dùng mật khẩu riêng cho Go Meet, không dùng lại mật khẩu của dịch vụ khác.</li>
        <li>Chỉ gửi link cuộc họp cho người bạn muốn mời. Khoá phòng khi mọi người đã vào đủ.</li>
        <li>Đăng xuất khi dùng máy tính chung.</li>
      </ul>

      <h2>Báo cáo lỗ hổng</h2>
      <p>
        Nếu bạn phát hiện lỗ hổng bảo mật, hãy báo cho chúng tôi qua trang <Link href="/contact">Liên hệ</Link> trước khi
        công bố, để chúng tôi kịp khắc phục.
      </p>
    </>
  );
}
