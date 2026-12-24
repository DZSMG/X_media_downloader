import { createFile, MP4BoxBuffer, VisualSampleEntry } from "mp4box";
import type { Decoder } from "@enaium/openh264-kmp";

function check(ok: unknown): asserts ok {
  if (!ok) throw Error("encode");
}

// MP4 stores length-prefixed units. OpenH264 consumes Annex B start codes.
function annexB(data: Uint8Array, lengthBytes: number, headers: Uint8Array[]) {
  const parts = [...headers];
  for (let i = 0; i < data.length;) {
    check(i + lengthBytes <= data.length);
    let size = 0;
    for (let j = 0; j < lengthBytes; j++) size = size * 256 + data[i++];
    check(size > 0 && i + size <= data.length && parts.length < 8192);
    parts.push(data.subarray(i, i + size));
    i += size;
  }
  let binary = "";
  for (const part of parts) {
    binary += "\0\0\0\x01";
    for (let i = 0; i < part.length; i += 16384)
      binary += String.fromCharCode(...part.subarray(i, i + 16384));
  }
  return btoa(binary);
}

// The pinned decoder's HOK1 frame contains a 64-byte header followed by I420 planes.
function rgba(encoded: string, w: number, h: number) {
  const raw = atob(encoded.slice(2));
  check(raw.startsWith("HOK1") && raw.length >= 64);
  const header = new DataView(
    Uint8Array.from(raw.slice(0, 64), (c) => c.charCodeAt(0)).buffer,
  );
  const word = (i: number) => header.getUint32(i, true);
  check(word(4) === 1 && word(8) === w && word(12) === h && word(16) === 1);
  const sy = word(20),
    su = word(24),
    sv = word(28);
  const u = 64 + word(40),
    v = u + word(44);
  check(
    sy >= w &&
      su >= w / 2 &&
      sv >= w / 2 &&
      word(40) >= sy * h &&
      word(44) >= su * Math.ceil(h / 2) &&
      raw.length >= v + sv * Math.ceil(h / 2),
  );
  const pixels = new Uint8ClampedArray(w * h * 4);
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const l = 298 * (raw.charCodeAt(64 + sy * y + x) - 16) + 128;
      const b = raw.charCodeAt(u + su * (y >> 1) + (x >> 1)) - 128;
      const r = raw.charCodeAt(v + sv * (y >> 1) + (x >> 1)) - 128;
      pixels[i++] = (l + 409 * r) >> 8;
      pixels[i++] = (l - 100 * b - 208 * r) >> 8;
      pixels[i++] = (l + 516 * b) >> 8;
      pixels[i++] = 255;
    }
  return pixels;
}
export function openAvc(buffer: ArrayBuffer, api: Decoder) {
  const file = createFile(false);
  const bytes = new Uint8Array(buffer);
  file.appendBuffer(MP4BoxBuffer.fromArrayBuffer(buffer, 0));
  file.flush();
  const track = file
    .getInfo()
    .videoTracks.find((t) => /^avc[13]\./.test(t.codec));
  check(track?.video);
  const { width: w, height: h } = track.video;
  if (w * h > 4096 * 2160 || track.nb_samples > 500000) throw Error("memory");
  const samples = file.getTrackSamplesInfo(track.id);
  const description = samples[0]?.description;
  check(description instanceof VisualSampleEntry && description.avcC);
  const avc = description.avcC;
  const headers = [...avc.SPS, ...avc.PPS].map((unit) => unit.data);
  // Decode in file order, map output frames in presentation order (including B frames).
  const times = samples.map((s) => s.cts).sort((a, b) => a - b);
  const { timescale, duration: durationTicks } = track;
  // A leading decode offset can extend the media track past its playback edit.
  const edit = track.edits?.length === 1 ? track.edits[0] : undefined;
  const duration =
    edit &&
    edit.media_time === times[0] &&
    edit.media_rate_integer === 1 &&
    edit.media_rate_fraction === 0 &&
    edit.segment_duration > 0 &&
    edit.segment_duration / track.movie_timescale >
      (times[times.length - 1] - times[0]) / timescale
      ? edit.segment_duration / track.movie_timescale
      : durationTicks / timescale;
  check(
    w > 0 && h > 0 && duration > 0 && Number.isFinite(duration) && times.length,
  );
  let handle = 0,
    input = 0,
    output = -1;
  function decode(index: number) {
    check(index >= 0 && index < times.length);
    if (!handle || index === 0) {
      if (handle) api.decoderDestroy(handle);
      handle = api.decoderCreate();
      check(handle);
      input = 0;
      output = -1;
    }
    check(index > output);
    while (output < index) {
      const sample = samples[input];
      let code: number;
      if (sample) {
        const { offset, size, cts } = sample;
        check(offset >= 0 && size > 0 && offset + size <= bytes.length);
        const packet = annexB(
          bytes.subarray(offset, offset + size),
          avc.lengthSizeMinusOne + 1,
          input === 0 ? headers : [],
        );
        code = api.decode(handle, packet, cts);
        input++;
      } else {
        code = api.flush(handle);
        check(code === 1);
      }
      check(code === 0 || code === 1);
      if (code === 1) output++;
    }
    return rgba(api.frameBlob(handle), w, h);
  }
  function frame(time: number) {
    const timestamp = times[0] + time * timescale;
    let index = time === 0 ? 0 : Math.max(0, output);
    while (times[index + 1] <= timestamp) index++;
    if (time !== 0 && index === output) return;
    return decode(index);
  }
  // Round presentation boundaries rather than individual delays to avoid drift.
  function boundary(index: number) {
    if (index === times.length) return Math.round(duration * 100);
    return Math.round(((times[index] - times[0]) * 100) / timescale);
  }
  function delay(index: number) {
    const ticks = boundary(index + 1) - boundary(index);
    check(Number.isInteger(ticks) && ticks >= 0 && ticks <= 65535);
    return ticks * 10;
  }
  return { w, h, duration, frame, decode, delay, count: times.length };
}
