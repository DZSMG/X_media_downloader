export function inputLimit(small: boolean) {
  return small ? 32_000_000 : 64_000_000;
}

// Each pass changes spatial detail, never the chosen frame count.
export const passes = [
  [1, 256],
  [0.85, 256],
  [0.7, 128],
  [0.55, 64],
  [0.45, 64],
  [0.37, 32],
  [0.3, 32],
  [0.25, 32],
  [0.2, 16],
  [0.17, 16],
  [0.14, 16],
  [0.12, 16],
  [0.1, 8],
  [0.07, 8],
] as const;

export type Info = {
  width: number;
  height: number;
  count: number;
  duration: number;
  samples: number[][];
  first: number[][];
};

export function frameCount(count: number, duration: number, fps: number) {
  if (!fps || !duration || count < 2) return count;
  return Math.min(count, Math.max(2, Math.round((duration * fps) / 1000)));
}

export function estimate(
  info: Info,
  bytes: number,
  fps: number,
  square: boolean,
  max: number | null,
) {
  const count = frameCount(info.count, info.duration, fps);
  const original = !square && !fps;
  if (original && max && bytes < max)
    return { count, bytes, unchanged: true, scale: 1 };
  const candidates = info.samples[Number(square)].map(
    (avg, i) =>
      Math.round(info.first[Number(square)][i] + avg * (count - 1)) + 1,
  );
  if (original) candidates.push(bytes);
  // Leave some room for unsampled motion near a preset boundary.
  const predicted =
    (max && candidates.find((size) => size < max * 0.96)) ||
    Math.min(...candidates);
  const index = candidates.indexOf(predicted);
  return {
    count,
    bytes: predicted,
    scale: passes[index]?.[0] ?? 1,
    unchanged: false,
  };
}
