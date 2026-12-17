import { CongTac } from "./MeetingPopup";
import type { TuyChonPhat } from "./IptvPlayer";
import type { UpscaleResolution, UpscaleState } from "./fsrRenderer";

export function IptvUpscaleSettings({ options, onChange, audioOnly, state }: {
  options: TuyChonPhat;
  onChange: (options: TuyChonPhat) => void;
  audioOnly: boolean;
  state?: UpscaleState;
}) {
  return <div className="mpop-muc">
    <div className="mpop-hang-tac">
      <b>Nâng độ phân giải FSR 1</b>
      <CongTac bat={options.nangDoPhanGiai} doi={(v) => onChange({ ...options, nangDoPhanGiai: v })}
        nhan="Nâng độ phân giải FSR 1" khoa={audioOnly} />
    </div>
    <label className="mpop-nhan-nho" htmlFor="iptv-upscale-target">Độ phân giải đích</label>
    <div className="mpop-chon">
      <select id="iptv-upscale-target" value={options.doPhanGiaiDich} disabled={audioOnly || !options.nangDoPhanGiai}
        onChange={(e) => onChange({ ...options, doPhanGiaiDich: Number(e.target.value) as UpscaleResolution })}>
        {[720, 1080, 1440, 2160].map((v) => <option key={v} value={v}>{v}p{v === 2160 ? " (4K)" : ""}</option>)}
      </select>
    </div>
    <p className="mpop-ghi-chu">Chỉ xử lý trên máy bạn; có thể tăng tải GPU. Giữ tỷ lệ video, tối đa 2× mỗi chiều.</p>
    {audioOnly ? <p className="mpop-ghi-chu">Chỉ áp dụng cho kênh có hình ảnh.</p>
      : options.nangDoPhanGiai && state?.message && <p className="mpop-ghi-chu" role="status">{state.message}</p>}
  </div>;
}
