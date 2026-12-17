export type FramegenMultiplier = 2 | 3 | 4;
export type FramegenModel = "fg2s" | "fg2";
export type FramegenOptions = { multiplier: FramegenMultiplier; model: FramegenModel };
export const FRAMEGEN_MODELS = {
  fg2s: { label: "FlyHighFG2s (Nhẹ)", weights: "flyhighfg2s.bin", manifest: "flyhighfg2s.json", graph: "graph2s.json" },
  fg2: { label: "FlyHighFG2 (Đầy đủ)", weights: "flyhighfg2.bin", manifest: "flyhighfg2.json", graph: "graph2.json" },
} as const;
