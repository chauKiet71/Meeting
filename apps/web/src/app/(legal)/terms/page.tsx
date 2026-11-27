import type { Metadata } from 'next';
import Link from 'next/link';
import { POLICY_UPDATED } from '@/lib/site';

export const metadata: Metadata = { title: 'Điều khoản sử dụng' };

export default function TermsPage() {
  return (
    <>
      <h1>Điều khoản sử dụng</h1>
      <p className="text-sm text-muted-ink">Cập nhật ngày {POLICY_UPDATED}</p>

      <p>Khi tạo tài khoản hoặc tham gia cuộc họp trên Go Meet, bạn đồng ý với các điều khoản dưới đây.</p>

      <h2>Tài khoản</h2>
      <ul>
        <li>Bạn chịu trách nhiệm giữ bí mật mật khẩu và mọi hoạt động diễn ra dưới tài khoản của mình.</li>
        <li>Thông tin đăng ký cần chính xác. Mỗi người chỉ nên dùng tài khoản của chính mình.</li>
      </ul>

      <h2>Cuộc họp</h2>
      <ul>
        <li>Mỗi cuộc họp có tối đa 1.000 người tham gia.</li>
        <li>
          Chủ phòng quyết định ai được vào phòng, ai được bật micro, camera, chia sẻ màn hình hay chat, và có thể mời người
          khác ra khỏi phòng.
        </li>
        <li>Người có link hoặc mã phòng có thể xin vào phòng. Chỉ gửi link cho người bạn muốn mời.</li>
      </ul>

      <h2>AI phiên dịch</h2>
      <ul>
        <li>
          Bản dịch do AI tạo ra và có thể sai. Với nội dung quan trọng như hợp đồng, y tế hay pháp lý, hãy xác nhận lại với
          người phiên dịch có chuyên môn.
        </li>
        <li>Mỗi tài khoản có hạn mức thời gian dùng AI phiên dịch. Hết hạn mức thì cần nâng hạn mức để tiếp tục.</li>
      </ul>

      <h2>Hành vi không được phép</h2>
      <ul>
        <li>Phát tán nội dung vi phạm pháp luật, quấy rối, lừa đảo hoặc xâm phạm quyền của người khác.</li>
        <li>Vào phòng họp khi không được mời, hoặc tìm cách vượt qua quyền của chủ phòng.</li>
        <li>Tấn công, dò quét hoặc làm quá tải hệ thống.</li>
      </ul>
      <p>Chúng tôi có thể tạm khoá tài khoản vi phạm các điều trên.</p>

      <h2>Thay đổi điều khoản</h2>
      <p>
        Khi điều khoản thay đổi, ngày cập nhật ở đầu trang sẽ thay đổi theo. Có câu hỏi, hãy gửi qua trang{' '}
        <Link href="/contact">Liên hệ</Link>.
      </p>
    </>
  );
}
