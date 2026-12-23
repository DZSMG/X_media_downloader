import { fx } from "./fx";
import { Failure, requestFailure } from "./failure";
import { vx } from "./vx";
import { obj } from "./items";
import type { Media, Post } from "./post";
export const request = {
  credentials: "omit",
  referrerPolicy: "no-referrer",
  redirect: "error",
} as const;
function check(status: number) {
  if ([401, 403].includes(status))
    throw new Failure(
      "unavailable",
      "Access to this post was denied (" +
        status +
        "). Check that the post is public.",
    );
  if ([404, 410].includes(status))
    throw new Failure(
      "unavailable",
      "Post not found (" + status + "). It may have been deleted.",
    );
  if (status === 429)
    throw new Failure(
      "lookup",
      "Lookup rate limit reached (429). Try again later.",
    );
  if (!Number.isInteger(status) || status < 100 || status > 599)
    throw Error("lookup");
  if (status !== 200)
    throw new Failure(
      "lookup",
      "The lookup service returned status " + status + ". Try again later.",
    );
}
async function query(service: typeof fx, p: Post, signal: AbortSignal) {
  signal.throwIfAborted();
  const timeout = AbortSignal.timeout(8000);
  try {
    const res = await fetch(service.url(p), {
      ...request,
      priority: "high",
      signal: AbortSignal.any([signal, timeout]),
    });
    check(res.status);
    const data: unknown = await res.json();
    check(Number(obj(data).code ?? 200));
    const media = service.read(data);
    if (!media.length) throw Error("empty");
    return media;
  } catch (e) {
    signal.throwIfAborted();
    if (e instanceof Error && ["empty", "unavailable"].includes(e.message))
      throw e;
    throw requestFailure(timeout.aborted ? timeout.reason : e, false);
  }
}

type Outcome = { media: Media[] } | { error: unknown };
async function attempt(
  service: typeof fx,
  p: Post,
  signal: AbortSignal,
): Promise<Outcome> {
  try {
    return { media: await query(service, p, signal) };
  } catch (error) {
    return { error };
  }
}
function unwrap(result: Outcome) {
  if ("error" in result) throw result.error;
  return result.media;
}

export async function resolve(
  p: Post,
  signal: AbortSignal,
  enrich?: (first: Media[], full: Media[]) => void,
) {
  signal.throwIfAborted();
  const stop = new AbortController();
  const combined = AbortSignal.any([signal, stop.signal]);
  const primary = attempt(fx, p, combined);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<null>((done) => {
    timer = setTimeout(() => done(null), 600);
  });
  const early = await Promise.race([primary, deadline]);
  clearTimeout(timer);
  signal.throwIfAborted();
  function fromPrimary(result: Outcome) {
    if (
      "error" in result &&
      result.error instanceof Failure &&
      result.error.message === "lookup"
    )
      return null;
    return unwrap(result);
  }
  if (early) return fromPrimary(early) ?? query(vx, p, signal);

  // Only a slow primary reaches this point. Keep it alive for missing qualities.
  const secondary = attempt(vx, p, combined);
  const winner = await Promise.race([
    primary.then((result) => ({ fx: true, result })),
    secondary.then((result) => ({ fx: false, result })),
  ]);
  signal.throwIfAborted();
  if (winner.fx) {
    try {
      return fromPrimary(winner.result) ?? unwrap(await secondary);
    } finally {
      stop.abort();
    }
  }
  if ("error" in winner.result)
    return fromPrimary(await primary) ?? unwrap(winner.result);
  const first = winner.result.media;
  if (enrich && first.some((m) => m.kind === "video")) {
    void primary.then((result) => {
      if (!signal.aborted && "media" in result) enrich(first, result.media);
    });
  } else stop.abort();
  return first;
}
