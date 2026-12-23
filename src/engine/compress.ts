import { inspect, createResizer } from "./frames";
import { encoder } from "./encode";
const attempts = [
  [1, 256, 1],
  [0.85, 256, 1],
  [0.7, 128, 1],
  [0.55, 64, 1],
  [0.45, 64, 2],
  [0.3, 32, 3],
  [0.2, 16, 4],
];
export async function compress(
  file: Blob,
  small: boolean,
  max: number | null,
  square: boolean,
  validate = false,
  report?: (done: number, total: number, attempt: number) => void,
) {
  if (!file.size || file.size > 8000000) throw Error("bad-file");
  const source = file.slice(0, file.size, "image/gif");
  const { w, h, repeat, transparent, compose, delays, cap } = inspect(
    await file.arrayBuffer(),
    small,
  );
  if (validate || (!square && max && file.size < max)) return source;
  let best: Blob | undefined = square ? undefined : source;
  for (const [pass, [scale, colors, step]] of attempts.entries()) {
    report?.(0, delays.length, pass + 1);
    let last = 0;
    const writer = encoder();
    const resize = createResizer(w, h, square, scale);
    let next = 0;
    try {
      compose((data, i) => {
        if (i !== next) return;
        next = Math.min(delays.length, i + step);
        if (!i && delays.length > 1) next = Math.min(next, delays.length - 1);
        let delay = delays[i];
        for (let k = i + 1; k < next; k++) {
          if (delay + delays[k] > 655350) {
            next = k;
            break;
          }
          delay += delays[k];
        }
        const { pixels, width, height } = resize(data);
        const size = writer.frame(
          pixels,
          width,
          height,
          colors,
          delay,
          repeat,
          transparent,
        );
        if (size >= Math.min(cap, max ?? Infinity, best?.size ?? Infinity))
          throw Error("skip");
        const now = performance.now();
        if (i + 1 === delays.length || now - last >= 60) {
          report?.(i + 1, delays.length, pass + 1);
          last = now;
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
  throw Error("cannot-fit");
}
