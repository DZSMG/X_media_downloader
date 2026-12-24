import { useEffect, useRef, useState } from "react";
import { parsePost, type Media } from "../media/post";
import { Lookups } from "../media/lookups";
import { mobile, readMedia, mediaLimit } from "../media/file";
import { convert } from "../engine/video";
import { Choices, Save } from "./shared";
import { useTask } from "./task";
function Preview({ item, url }: { item: Media; url: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [warning, setWarning] = useState("");
  useEffect(() => {
    const video = ref.current;
    if (video) {
      video.src = url;
      return () => {
        video.removeAttribute("src");
        video.load();
      };
    }
  }, [url]);
  return (
    <>
      {item.kind === "photo" ? (
        <img
          className="preview"
          src={url}
          alt="Selected post attachment"
          onError={() =>
            setWarning(
              "Image preview unavailable. The browser couldn’t load this image.",
            )
          }
        />
      ) : (
        <video
          ref={ref}
          className="preview"
          muted
          playsInline
          controls
          preload="metadata"
          onError={(e) => {
            const error = e.currentTarget.error;
            if (!error || error.code === 1) return;
            setWarning(
              error.code === 2
                ? "The video preview lost its network connection."
                : "The browser can’t play this preview. You can still try downloading the file.",
            );
          }}
          onLoadedData={() => setWarning("")}
          poster={item.poster}
        />
      )}
      {warning && <p className="preview-warning">{warning}</p>}
    </>
  );
}
export default function Download() {
  const task = useTask(),
    input = useRef<HTMLInputElement>(null),
    composition = useRef(false);
  const [link, setLink] = useState(""),
    [list, setList] = useState<Media[]>([]),
    [index, setIndex] = useState(0),
    [quality, setQuality] = useState(0),
    [format, setFormat] = useState(""),
    [duration, setDuration] = useState("3s");
  const item = list[index],
    url = item?.variants[quality]?.url ?? item?.url;
  const cached = useRef<{
    url: string;
    file: Awaited<ReturnType<typeof readMedia>>;
  } | null>(null);
  const [lookups] = useState(() => new Lookups());
  useEffect(() => () => lookups.cancel(), [lookups]);
  const pasteId = useRef(0);
  const [clipboardError, setClipboardError] = useState(false);
  function edit(value: string) {
    lookups.cancel();
    pasteId.current++;
    setClipboardError(false);
    cached.current = null;
    task.reset();
    setLink(value);
    setList([]);
  }
  function select(items: Media[], i: number) {
    cached.current = null;
    setList(items);
    setIndex(i);
    setQuality(0);
    setFormat(items[i].kind === "gif" ? "GIF" : "MP4");
    setDuration("3s");
  }
  function lookup(value = link, pasted = false) {
    if (composition.current || !value.trim() || (!pasted && task.busy)) return;
    pasteId.current++;
    setClipboardError(false);
    cached.current = null;
    setList([]);
    void task.start("Finding media…", async (signal) => {
      const items = await lookups.find(
        parsePost(value),
        pasted,
        signal,
        (first, full) => {
          setList((current) => (current === first ? full : current));
        },
      );
      if (!signal.aborted) select(items, 0);
    });
  }
  function paste(text: string) {
    const value = text.trim();
    if (
      value === link &&
      !task.error &&
      (task.busy || (item && lookups.fresh(parsePost(value))))
    ) {
      setClipboardError(false);
      return;
    }
    edit(value);
    lookup(value, true);
  }
  const photo = item?.kind === "photo",
    original = photo || format === "MP4";
  const action = "Download " + (photo ? "image" : format);
  function download() {
    void task.start("Downloading…", async (signal, progress) => {
      const small = mobile();
      let last = 0;
      const current = cached.current;
      const reuse =
        current?.url === url && current.file.blob.size <= mediaLimit(small);
      if (!reuse) progress({ label: "Downloading…", unit: "bytes", done: 0 });
      const file = reuse
        ? current.file
        : await readMedia(url, photo, small, signal, (done, total) => {
            const now = performance.now();
            if (done === 0 || !last || now - last >= 60 || done === total) {
              if (done) last = now;
              progress({ label: "Downloading…", unit: "bytes", done, total });
            }
          }).catch((error) => {
            if (!signal.aborted) lookups.invalidate(parsePost(link));
            throw error;
          });
      signal.throwIfAborted();
      const { blob, ext } = file;
      if (!photo) cached.current = { url, file };
      if (!original) progress({ label: "Preparing frames…" });
      const output = original
        ? blob
        : await convert(
            blob,
            small,
            format === "Sticker" ? parseInt(duration) : 0,
            signal,
            (done, total, attempt) =>
              progress({
                label:
                  format === "Sticker"
                    ? "Encoding sticker · Pass " + attempt
                    : "Encoding GIF…",
                unit: "frames",
                done,
                total,
              }),
          );
      return {
        blob: output,
        name:
          parsePost(link).id +
          "-" +
          (index + 1) +
          "." +
          (original ? ext : "gif"),
        auto: true,
      };
    });
  }
  return (
    <section aria-busy={task.busy} className={item ? "expanded" : ""}>
      <h1>Save media from X</h1>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          lookup();
        }}
      >
        <label htmlFor="link">Public post link</label>
        <div className="row">
          <div className="input">
            <input
              id="link"
              ref={input}
              type="text"
              inputMode="url"
              autoComplete="off"
              spellCheck={false}
              placeholder="https://x.com/user/status/…"
              aria-describedby={
                clipboardError
                  ? "paste-error"
                  : task.error
                    ? "fault"
                    : item
                      ? undefined
                      : "hint"
              }
              aria-invalid={task.error === "invalid"}
              value={link}
              onPaste={(e) => {
                if (composition.current) return;
                const text = e.clipboardData.getData("text/plain");
                if (!text.trim()) return;
                e.preventDefault();
                const el = e.currentTarget;
                const next = /^https?:\/\//i.test(text.trim())
                  ? text
                  : el.value.slice(0, el.selectionStart ?? 0) +
                    text +
                    el.value.slice(el.selectionEnd ?? el.value.length);
                paste(next);
              }}
              onChange={(e) => {
                if (
                  (e.nativeEvent as InputEvent).inputType === "insertFromPaste"
                )
                  paste(e.target.value);
                else edit(e.target.value);
              }}
              onCompositionStart={() => (composition.current = true)}
              onCompositionEnd={() => (composition.current = false)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && e.nativeEvent.isComposing)
                  e.preventDefault();
              }}
            />
            <button
              type="button"
              aria-label="Paste link"
              onClick={async () => {
                const request = ++pasteId.current;
                try {
                  const text = await navigator.clipboard.readText();
                  if (!text.trim()) throw Error();
                  if (
                    request === pasteId.current &&
                    input.current?.value === link
                  )
                    paste(text);
                } catch {
                  if (request !== pasteId.current) return;
                  setClipboardError(true);
                  input.current?.focus();
                }
              }}
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                aria-hidden="true"
              >
                <rect x="8" y="3" width="8" height="5" rx="2" />
                <path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2" />
              </svg>
            </button>
          </div>
          <button
            className={item ? "secondary" : "primary"}
            disabled={!link.trim() || task.busy}
          >
            Find media
          </button>
        </div>
        {!item && (
          <p id="hint">
            Pasting a link automatically checks it with FxTwitter or VxTwitter.
            Files are processed on this device.
          </p>
        )}
        {clipboardError && (
          <p id="paste-error" role="alert">
            Can’t read a link from the clipboard. Paste it directly into the
            field.
          </p>
        )}
      </form>
      {!item ? (
        task.feedback
      ) : (
        <div className="result">
          <div>
            <Preview key={url} item={item} url={url} />
            {list.length > 1 && (
              <div className="thumbs">
                {list.map((m, i) => (
                  <button
                    key={m.url}
                    aria-label={"Media " + (i + 1)}
                    aria-pressed={index === i}
                    onClick={() => {
                      task.reset();
                      select(list, i);
                    }}
                  >
                    {m.poster || m.kind === "photo" ? (
                      <img alt="" src={m.poster || m.url} />
                    ) : (
                      i + 1
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="controls">
            {!photo && (
              <>
                <Choices
                  label="Format"
                  options={["GIF", "Sticker", "MP4"]}
                  value={format}
                  change={(v) => {
                    task.reset();
                    setFormat(v);
                  }}
                />
                {format === "Sticker" && (
                  <Choices
                    label="Duration"
                    options={["3s", "6s"]}
                    value={duration}
                    change={(v) => {
                      task.reset();
                      setDuration(v);
                    }}
                  />
                )}
                {format === "GIF" && (
                  <small>
                    GIF keeps all frames at the selected resolution. MP4 can
                    reuse moving regions across frames, so it’s usually smaller.
                  </small>
                )}
                {item.variants.length > 1 && (
                  <label>
                    Quality
                    <select
                      value={quality}
                      onChange={(e) => {
                        task.reset();
                        cached.current = null;
                        setQuality(Number(e.target.value));
                      }}
                    >
                      {item.variants.map((v, i) => (
                        <option key={v.url} value={i}>
                          {v.height
                            ? v.height + "p"
                            : v.bitrate
                              ? v.bitrate / 1000 + " kbps"
                              : "Source " + (i + 1)}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </>
            )}
            {task.feedback}
            {task.error === "direct" ? (
              <a
                className="primary"
                href={url}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open original
              </a>
            ) : task.out ? (
              <Save out={task.out} label={action} />
            ) : (
              <button
                className="primary"
                disabled={task.busy}
                onClick={download}
              >
                {action}
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
