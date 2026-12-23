import { useLayoutEffect, useRef, useState } from "react";
import { Failure } from "../media/failure";
import { Progress, type ProgressState } from "./Progress";
const faults: Record<string, string> = {
  invalid: "Paste a public X post link.",
  unavailable: "This post is unavailable.",
  empty: "No media in this post.",
  lookup: "Couldn’t reach the lookup services.",
  direct: "Can’t read this file here.",
  memory: "This media exceeds the memory limit for this device.",
  "read-file": "The browser couldn’t read the selected file. Choose it again.",
  save: "The browser couldn’t start the download. Use the download link below.",
  "cannot-fit": "Couldn’t meet this size.",
  "bad-file": "The file isn’t a GIF or contains damaged frames.",
  encode: "GIF encoding failed. Try a different file or quality.",
  decode:
    "This video couldn’t be decoded. It may be damaged or use an unsupported codec.",
};
export function size(blob: Blob) {
  return blob.size.toLocaleString("en-US") + " bytes";
}
// The user can switch panels between URL creation and React committing state.
export function useObjectUrl() {
  const current = useRef<string | undefined>(undefined);
  function clear() {
    if (current.current) URL.revokeObjectURL(current.current);
    current.current = undefined;
  }
  useLayoutEffect(() => clear, []);
  return {
    clear,
    create(blob: Blob) {
      clear();
      current.current = URL.createObjectURL(blob);
      return current.current;
    },
  };
}
export function useTask() {
  const output = useObjectUrl();
  const active = useRef<AbortController | null>(null);
  const [status, setStatus] = useState(""),
    [meter, setMeter] = useState<ProgressState>(),
    [reason, setReason] = useState(""),
    [error, setError] = useState(""),
    [out, setOut] = useState<{ blob: Blob; name: string; url: string }>();
  useLayoutEffect(() => () => active.current?.abort(), []);
  function reset() {
    output.clear();
    active.current?.abort();
    active.current = null;
    setError("");
    setReason("");
    setMeter(undefined);
    setStatus("");
    setOut(undefined);
  }
  async function start(
    message: string,
    work: (
      signal: AbortSignal,
      progress: (s: ProgressState) => void,
    ) => Promise<{ blob: Blob; name: string; auto?: boolean } | void>,
  ) {
    if (active.current) return;
    reset();
    const controller = (active.current = new AbortController()),
      signal = controller.signal;
    setStatus(message);
    try {
      const result = await work(signal, (s) => {
        if (!signal.aborted) {
          setStatus(s.label);
          setMeter(s);
        }
      });
      if (signal.aborted || !result) return;
      const url = output.create(result.blob);
      setOut({ ...result, url });
      if (result.auto) {
        const a = document.createElement("a");
        a.href = url;
        a.download = result.name;
        try {
          a.click();
        } catch {
          setError("save");
        }
      }
    } catch (e) {
      if (!signal.aborted) {
        if (e instanceof Failure) setReason(e.detail);
        setError(
          e instanceof Error && Object.hasOwn(faults, e.message)
            ? e.message
            : "encode",
        );
      }
    } finally {
      if (!signal.aborted) {
        active.current = null;
        setMeter(undefined);
        setStatus("");
      }
    }
  }
  const feedback = (
    <>
      <div role="status">
        {meter ? <Progress {...meter} /> : status || (out && size(out.blob))}
      </div>
      {error && (
        <p id="fault" role="alert">
          {reason || faults[error]}
        </p>
      )}
    </>
  );
  return { start, reset, out, feedback, error, busy: !!status };
}
