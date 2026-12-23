declare module "@enaium/openh264-kmp" {
  export type Decoder = {
    decoderCreate(): number;
    decoderDestroy(handle: number): void;
    decode(handle: number, accessUnit: string, timestamp: number): number;
    flush(handle: number): number;
    frameBlob(handle: number): string;
  };
  export default function init(url: string): Promise<Decoder>;
}
