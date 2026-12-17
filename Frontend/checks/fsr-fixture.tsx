import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import { VideoUpscaler } from "../src/pages/meeting/VideoUpscaler";
import { IptvUpscaleSettings } from "../src/pages/meeting/IptvUpscaleSettings";
import { TUY_CHON_MAC_DINH } from "../src/pages/meeting/IptvPlayer";
import type { UpscaleState } from "../src/pages/meeting/upscaleSizing";
import "../src/index.css";
import "../src/pages/meeting/meeting.css";

export function Fixture() {
  const ref = useRef<HTMLVideoElement>(null);
  const [options, setOptions] = useState(TUY_CHON_MAC_DINH);
  const [state, setState] = useState<UpscaleState>({ active: false, message: "" });
  return <main style={{ padding: 20, maxWidth: 800, margin: "auto", "--s": 0.8 } as React.CSSProperties}>
    <div className="iptv-player-frame" style={{ height: 300 }}>
      <video id="source" ref={ref} controls autoPlay muted playsInline className="meet-iptv-video" />
      <VideoUpscaler videoRef={ref} enabled={options.nangDoPhanGiai} target={options.doPhanGiaiDich}
        sourceKey="fixture" onState={setState} colorClass="" />
    </div>
    <IptvUpscaleSettings options={options} onChange={setOptions} audioOnly={false} state={state} />
  </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
