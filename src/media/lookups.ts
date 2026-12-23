import type { Media, Post } from "./post";
import { resolve } from "./resolve";

function key(post: Post) {
  return post.handle.toLowerCase() + "/" + post.id;
}

// Keep the original signed URL and quality index while the user is interacting.
function addQualities(first: Media[], full: Media[]) {
  return first.map((m) => {
    if (m.kind !== "video" || m.variants.length !== 1) return m;
    const original = new URL(m.url);
    const match = full.find((f) => {
      const candidate = new URL(f.url);
      return (
        f.kind === "video" &&
        f.variants.length > 1 &&
        candidate.origin === original.origin &&
        candidate.pathname === original.pathname
      );
    });
    return match
      ? {
          ...m,
          variants: [
            { ...match.variants[0], url: m.url },
            ...match.variants.slice(1),
          ],
        }
      : m;
  });
}

export class Lookups {
  private entries = new Map<string, { expires: number; items: Media[] }>();
  private pending?: AbortController;

  cancel() {
    this.pending?.abort();
  }
  invalidate(post: Post) {
    this.entries.delete(key(post));
  }
  fresh(post: Post) {
    const hit = this.entries.get(key(post));
    return hit && hit.expires > Date.now() ? hit.items : undefined;
  }

  async find(
    post: Post,
    pasted: boolean,
    signal: AbortSignal,
    update: (first: Media[], full: Media[]) => void,
  ) {
    this.cancel();
    const hit = pasted && this.fresh(post);
    if (hit) return hit;
    this.invalidate(post);
    this.pending = new AbortController();
    const combined = AbortSignal.any([signal, this.pending.signal]);
    const entry = { expires: 0, items: [] as Media[] };
    const items = await resolve(post, combined, (first, full) => {
      entry.items = addQualities(first, full);
      update(first, entry.items);
    });
    combined.throwIfAborted();
    if (!entry.items.length) entry.items = items;
    entry.expires = Date.now() + 60000;
    if (this.entries.size >= 8)
      this.entries.delete(this.entries.keys().next().value!);
    this.entries.set(key(post), entry);
    return entry.items;
  }
}
