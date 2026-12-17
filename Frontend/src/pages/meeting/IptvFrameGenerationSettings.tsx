import { CongTac } from "./MeetingPopup";
import type { TuyChonPhat } from "./IptvPlayer";
import type { FrameGenerationState } from "./framegenRuntime";
import { FRAMEGEN_MODELS, type FramegenModel, type FramegenMultiplier } from "./framegenOptions";

export function IptvFrameGenerationSettings({ options, onChange, audioOnly, state }: {
  options: TuyChonPhat;
  onChange: (options: TuyChonPhat) => void;
  audioOnly: boolean;
  state?: FrameGenerationState;
}) {
  return <div className="mpop-muc">
    <div className="mpop-hang-tac">
      <b>Framegen</b>
      <CongTac bat={options.taoKhungHinh} doi={(value) => onChange({ ...options, taoKhungHinh: value })}
        nhan="Framegen" khoa={audioOnly} />
    </div>
    <label className="mpop-nhan-nho" htmlFor="iptv-framegen-factor">Hệ số khung hình</label>
    <div className="mpop-chon">
      <select id="iptv-framegen-factor" value={options.heSoKhungHinh ?? 2} disabled={audioOnly || !options.taoKhungHinh}
        onChange={(e) => onChange({ ...options, heSoKhungHinh: Number(e.target.value) as FramegenMultiplier })}>
        {[2, 3, 4].map((factor) => <option key={factor} value={factor}>{factor}×</option>)}
      </select>
    </div>
    <label className="mpop-nhan-nho" htmlFor="iptv-framegen-model">Model framegen</label>
    <div className="mpop-chon">
      <select id="iptv-framegen-model" value={options.modelKhungHinh ?? "fg2s"} disabled={audioOnly || !options.taoKhungHinh}
        onChange={(e) => onChange({ ...options, modelKhungHinh: e.target.value as FramegenModel })}>
        {(Object.keys(FRAMEGEN_MODELS) as FramegenModel[]).map((model) => <option key={model} value={model}>{FRAMEGEN_MODELS[model].label}</option>)}
      </select>
    </div>
    {audioOnly ? <p className="mpop-ghi-chu">Chỉ áp dụng cho kênh có hình ảnh.</p>
      : options.taoKhungHinh && state?.message && <p className="mpop-ghi-chu" role="status">{state.message}</p>}
  </div>;
}
