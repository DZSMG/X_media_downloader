import { GIFEncoder, quantize, applyPalette } from "gifenc";
export function encoder(reuseBackground = false, tolerance = 8) {
  const gif = GIFEncoder();
  let displayed: Uint8ClampedArray | undefined;
  return {
    frame(
      data: Uint8ClampedArray,
      w: number,
      h: number,
      colors: number,
      delay: number,
      repeat = 0,
      transparent = false,
    ) {
      const delta = reuseBackground && displayed !== undefined;
      let left = 0,
        top = 0,
        width = w,
        height = h;
      let pixels: Uint8Array;
      let palette: number[][];
      if (delta && displayed) {
        // Only moving pixels should compete for palette entries. Compare
        // against the actual displayed colors to bound drift over time.
        const mask = new Uint8Array(w * h);
        let right = -1,
          bottom = -1,
          count = 0;
        left = w;
        top = h;
        for (let i = 0, j = 0; i < mask.length; i++, j += 4) {
          if (
            Math.abs(data[j] - displayed[j]) <= tolerance &&
            Math.abs(data[j + 1] - displayed[j + 1]) <= tolerance &&
            Math.abs(data[j + 2] - displayed[j + 2]) <= tolerance
          )
            continue;
          const x = i % w,
            y = Math.floor(i / w);
          left = Math.min(left, x);
          right = Math.max(right, x);
          top = Math.min(top, y);
          bottom = y;
          mask[i] = 1;
          count++;
        }
        // Preserve even an unchanged frame and its delay.
        if (!count) {
          left = top = 0;
          width = height = 1;
          pixels = new Uint8Array(1);
          palette = [[0, 0, 0]];
        } else {
          width = right - left + 1;
          height = bottom - top + 1;
          const changed = new Uint8ClampedArray(count * 4);
          const packed = new Uint32Array(changed.buffer);
          const source = new Uint32Array(data.buffer, data.byteOffset, w * h);
          for (let i = top * w, k = 0; i < (bottom + 1) * w; i++)
            if (mask[i]) packed[k++] = source[i];
          palette = quantize(changed, colors - 1);
          const indices = applyPalette(changed, palette);
          pixels = new Uint8Array(width * height);
          let k = 0;
          for (let y = 0; y < height; y++)
            for (let x = 0; x < width; x++) {
              const i = (top + y) * w + left + x;
              if (!mask[i]) continue;
              const index = indices[k++],
                color = palette[index];
              pixels[y * width + x] = index + 1;
              displayed[4 * i] = color[0];
              displayed[4 * i + 1] = color[1];
              displayed[4 * i + 2] = color[2];
            }
          palette.unshift([0, 0, 0]);
        }
      } else {
        palette = quantize(data, colors - Number(transparent));
        pixels = applyPalette(data, palette);
        if (reuseBackground) {
          displayed = new Uint8ClampedArray(data.length);
          for (let i = 0; i < pixels.length; i++)
            displayed.set(palette[pixels[i]], 4 * i);
        }
      }
      if (transparent) {
        palette.unshift([0, 0, 0]);
        for (let i = 0; i < pixels.length; i++)
          pixels[i] = data[4 * i + 3] === 0 ? 0 : pixels[i] + 1;
      }
      if (palette.length === 1) palette.push([0, 0, 0]);
      const start = gif.bytesView().length;
      gif.writeFrame(pixels, width, height, {
        palette,
        repeat,
        delay,
        transparent: transparent || delta,
        colorDepth: Math.max(2, Math.ceil(Math.log2(palette.length))),
        transparentIndex: 0,
        dispose: transparent ? 2 : 1,
      });

      const bytes = gif.bytesView();
      if (left || top) {
        // gifenc writes zero offsets. Subsequent frames have an 8-byte
        // graphic control extension followed by the image descriptor.
        if (bytes[start + 8] !== 0x2c) throw Error("encode");
        bytes[start + 9] = left;
        bytes[start + 10] = left >> 8;
        bytes[start + 11] = top;
        bytes[start + 12] = top >> 8;
      }
      return bytes.length;
    },
    // Drain only the byte stream. The encoder retains the GIF header state.
    resetBytes() {
      gif.stream.reset();
    },
    takeChunk() {
      const chunk = new Blob([gif.bytesView() as Uint8Array<ArrayBuffer>]);
      gif.stream.reset();
      return chunk;
    },
    finish() {
      gif.finish();
      return new Blob([gif.bytes()], { type: "image/gif" });
    },
  };
}
