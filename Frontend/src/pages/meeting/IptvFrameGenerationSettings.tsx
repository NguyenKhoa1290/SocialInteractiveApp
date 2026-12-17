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
      <b>Framegen 2×</b>
      <CongTac bat={options.taoKhungHinh} doi={(value) => onChange({ ...options, taoKhungHinh: value })}
        nhan="Framegen 2×" khoa={audioOnly} />
    </div>
    {audioOnly ? <p className="mpop-ghi-chu">Chỉ áp dụng cho kênh có hình ảnh.</p>
      : options.taoKhungHinh && state?.message && <p className="mpop-ghi-chu" role="status">{state.message}</p>}
  </div>;
}
