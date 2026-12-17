import { CongTac } from "./MeetingPopup";
import type { TuyChonPhat } from "./IptvPlayer";
import type { FrameGenerationState } from "./framegenRuntime";

export function IptvFrameGenerationSettings({ options, onChange, audioOnly, state }: {
  options: TuyChonPhat;
  onChange: (options: TuyChonPhat) => void;
  audioOnly: boolean;
  state?: FrameGenerationState;
}) {
  return <div className="mpop-muc">
    <div className="mpop-hang-tac">
      <b>Framegen 2× · Thử nghiệm</b>
      <CongTac bat={options.taoKhungHinh} doi={(value) => onChange({ ...options, taoKhungHinh: value })}
        nhan="Framegen 2×" khoa={audioOnly} />
    </div>
    <p className="mpop-ghi-chu">Nội suy thêm khung hình trên GPU của máy tính. Video không DRM, xử lý tối đa 1080p; tốc độ phụ thuộc GPU và màn hình.</p>
    {audioOnly ? <p className="mpop-ghi-chu">Chỉ áp dụng cho kênh có hình ảnh.</p>
      : options.taoKhungHinh && state?.message && <p className="mpop-ghi-chu" role="status">{state.message}</p>}
  </div>;
}
