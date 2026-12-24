import { inspect, createResizer } from "./frames";
import { encoder } from "./encode";
import { frameCount, inputLimit, passes, type Info } from "./plan";

const tolerance = 18;

async function read(file: Blob, small: boolean) {
  if (!file.size || file.size > inputLimit(small)) throw Error("bad-file");
  return inspect(await file.arrayBuffer(), small);
}

export async function analyze(file: Blob, small: boolean): Promise<Info> {
  const { w, h, delays, transparent, compose, repeat } = await read(
    file,
    small,
  );
  const count = delays.length;
  const duration = delays.reduce((a, b) => a + b, 0);
  const indices = new Set([0, Math.floor(count / 2), count - 1]);
  const dense = new Set([
    ...indices,
    ...Array.from({ length: 11 }, (_, i) => Math.floor((count * (i + 1)) / 12)),
  ]);
  const samples = [passes.map(() => 0), passes.map(() => 0)];
  // Measure the first full image separately. Sample adjacent pairs for
  // subsequent frames so unchanged regions cost only their overlay bytes.
  const first = [passes.map(() => 0), passes.map(() => 0)];
  // Warm up small-scale trials over adjacent frames. Motion accumulates
  // relative to the last painted color, even across skipped pixels.
  const warm = new Set<number>();
  for (const end of dense)
    for (let i = Math.max(0, end - 2); i <= end; i++) warm.add(i);
  const trials = new Map<number, ReturnType<typeof encoder>>();
  const previous = new Uint8ClampedArray(transparent ? 0 : w * h * 4);
  compose((data, index) => {
    if (warm.has(index)) {
      for (const square of w === h ? [false] : [false, true]) {
        passes.forEach(([scale, colors], i) => {
          const warmTrial = scale <= 0.45 && !transparent;
          const sample = scale <= 0.45 ? dense : indices;
          if (!warmTrial && !sample.has(index)) return;
          const key = Number(square) * passes.length + i;
          const resize = createResizer(w, h, square, scale, transparent);
          const writer =
            (warmTrial && trials.get(key)) || encoder(!transparent, tolerance);
          const measure = (rgba: Uint8ClampedArray) => {
            const { pixels, width, height } = resize(rgba);
            return writer.frame(
              pixels,
              width,
              height,
              colors,
              delays[index],
              repeat,
              transparent,
            );
          };
          const slot = Number(square);
          if (warmTrial) {
            const bytes = measure(data);
            if (!index) first[slot][i] = bytes;
            else if (sample.has(index))
              samples[slot][i] += bytes / (sample.size - 1);
            writer.resetBytes();
            if (warm.has(index + 1)) trials.set(key, writer);
            else trials.delete(key);
          } else if (!index) first[slot][i] = measure(data);
          else {
            const before = transparent ? 0 : measure(previous);
            samples[slot][i] += (measure(data) - before) / (sample.size - 1);
          }
        });
      }
    }
    if (!transparent && indices.has(index + 1)) previous.set(data);
  });
  if (w === h) {
    samples[1] = samples[0];
    first[1] = first[0];
  }
  return { width: w, height: h, count, duration, samples, first };
}
function timeline(delays: number[], fps: number) {
  const duration = delays.reduce((sum, delay) => sum + delay, 0);
  const count = frameCount(delays.length, duration, fps);
  if (!fps || count === delays.length)
    return delays.map((delay, index) => ({ index, delay }));
  // Sample by presentation time, with cumulative rounding to avoid drift.
  const boundary = (i: number) =>
    10 * Math.round((i * duration) / (count * 10));
  let index = 0,
    end = delays[0];
  return Array.from({ length: count }, (_, i) => {
    const start = boundary(i);
    while (index < delays.length - 1 && end <= start) end += delays[++index];
    return { index, delay: boundary(i + 1) - start };
  });
}

export async function compress(
  file: Blob,
  small: boolean,
  max: number | null,
  square: boolean,
  fps: number,
  report?: (done: number, total: number, attempt: number) => void,
) {
  const source = file.slice(0, file.size, "image/gif");
  const { w, h, repeat, transparent, compose, delays, cap } = await read(
    file,
    small,
  );
  const original = !square && !fps;
  if (original && max && file.size < max) return source;
  const frames = timeline(delays, fps);
  let best: Blob | undefined = original ? source : undefined;
  let blocked = false;
  for (const [pass, [scale, colors]] of passes.entries()) {
    report?.(0, frames.length, pass + 1);
    let last = 0;
    const writer = encoder(!transparent, tolerance);
    const resize = createResizer(w, h, square, scale, transparent);
    let next = 0;
    try {
      compose((data, i) => {
        if (frames[next]?.index !== i) return;
        const { pixels, width, height } = resize(data);
        while (frames[next]?.index === i) {
          const size =
            writer.frame(
              pixels,
              width,
              height,
              colors,
              frames[next++].delay,
              repeat,
              transparent,
            ) + 1;
          if (size >= Math.min(max ?? Infinity, best?.size ?? Infinity))
            throw Error("skip");
          if (size > cap) {
            blocked = true;
            throw Error("skip");
          }
          const now = performance.now();
          if (next === frames.length || now - last >= 60) {
            report?.(next, frames.length, pass + 1);
            last = now;
          }
        }
      });
    } catch (e) {
      if (e instanceof Error && e.message === "skip") continue;
      throw e;
    }
    const out = writer.finish();
    if (max && out.size < max) return out;
    if (!best || out.size < best.size) best = out;
  }
  if (!max && best) return best;
  throw Error(blocked ? "memory" : "cannot-fit");
}
