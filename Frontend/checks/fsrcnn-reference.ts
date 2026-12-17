// Independent CPU interpreter of the original mpv weight file, used only by
// the browser regression check. Full precision reference vs GPU FP16 buffers.
export function referenceFsrcnn(model: string, luma: Float64Array, width: number, height: number) {
  const maps = new Map<string, Float64Array>();
  const input = new Float64Array(width * height * 4);
  for (let i = 0; i < luma.length; i++) input[i * 4] = luma[i];
  maps.set("LUMA", input);
  const numbers = (s: string) => s.split(",").map(Number);
  const four = (a: number[]) => a.length === 1 ? Array(4).fill(a[0]) : a;
  for (const part of model.split("//!HOOK LUMA").slice(1, -1)) {
    const name = part.match(/\/\/!SAVE (\w+)/)![1];
    const bias = four(numbers(part.match(/vec4 res = vec4\(([^)]+)\)/)![1]));
    const slopeMatch = part.match(/res = max\(res, vec4\(0.0\)\) \+ vec4\(([^)]+)\)/);
    const slopes = slopeMatch ? four(numbers(slopeMatch[1])) : null;
    const ops = part.split("\n").filter((line) => line.startsWith("res +=")).map((line) => {
      const source = line.match(/(\w+)_texOff\((?:vec2\(([^)]+)\)|0)\)/)!;
      const coeff = line.match(/(?:vec4|mat4(?:x4)?)\(([^)]+)\)/);
      const offset = source[2] ? numbers(source[2]) : [0, 0];
      return { data: maps.get(source[1])!, offset, coeff: coeff ? numbers(coeff[1]) : null };
    });
    const result = new Float64Array(width * height * 4);
    for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
      const v = [...bias];
      for (const op of ops) {
        const px = Math.min(width - 1, Math.max(0, x + op.offset[0]));
        const py = Math.min(height - 1, Math.max(0, y + op.offset[1]));
        const base = (py * width + px) * 4;
        for (let row = 0; row < 4; row++) {
          if (!op.coeff) v[row] += op.data[base + row];
          else if (op.coeff.length === 4) v[row] += op.coeff[row] * op.data[base];
          else for (let col = 0; col < 4; col++) v[row] += op.coeff[col * 4 + row] * op.data[base + col];
        }
      }
      for (let c = 0; c < 4; c++) result[(y * width + x) * 4 + c] = slopes && v[c] < 0 ? v[c] * slopes[c] : v[c];
    }
    maps.set(name, result);
  }
  const values = maps.get("SUBCONV1")!;
  const output = new Uint8Array(width * height * 4);
  for (let y = 0; y < height * 2; y++) for (let x = 0; x < width * 2; x++) {
    const value = values[(Math.floor(y / 2) * width + Math.floor(x / 2)) * 4 + (x % 2) * 2 + y % 2];
    output[y * width * 2 + x] = Math.round(Math.min(1, Math.max(0, value)) * 255);
  }
  return output;
}
