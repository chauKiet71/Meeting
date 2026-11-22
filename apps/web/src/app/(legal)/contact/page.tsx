import type { Metadata } from 'next';
import { CONTACT_EMAIL, CONTACT_PHONE, CONTACT_PHONE_TEL } from '@/lib/site';

export const metadata: Metadata = { title: 'Liên hệ' };

export default function ContactPage() {
  return (
    <>
      <h1>Liên hệ</h1>
      <p>Gọi hotline hoặc gửi email cho chúng tôi khi bạn cần:</p>
      <ul>
        <li>Hỗ trợ khi gặp lỗi lúc tạo hoặc vào cuộc họp, hoặc khi dùng AI phiên dịch.</li>
        <li>Xem, sửa hoặc xoá dữ liệu tài khoản của bạn.</li>
        <li>Báo cáo lỗ hổng bảo mật hoặc người dùng vi phạm điều khoản.</li>
        <li>Nâng hạn mức AI phiên dịch.</li>
      </ul>

      <ul className="!list-none !pl-0">
        <li>
          Hotline: <a href={`tel:${CONTACT_PHONE_TEL}`}>{CONTACT_PHONE}</a>
        </li>
        <li>
          Email: <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
        </li>
      </ul>
      <p>Khi gửi yêu cầu về tài khoản, hãy dùng đúng email bạn đã đăng ký để chúng tôi xác minh.</p>
    </>
  );
}
