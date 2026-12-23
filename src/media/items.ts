import type { Media, Variant } from "./post";
export function obj(x: unknown): Record<string, unknown> {
  return x && typeof x === "object" ? (x as Record<string, unknown>) : {};
}
function safe(v: unknown) {
  if (typeof v === "string")
    try {
      const u = new URL(v);
      if (
        u.protocol === "https:" &&
        !u.username &&
        !u.password &&
        !u.port &&
        ["video.twimg.com", "pbs.twimg.com"].includes(u.hostname)
      )
        return u.href;
    } catch {
      return;
    }
}
function positive(n: unknown) {
  return typeof n === "number" && Number.isFinite(n) && n > 0 ? n : undefined;
}
export function items(list: unknown[]): Media[] {
  const result: Media[] = [];
  for (const entry of list) {
    const r = obj(entry),
      type = r.type;
    const kind =
      type === "animated_gif" || type === "gif"
        ? "gif"
        : type === "image" || type === "photo"
          ? "photo"
          : type === "video"
            ? "video"
            : null;
    if (!kind) continue;
    const variants: Variant[] = [];
    const original = safe(r.url);
    if (kind !== "photo") {
      for (const v of Array.isArray(r.variants) ? r.variants : []) {
        const row = obj(v),
          url = safe(row.url),
          mime = row.content_type ?? row.contentType ?? row.type;
        if (
          !url ||
          !(
            mime === "video/mp4" ||
            (!mime && /\.mp4$/i.test(new URL(url).pathname))
          ) ||
          variants.some((x) => x.url === url)
        )
          continue;
        variants.push({
          url,
          bitrate: positive(row.bitrate),
          width: positive(row.width),
          height: positive(row.height),
        });
      }
      variants.sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      if (
        !variants.length &&
        original &&
        /\.mp4$/i.test(new URL(original).pathname)
      )
        variants.push({
          url: original,
          width: positive(r.width ?? obj(r.size).width),
          height: positive(r.height ?? obj(r.size).height),
        });
    }
    const url = kind === "photo" ? original : variants[0]?.url;
    if (url && !result.some((x) => x.url === url))
      result.push({
        url,
        kind,
        poster: safe(r.thumbnail_url ?? r.thumbnail),
        variants,
      });
  }
  if (list.length && !result.length) throw Error("lookup");
  return result;
}
