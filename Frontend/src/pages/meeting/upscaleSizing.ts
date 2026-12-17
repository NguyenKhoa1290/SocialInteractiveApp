// Nonstandard source sizes also need an exact 2x target (e.g. 480p -> 960p).
export type UpscaleResolution = number;
export type UpscaleState = { active: boolean; message: string; sourceWidth?: number; sourceHeight?: number };

// Preserve the source aspect and limit the x2 model to at most 2x per axis.
export function upscaleOutputSize(width: number, height: number, target: number, limit = Infinity) {
  const scale = Math.min(target / height, 2, limit / width, limit / height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export function upscaleTargetChoices(width: number, height: number) {
  if (width <= 0 || height <= 0) return [];
  const maxHeight = Math.max(height, upscaleOutputSize(width, height, 2160).height);
  return [...new Set([height, ...[240, 360, 480, 540, 720, 1080, 1440, 2160]
    .filter((h) => h > height && h < maxHeight), maxHeight])];
}
