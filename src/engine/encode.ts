import { GIFEncoder, quantize, applyPalette } from "gifenc";
export function encoder() {
  const gif = GIFEncoder();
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
      const palette = quantize(data, colors - Number(transparent));
      const pixels = applyPalette(data, palette);
      if (transparent) {
        palette.unshift([0, 0, 0]);
        for (let i = 0; i < pixels.length; i++)
          pixels[i] = data[4 * i + 3] === 0 ? 0 : pixels[i] + 1;
      }
      if (palette.length === 1) palette.push([0, 0, 0]);
      gif.writeFrame(pixels, w, h, {
        palette,
        repeat,
        delay,
        transparent,
        transparentIndex: 0,
        dispose: transparent ? 2 : 1,
      });
      return gif.bytesView().length;
    },
    // Drain only the byte stream. The encoder retains the GIF header state.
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
