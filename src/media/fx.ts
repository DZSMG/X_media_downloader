import { items, obj } from "./items";
import type { Post } from "./post";
export const fx = {
  url: (p: Post) => "https://api.fxtwitter.com/" + p.handle + "/status/" + p.id,
  read(data: unknown) {
    const t = obj(data).tweet;
    if (!t || typeof t !== "object") throw Error("lookup");
    const m = obj(obj(t).media);
    if (Array.isArray(m.all)) return items(m.all);
    if (!obj(t).media && typeof obj(t).text === "string") return [];
    if (!Array.isArray(m.photos) && !Array.isArray(m.videos))
      throw Error("lookup");
    return items([
      ...(Array.isArray(m.photos)
        ? m.photos.map((x) => ({ type: "photo", ...obj(x) }))
        : []),
      ...(Array.isArray(m.videos)
        ? m.videos.map((x) => ({ type: "video", ...obj(x) }))
        : []),
    ]);
  },
};
