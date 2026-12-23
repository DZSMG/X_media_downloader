import { request } from "./resolve";
import { Failure, requestFailure } from "./failure";
export function mobile() {
  return matchMedia("(pointer: coarse), (max-width: 767px)").matches;
}
export function mediaLimit(small: boolean) {
  return small ? 15_000_000 : 40_000_000;
}
export async function readMedia(
  url: string,
  photo: boolean,
  small: boolean,
  signal: AbortSignal,
  progress?: (bytes: number, total?: number) => void,
) {
  const limit = mediaLimit(small);
  const tooLarge = new Failure(
    "direct",
    "File exceeds the " +
      limit / 1000000 +
      " MB limit. Open the original or choose a smaller version.",
  );
  const timeout = AbortSignal.timeout(45000);
  try {
    const res = await fetch(url, {
      ...request,
      signal: AbortSignal.any([signal, timeout]),
    });
    const reader = res.body?.getReader();
    const mime = res.headers.get("Content-Type")?.split(";")[0].toLowerCase();
    const lengthHeader = Number(res.headers.get("Content-Length"));
    const total =
      Number.isSafeInteger(lengthHeader) &&
      lengthHeader > 0 &&
      !res.headers.get("Content-Encoding")
        ? lengthHeader
        : undefined;
    if (
      !reader ||
      !res.ok ||
      res.status === 206 ||
      lengthHeader > limit ||
      mime === "text/html"
    ) {
      void reader?.cancel().catch(() => {});
      if (res.status === 206)
        throw new Failure(
          "direct",
          "The server sent only part of the file (HTTP 206). Open the original to retry.",
        );
      if (!res.ok)
        throw new Failure(
          "direct",
          "The media server returned HTTP " +
            res.status +
            ". " +
            (res.status === 429
              ? "Try again later."
              : "Refresh the post link or open the original."),
        );
      if (lengthHeader > limit) throw tooLarge;
      throw new Failure(
        "direct",
        reader
          ? "The server returned a web page instead of media."
          : "The server returned an empty file.",
      );
    }
    progress?.(0, total);
    const parts: BlobPart[] = [];
    let length = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.length;
      if (length > limit) {
        void reader.cancel().catch(() => {});
        throw tooLarge;
      }
      parts.push(value as Uint8Array<ArrayBuffer>);
      progress?.(length, total);
    }
    if (!length)
      throw new Failure("direct", "The server returned an empty file.");
    if (total && length !== total)
      throw new Failure(
        "direct",
        "The download size did not match the server response. Try again.",
      );
    const blob = new Blob(parts);
    const h = String.fromCharCode(
      ...new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
    );
    const ext = photo
      ? h.startsWith("\xff\xd8\xff")
        ? "jpg"
        : h.startsWith("\x89PNG\r\n\x1a\n")
          ? "png"
          : h.startsWith("RIFF") && h.endsWith("WEBP")
            ? "webp"
            : null
      : h.slice(4, 8) === "ftyp"
        ? "mp4"
        : null;
    if (!ext)
      throw new Failure(
        "direct",
        photo
          ? "The response is not a supported image."
          : "The response is not a valid MP4 file.",
      );
    return {
      blob: blob.slice(
        0,
        length,
        photo ? "image/" + (ext === "jpg" ? "jpeg" : ext) : "video/mp4",
      ),
      ext,
    };
  } catch (e) {
    signal.throwIfAborted();
    throw requestFailure(timeout.aborted ? timeout.reason : e, true);
  }
}
