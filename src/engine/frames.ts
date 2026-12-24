import { decompressFrame, parseGIF } from "gifuct-js";
function valid(ok: unknown): asserts ok {
  if (!ok) throw Error("bad-file");
}

// gifuct pads incomplete streams with zeroes. Check the LZW lengths before decoding.
function checkCodes(
  data: number[],
  min: number,
  area: number,
  lengths: Uint16Array,
) {
  valid(min >= 2 && min <= 8);
  const clear = 1 << min;
  lengths.fill(1, 0, clear);
  let next = clear + 2,
    bits = min + 1,
    pos = 0,
    last = 0,
    count = 0;
  while (pos + bits <= data.length * 8) {
    const i = pos >> 3,
      code =
        ((data[i] | (data[i + 1] << 8) | (data[i + 2] << 16)) >> (pos % 8)) &
        ((1 << bits) - 1);
    pos += bits;
    if (code === clear) {
      next = clear + 2;
      bits = min + 1;
      last = 0;
      continue;
    }
    if (code === clear + 1) {
      valid(count === area);
      return;
    }
    valid(code < next || (code === next && last > 0));
    const size = code === next ? last + 1 : lengths[code];
    count += size;
    valid(count <= area);
    if (last && next < 4096) {
      lengths[next++] = last + 1;
      if (next === 1 << bits && bits < 12) bits++;
    }
    last = size;
  }
  throw Error("bad-file");
}
// Bound the number of objects the parser can allocate before it copies
// sub-blocks and color tables. File length alone does not bound that cost.
function checkLayout(bytes: Uint8Array) {
  const table = (flags: number) => (flags & 128 ? 6 << (flags & 7) : 0);
  let pos = 13 + table(bytes[10]),
    images = 0,
    extensions = 0;
  while (pos < bytes.length - 1) {
    const marker = bytes[pos++];
    if (marker === 0x2c) {
      if (++images > 5000) throw Error("memory");
      pos += 9 + table(bytes[pos + 8]) + 1;
    } else {
      valid(marker === 0x21);
      if (++extensions > 20000) throw Error("memory");
      valid([0xf9, 0xff, 0x01, 0xfe].includes(bytes[pos++]));
    }
    let chunks = 0;
    while (bytes[pos]) {
      if (++chunks > 65536) throw Error("memory");
      pos += 1 + bytes[pos];
    }
    valid(bytes[pos++] === 0);
  }
  valid(pos === bytes.length - 1 && images > 0);
  return images;
}
export function inspect(buffer: ArrayBuffer, small: boolean) {
  const bytes = new Uint8Array(buffer);
  valid(
    /^GIF8[79]a$/.test(String.fromCharCode(...bytes.slice(0, 6))) &&
      bytes.at(-1) === 59,
  );
  const count = checkLayout(bytes);
  const parsed = parseGIF(buffer);
  const { width: w, height: h, backgroundColorIndex } = parsed.lsd;
  const frames = parsed.frames.filter((f) => "image" in f);
  valid(w && h && frames.length === count);
  let repeat = -1;
  for (const f of parsed.frames)
    if (
      "application" in f &&
      /^(NETSCAPE2.0|ANIMEXTS1.0)$/.test(f.application.id)
    ) {
      const b = f.application.blocks;
      valid(b.length >= 3 && b[0] === 1);
      repeat = b[1] + 256 * b[2];
    }
  let largest = 0;
  for (const f of frames) {
    const { width, height, top, left } = f.image.descriptor;
    valid(width && height && left + width <= w && top + height <= h);
    largest = Math.max(largest, width * height);
  }
  const budget = (small ? 160 : 256) * 1024 ** 2;
  const free =
    budget -
    buffer.byteLength * 3 -
    frames.length * 2048 -
    w * h * 24 -
    largest * 20 -
    4_000_000;
  if (free < 4_000_000 || frames.length * w * h > 200_000_000)
    throw Error("memory");
  const transparent = frames.some((f) => f.gce?.extras.transparentColorGiven);
  // A transparent index on later overlays does not imply a transparent
  // canvas if the opaque first image stays underneath them.
  const first = frames[0];
  const opaque =
    !transparent ||
    (!first.gce?.extras.transparentColorGiven &&
      first.image.descriptor.width === w &&
      first.image.descriptor.height === h &&
      first.gce?.extras.disposal !== 3 &&
      frames.every((f) => f.gce?.extras.disposal !== 2));
  const bg = transparent ? undefined : parsed.gct?.[backgroundColorIndex];
  // Check the stream before decoding. Validate palette indices during composition.
  const lengths = new Uint16Array(4096);
  for (const f of frames) {
    const { descriptor, data } = f.image;
    checkCodes(
      data.blocks,
      data.minCodeSize,
      descriptor.width * descriptor.height,
      lengths,
    );
  }
  function compose(visit: (data: Uint8ClampedArray, i: number) => void) {
    const screen = new Uint8ClampedArray(w * h * 4);
    let snapshot: Uint8ClampedArray | undefined;
    if (bg)
      for (let i = 0; i < screen.length; i += 4) {
        screen.set(bg, i);
        screen[i + 3] = 255;
      }
    for (const [i, f] of frames.entries()) {
      const { width, height, left, top } = f.image.descriptor;
      const decoded = decompressFrame(f, parsed.gct, false);
      valid(decoded.colorTable);
      if (decoded.disposalType === 3) {
        snapshot ??= new Uint8ClampedArray(screen.length);
        snapshot.set(screen);
      }
      for (let y = 0; y < height; y++)
        for (let x = 0; x < width; x++) {
          const index = decoded.pixels[y * width + x];
          valid(index < decoded.colorTable.length);
          if (index === decoded.transparentIndex) continue;
          const color = decoded.colorTable[index],
            dst = ((y + top) * w + x + left) * 4;
          screen[dst] = color[0];
          screen[dst + 1] = color[1];
          screen[dst + 2] = color[2];
          screen[dst + 3] = 255;
        }
      visit(screen, i);
      if (decoded.disposalType === 3 && snapshot) screen.set(snapshot);
      else if (decoded.disposalType === 2)
        for (let y = top; y < top + height; y++) {
          const start = (y * w + left) * 4;
          screen.fill(0, start, start + width * 4);
          if (bg)
            for (let j = start; j < start + width * 4; j += 4) {
              screen.set(bg, j);
              screen[j + 3] = 255;
            }
        }
    }
  }
  return {
    w,
    h,
    repeat,
    transparent: !opaque,
    compose,
    delays: frames.map((f) => (f.gce?.delay ?? 0) * 10),
    cap: Math.floor(free / 4),
  };
}
export function createResizer(
  w: number,
  h: number,
  square: boolean,
  scale: number,
  transparent = false,
) {
  const sw = square ? Math.min(w, h) : w,
    sh = square ? sw : h;
  const width = Math.max(1, Math.round(sw * scale)),
    height = Math.max(1, Math.round(sh * scale));
  if (width === w && height === h)
    return (data: Uint8ClampedArray) => ({ pixels: data, width, height });
  const pixels = new Uint8ClampedArray(width * height * 4);
  const dst = new Uint32Array(pixels.buffer);
  const halfX =
    !transparent && sw / width >= 2 ? Math.floor(sw / width / 2) : 0;
  const halfY =
    !transparent && sh / height >= 2 ? Math.floor(sh / height / 2) * w : 0;
  const columns = Int32Array.from({ length: width }, (_, x) =>
    Math.floor((w - sw) / 2 + ((x + 0.5) * sw) / width - halfX / 2),
  );
  // Average four spatial samples on strong downscales. Keep nearest
  // neighbor at alpha boundaries to avoid introducing dark fringes.
  const avg = (a: number, b: number) =>
    (a & b) + (((a ^ b) & 0xfefefefe) >>> 1);
  return (data: Uint8ClampedArray) => {
    const src = new Uint32Array(
      data.buffer,
      data.byteOffset,
      data.byteLength / 4,
    );
    for (let y = 0; y < height; y++) {
      const row =
        Math.floor((h - sh) / 2 + ((y + 0.5) * sh) / height - halfY / (2 * w)) *
        w;
      for (let x = 0; x < width; x++) {
        const i = row + columns[x];
        const a = src[i],
          b = src[i + halfX],
          c = src[i + halfY],
          d = src[i + halfX + halfY];
        dst[y * width + x] = !halfX && !halfY ? a : avg(avg(a, b), avg(c, d));
      }
    }
    return { pixels, width, height };
  };
}
