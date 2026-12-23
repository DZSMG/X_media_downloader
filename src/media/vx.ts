import { items, obj } from "./items";
import type { Post } from "./post";
export const vx = {
  url: (p: Post) => "https://api.vxtwitter.com/" + p.handle + "/status/" + p.id,
  read(data: unknown) {
    const list = obj(data).media_extended;
    if (!Array.isArray(list)) throw Error("lookup");
    return items(list);
  },
};
