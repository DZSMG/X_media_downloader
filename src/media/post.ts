export type Post = { handle: string; id: string };
export type Variant = {
  url: string;
  bitrate?: number;
  width?: number;
  height?: number;
};
export type Media = {
  kind: "photo" | "gif" | "video";
  url: string;
  poster?: string;
  variants: Variant[];
};
export function parsePost(raw: string): Post {
  try {
    const u = new URL(raw.trim());
    const m =
      /^\/([A-Za-z0-9_]+)\/status\/([0-9]+)(?:\/(?:photo|video)\/[1-9][0-9]*)?\/?$/.exec(
        u.pathname,
      );
    if (
      m &&
      /^https:\/\//i.test(raw.trim()) &&
      !raw.includes("\\") &&
      u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      !u.port &&
      /^(?:(?:www|mobile)\.)?(x|twitter)\.com$/.test(u.hostname)
    )
      return { handle: m[1], id: m[2] };
  } catch {
    /* Invalid URL */
  }
  throw Error("invalid");
}
