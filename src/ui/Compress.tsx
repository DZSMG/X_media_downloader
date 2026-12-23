import { useState } from "react";
import { mobile } from "../media/file";
import { Failure } from "../media/failure";
import { processGif } from "../engine/client";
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
export default function Compress() {
  const task = useTask();
  const [source, setSource] = useState<{ file: File; url: string }>(),
    [group, setGroup] = useState("Standard"),
    [target, setTarget] = useState("500 KB"),
    [square, setSquare] = useState(false),
    [hover, setHover] = useState(false);
  const preset: Record<string, number | null> =
    group === "Standard" ? standard : discord;
  const preview = useObjectUrl();
  function pick(files: FileList) {
    task.reset();
    preview.clear();
    setSource(undefined);
    const file = files[0],
      count = files.length;
    void task.start("Checking GIF…", async (signal) => {
      if (count !== 1)
        throw new Failure("bad-file", "Choose one GIF at a time.");
      if (!file.size)
        throw new Failure("bad-file", "The selected file is empty.");
      if (file.size > 8000000)
        throw new Failure(
          "bad-file",
          "This file exceeds the 8 MB input limit.",
        );
      const blob = await processGif(file, mobile(), signal, null, false, true);
      if (!signal.aborted) setSource({ file, url: preview.create(blob) });
    });
  }
  function run() {
    if (source)
      void task.start("Encoding GIF…", async (signal, progress) => {
        progress({ label: "Reading GIF…" });
        return {
          blob: await processGif(
            source.file,
            mobile(),
            signal,
            preset[target],
            square,
            false,
            ({ done, total, attempt }) =>
              progress({
                label: "Compressing · Pass " + attempt,
                done,
                total,
                unit: "frames",
              }),
          ),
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
        <small>GIF only · Up to 8 MB</small>
      </label>
      {!source ? (
        task.feedback
      ) : (
        <div className="result">
          <div>
            <img className="preview" src={source.url} alt="GIF preview" />
            <p>
              {source.file.name} · {size(source.file)}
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
            {task.feedback}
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
