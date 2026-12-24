export class Failure extends Error {
  readonly detail: string;
  constructor(
    code:
      | "direct"
      | "lookup"
      | "unavailable"
      | "decode"
      | "encode"
      | "bad-file"
      | "memory",
    detail: string,
  ) {
    super(code);
    this.detail = detail;
  }
}
export function requestFailure(error: unknown, media: boolean) {
  const stage = media ? "Download" : "Post lookup";
  const code = media ? "direct" : "lookup";
  if (error instanceof Failure) return error;
  if (error instanceof Error && error.name === "TimeoutError")
    return new Failure(code, stage + " timed out. Please try again.");
  if (globalThis.navigator?.onLine === false)
    return new Failure(code, "You’re offline. Reconnect and try again.");
  if (
    !media &&
    (error instanceof SyntaxError ||
      (error instanceof Error && error.message === "lookup"))
  )
    return new Failure(
      code,
      "The lookup service returned an unreadable response or unsupported media.",
    );
  return new Failure(
    code,
    stage +
      " failed. The connection was interrupted or the browser blocked the request.",
  );
}
