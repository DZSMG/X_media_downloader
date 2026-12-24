import { useEffect, useState } from "react";
import { mobile } from "../media/file";
import { Failure } from "../media/failure";
import { analyzeGif, processGif } from "../engine/client";
import { estimate, inputLimit, frameCount, type Info } from "../engine/plan";
import { Choices, Save } from "./shared";
import { size, useTask, useObjectUrl } from "./task";
const standard = {
  "1 MB": 1000000,
  "500 KB": 500000,
  "200 KB": 200000,
  "As small as possible": null,
};
const discord = {
  "Emoji · 256 KB": 256000,
  "Sticker · 512 KB": 512000,
  "Avatar / Nitro · 1 MB": 1000000,
  "Free upload · 8 MB": 8000000,
};
function readable(bytes: number) {
  if (bytes < 1000) return bytes + " B";
  return bytes < 1000000
    ? (bytes / 1000).toFixed(1) + " KB"
    : (bytes / 1000000).toFixed(2) + " MB";
}
export default function Compress() {
  const task = useTask();
  const [source, setSource] = useState<{
      file: File;
      url: string;
      info: Info;
      small: boolean;
    }>(),
    [fps, setFps] = useState(0),
    [dimensions, setDimensions] = useState(""),
    [small, setSmall] = useState(mobile),
    [group, setGroup] = useState("Standard"),
    [target, setTarget] = useState("500 KB"),
    [square, setSquare] = useState(false),
    [hover, setHover] = useState(false);
  const preset: Record<string, number | null> =
    group === "Standard" ? standard : discord;
  const preview = useObjectUrl();
  useEffect(() => {
    const update = () => setSmall(mobile());
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, []);
  const info = source?.info;
  const rate = info?.duration ? (info.count * 1000) / info.duration : 0;
  const rates = info
    ? Array.from({ length: Math.min(50, Math.floor(rate)) }, (_, i) => i + 1)
        .filter(
          (value) => frameCount(info.count, info.duration, value) < info.count,
        )
        .reverse()
    : [];
  const plan =
    source &&
    estimate(source.info, source.file.size, fps, square, preset[target]);
  const predicted =
    info &&
    plan &&
    [info.width, info.height]
      .map((n) =>
        Math.max(
          1,
          Math.round(
            (square ? Math.min(info.width, info.height) : n) * plan.scale,
          ),
        ),
      )
      .join(" × ");
  function pick(files: FileList) {
    task.reset();
    preview.clear();
    setSource(undefined);
    setFps(0);
    const file = files[0],
      count = files.length;
    void task.start("Checking GIF…", async (signal) => {
      if (count !== 1)
        throw new Failure("bad-file", "Choose one GIF at a time.");
      if (!file.size)
        throw new Failure("bad-file", "The selected file is empty.");
      const limited = mobile();
      if (file.size > inputLimit(limited))
        throw new Failure(
          "bad-file",
          "This file exceeds the " +
            inputLimit(limited) / 1000000 +
            " MB input limit on this device.",
        );
      const info = await analyzeGif(file, limited, signal);
      if (!signal.aborted)
        setSource({
          file,
          info,
          small: limited,
          url: preview.create(file.slice(0, file.size, "image/gif")),
        });
    });
  }
  function run() {
    if (source)
      void task.start("Encoding GIF…", async (signal, progress) => {
        progress({ label: "Reading GIF…" });
        const blob = await processGif(
          source.file,
          source.small,
          signal,
          preset[target],
          square,
          fps,
          ({ done, total, attempt }) =>
            progress({
              label: "Compressing · Pass " + attempt,
              done,
              total,
              unit: "frames",
            }),
        );
        const header = new DataView(await blob.slice(6, 10).arrayBuffer());
        signal.throwIfAborted();
        setDimensions(
          header.getUint16(0, true) + " × " + header.getUint16(2, true),
        );
        return {
          blob,
          name: source.file.name.replace(/\.gif$/i, "") + "-compressed.gif",
        };
      });
  }
  return (
    <section aria-busy={task.busy} className={source ? "expanded" : ""}>
      <h1>Compress a GIF</h1>
      <label
        className={"drop " + (hover ? "hover" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          setHover(true);
        }}
        onDragLeave={() => setHover(false)}
        onDrop={(e) => {
          e.preventDefault();
          setHover(false);
          pick(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          accept=".gif,image/gif"
          aria-label="Choose GIF"
          aria-describedby={task.error ? "fault" : undefined}
          onChange={(e) => {
            if (e.target.files?.length) pick(e.target.files);
            e.target.value = "";
          }}
        />
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M12 16V3M6 9l6-6 6 6M4 15v4q0 2 2 2h12q2 0 2-2v-4" />
        </svg>
        <span>
          <b>{source ? "Choose another GIF" : "Choose a GIF"}</b> or drop it
          here
        </span>
        <small>
          GIF only · {inputLimit(small) / 1000000} MB max · 5,000 frames
        </small>
      </label>
      {!source || !info || !plan ? (
        <>
          {task.feedback}
          <p>
            Files stay on this device. Large frames can exceed the memory
            budget even under the input limit.
          </p>
        </>
      ) : (
        <div className="result">
          <div>
            <img className="preview" src={source.url} alt="GIF preview" />
            <p>
              {source.file.name} · {size(source.file)}
            </p>
            <p className="source-meta">
              {info.width} × {info.height} · {info.count} frames ·{" "}
              {info.duration
                ? (info.duration / 1000).toFixed(2) +
                  " s · " +
                  Number(rate.toFixed(2)) +
                  " fps avg."
                : "No frame timing"}
            </p>
          </div>
          <div className="controls">
            <Choices
              label="Preset"
              options={["Standard", "Discord"]}
              value={group}
              change={(v) => {
                task.reset();
                setGroup(v);
                setTarget(
                  v === "Standard" ? "500 KB" : Object.keys(discord)[0],
                );
                setSquare(v === "Discord");
              }}
            />
            <Choices
              label="Target size"
              options={Object.keys(preset)}
              value={target}
              change={(v) => {
                task.reset();
                setTarget(v);
              }}
            />
            {group === "Discord" && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={square}
                  onChange={(e) => {
                    task.reset();
                    setSquare(e.target.checked);
                  }}
                />
                Center crop to square
              </label>
            )}
            <label>
              Frame rate
              <select
                value={fps}
                disabled={!rates.length}
                onChange={(e) => {
                  task.reset();
                  setFps(Number(e.target.value));
                }}
              >
                <option value={0}>Original · {info.count} frames</option>
                {rates.map((value) => (
                  <option key={value} value={value}>
                    {value} fps · {frameCount(info.count, info.duration, value)}{" "}
                    frames
                  </option>
                ))}
              </select>
            </label>
            <div className="projection" aria-live="polite">
              <div>
                <span>{task.out ? "Output size" : "Estimated size"}</span>
                <strong>
                  {task.out
                    ? readable(task.out.blob.size)
                    : (plan.unchanged ? "" : "≈ ") + readable(plan.bytes)}
                </strong>
              </div>
              <small>
                {task.out ? dimensions : predicted} · {plan.count} frames ·{" "}
                {fps ? fps + " fps target" : "Original timing"}
              </small>
              <small>
                {plan.unchanged
                  ? "Already under the target. No changes needed."
                  : task.out
                    ? "Duration and loop settings preserved."
                    : target === "As small as possible"
                      ? "Tries every size and palette, then keeps the smallest file."
                      : "Reduces dimensions and colors until the file is below " +
                        readable(preset[target]!) +
                        "."}{" "}
                {!plan.unchanged &&
                  !task.out &&
                  (preset[target] && plan.bytes >= preset[target]!
                    ? "This target may be too small. Try a lower frame rate."
                    : "Estimate based on sample frames.")}
              </small>
            </div>
            <small>
              {rates.length
                ? "Lower fps keeps the duration but may make motion less smooth."
                : "No lower frame rate is available for this GIF."}
              {group === "Discord" &&
                " Discord sizes are output targets, not input limits."}
            </small>
            {!task.out && task.feedback}
            {task.out ? (
              <Save out={task.out} label="Download GIF" />
            ) : (
              <button className="primary" disabled={task.busy} onClick={run}>
                Compress GIF
              </button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
