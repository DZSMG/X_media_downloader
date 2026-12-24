declare module "gifenc" {
  export function quantize(data: Uint8ClampedArray, count: number): number[][];
  export function applyPalette(
    data: Uint8ClampedArray,
    palette: number[][],
  ): Uint8Array;
  export function GIFEncoder(): {
    stream: { reset(): void };
    writeFrame(
      pixels: Uint8Array,
      w: number,
      h: number,
      opts: {
        palette: number[][];
        repeat: number;
        delay: number;
        transparent: boolean;
        colorDepth: number;
        transparentIndex: number;
        dispose: number;
      },
    ): void;
    finish(): void;
    bytes(): Uint8Array<ArrayBuffer>;
    bytesView(): Uint8Array;
  };
}
