import { CongTac } from "./MeetingPopup";
import type { TuyChonPhat } from "./IptvPlayer";
import { upscaleTargetChoices, type UpscaleState } from "./upscaleSizing";

export function IptvUpscaleSettings({ options, onChange, audioOnly, state }: {
  options: TuyChonPhat;
  onChange: (options: TuyChonPhat) => void;
  audioOnly: boolean;
  state?: UpscaleState;
}) {
  const width = state?.sourceWidth ?? 0, height = state?.sourceHeight ?? 0;
  const targets = upscaleTargetChoices(width, height);
  const maxTarget = targets.at(-1) ?? 0;
  const selected = targets.length ? Math.min(maxTarget, Math.max(height, options.doPhanGiaiDich)) : "";
  // Keep a previously chosen custom height valid when an adaptive stream changes size.
  if (typeof selected === "number" && !targets.includes(selected)) { targets.push(selected); targets.sort((a, b) => a - b); }
  return <div className="mpop-muc">
    <div className="mpop-hang-tac">
      <b>Nâng độ phân giải FSRCNNX 8-0-4-1</b>
      <CongTac bat={options.nangDoPhanGiai} doi={(v) => onChange({ ...options, nangDoPhanGiai: v })}
        nhan="Nâng độ phân giải FSRCNNX 8-0-4-1" khoa={audioOnly} />
    </div>
    {!audioOnly && <p className="mpop-ghi-chu">{width && height
      ? `Video hiện tại: ${width} × ${height}.`
      : "Đang nhận diện độ phân giải video…"}</p>}
    <label className="mpop-nhan-nho" htmlFor="iptv-upscale-target">Độ phân giải đích</label>
    <div className="mpop-chon">
      <select id="iptv-upscale-target" value={selected} disabled={audioOnly || !options.nangDoPhanGiai || targets.length < 2}
        onChange={(e) => onChange({ ...options, doPhanGiaiDich: Number(e.target.value) })}>
        {!targets.length && <option value="">Chờ độ phân giải nguồn</option>}
        {targets.map((v) => <option key={v} value={v}>{v}p{v === 2160 ? " (4K)" : ""}{v === height ? " (video gốc)" : v === maxTarget ? " (tối đa)" : ""}</option>)}
      </select>
    </div>
    <p className="mpop-ghi-chu">Xử lý trên máy bạn bằng FSRCNNX x2; tải GPU cao hơn FSR. Giữ tỷ lệ video, tối đa 2× mỗi chiều. Nguồn EME/DRM dùng video gốc.</p>
    {audioOnly ? <p className="mpop-ghi-chu">Chỉ áp dụng cho kênh có hình ảnh.</p>
      : options.nangDoPhanGiai && state?.message && <p className="mpop-ghi-chu" role="status">{state.message}</p>}
  </div>;
}
