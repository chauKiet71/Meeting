import type { Metadata } from 'next';
import Link from 'next/link';
import { POLICY_UPDATED } from '@/lib/site';

export const metadata: Metadata = { title: 'Quyền riêng tư' };

export default function PrivacyPage() {
  return (
    <>
      <h1>Chính sách quyền riêng tư</h1>
      <p className="text-sm text-muted-ink">Cập nhật ngày {POLICY_UPDATED}</p>

      <p>
        Trang này cho biết Go Meet thu thập dữ liệu nào khi bạn dùng dịch vụ, dùng để làm gì, chia sẻ với ai và bạn có
        quyền gì với dữ liệu của mình.
      </p>

      <h2>Dữ liệu chúng tôi lưu</h2>
      <ul>
        <li>
          <strong>Tài khoản:</strong> email, tên hiển thị và mật khẩu. Mật khẩu được mã hoá một chiều, chúng tôi không
          đọc được mật khẩu gốc.
        </li>
        <li>
          <strong>Cuộc họp:</strong> tên cuộc họp, mã phòng, chủ phòng, thời gian bắt đầu và kết thúc, danh sách người đã
          vào phòng và thời điểm vào, rời phòng.
        </li>
        <li>
          <strong>Tin nhắn trong phòng:</strong> nội dung tin nhắn chat, kèm bản dịch nếu chủ phòng bật dịch tin nhắn.
        </li>
        <li>
          <strong>Mức sử dụng AI phiên dịch:</strong> số giây phiên dịch đã dùng, để tính hạn mức của tài khoản.
        </li>
      </ul>

      <h2>Dữ liệu chúng tôi không lưu</h2>
      <ul>
        <li>Go Meet không ghi hình hay ghi âm cuộc họp.</li>
        <li>Lời nói được phiên dịch trực tiếp rồi hiển thị hoặc đọc ngay trong phòng, không được lưu lại thành bản ghi.</li>
      </ul>

      <h2>AI phiên dịch xử lý giọng nói thế nào</h2>
      <p>
        Khi chủ phòng bật AI phiên dịch, âm thanh lời nói trong phòng được gửi tới các nhà cung cấp dịch vụ nhận dạng giọng
        nói, dịch và đọc giọng nói (hiện gồm Google Cloud và DeepInfra) để chuyển thành chữ, dịch sang ngôn ngữ còn lại và
        đọc to bản dịch. Tin nhắn chat cũng được gửi tới dịch vụ dịch khi bật dịch tin nhắn. Các nhà cung cấp này xử lý dữ
        liệu theo chính sách riêng của họ.
      </p>

      <h2>Chia sẻ dữ liệu</h2>
      <p>
        Chúng tôi không bán dữ liệu của bạn. Dữ liệu chỉ được chia sẻ với các nhà cung cấp hạ tầng cần thiết để vận hành
        dịch vụ: máy chủ truyền âm thanh và hình ảnh cuộc họp, cơ sở dữ liệu và các dịch vụ AI nêu trên.
      </p>

      <h2>Cookie</h2>
      <p>
        Go Meet chỉ dùng một cookie để giữ phiên đăng nhập trong 7 ngày. Chúng tôi không dùng cookie quảng cáo hay theo dõi.
      </p>

      <h2>Quyền của bạn</h2>
      <p>
        Bạn có thể yêu cầu xem, sửa hoặc xoá dữ liệu tài khoản của mình. Gửi yêu cầu qua trang{' '}
        <Link href="/contact">Liên hệ</Link>.
      </p>
    </>
  );
}
