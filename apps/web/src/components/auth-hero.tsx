import { Brand, LangChip } from '@gg-meet/ui-web';

/** Nửa trái của trang đăng nhập/đăng ký: giới thiệu bằng chính ví dụ phiên dịch */
export function AuthHero() {
  return (
    <section className="hidden flex-[1.25] flex-col justify-between bg-ink p-14 text-paper lg:flex">
      <Brand />
      <div>
        <h1 className="max-w-[12ch] text-[clamp(40px,5vw,68px)] leading-[1.14] font-extrabold tracking-[-0.03em]">
          Nói tiếng của bạn. Cả phòng đều hiểu.
        </h1>
        <p className="mt-5 max-w-[46ch] text-[17px] text-mist">
          Họp với đối tác Trung Quốc hay khách hàng nước ngoài mà không cần phiên dịch viên. AI nghe bạn nói xong, rồi đọc
          lại bằng ngôn ngữ còn lại.
        </p>
        <div className="mt-11 grid max-w-[520px] gap-2.5">
          <div className="rounded-tile border-l-[3px] border-lang-zh bg-ink-2 px-[18px] py-3.5">
            <div className="mb-1 flex items-center gap-2 text-[12.5px] text-mist">
              <span className="font-zh">李伟</span> Lý Vĩ <LangChip tone="zh">中文</LangChip>
            </div>
            <p className="font-zh text-lg font-medium">我们下周开始测试第一批样品。</p>
          </div>
          <div className="ml-12 rounded-tile border border-dashed border-lang-vi px-[18px] py-3.5">
            <div className="mb-1 flex items-center gap-2 text-[12.5px] text-mist">
              AI phiên dịch đọc lại <LangChip tone="vi">Tiếng Việt</LangChip>
            </div>
            <p className="text-lg font-medium">Tuần sau chúng ta bắt đầu thử nghiệm lô mẫu đầu tiên.</p>
          </div>
        </div>
      </div>
      <p className="text-[13px] text-mist">Tối đa 1000 người mỗi cuộc họp</p>
    </section>
  );
}
