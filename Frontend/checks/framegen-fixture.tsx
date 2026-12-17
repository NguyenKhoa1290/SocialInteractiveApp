import { createRoot } from "react-dom/client";
import { useRef, useState } from "react";
import { VideoFrameGenerator } from "../src/pages/meeting/VideoFrameGenerator";
import { IptvFrameGenerationSettings } from "../src/pages/meeting/IptvFrameGenerationSettings";
import { TUY_CHON_MAC_DINH } from "../src/pages/meeting/IptvPlayer";
import type { FrameGenerationState } from "../src/pages/meeting/framegenRuntime";
import "../src/index.css";
import "../src/pages/meeting/meeting.css";

export function Fixture() {
  const ref = useRef<HTMLVideoElement>(null);
  const [options, setOptions] = useState(TUY_CHON_MAC_DINH);
  const [state, setState] = useState<FrameGenerationState>({ active: false, message: "" });
  return <main style={{ padding: 20, maxWidth: 800, margin: "auto", "--s": 0.8 } as React.CSSProperties}>
    <div className="iptv-player-frame" style={{ height: 300 }}>
      <video id="source" ref={ref} controls autoPlay muted playsInline className="meet-iptv-video" />
      <VideoFrameGenerator videoRef={ref} enabled={options.taoKhungHinh} multiplier={options.heSoKhungHinh} model={options.modelKhungHinh} sourceKey="fixture" onState={setState} colorClass="" />
    </div>
    <IptvFrameGenerationSettings options={options} onChange={setOptions} audioOnly={false} state={state} />
  </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture />);
