export type ProgressState = {
  label: string;
  done?: number;
  total?: number;
  unit?: "bytes" | "frames";
};
function bytes(n: number) {
  return n >= 1000000
    ? (n / 1000000).toFixed(2) + " MB"
    : n >= 1000
      ? (n / 1000).toFixed(1) + " KB"
      : n + " B";
}
export function Progress({ label, done, total, unit }: ProgressState) {
  const known =
    total !== undefined && total > 0 && done !== undefined && done <= total;
  const count = unit === "bytes" ? bytes : String;
  const detail =
    done === undefined
      ? ""
      : count(done) +
        (known ? " / " + count(total) : "") +
        (unit === "frames" ? " frames" : "");
  return (
    <div className="meter">
      <div>
        <span>{label}</span>
        {known && <b>{Math.floor((done * 100) / total)}%</b>}
      </div>
      <progress
        aria-label={label}
        max={known ? total : 1}
        value={known ? done : undefined}
      />
      {detail && <small>{detail}</small>}
    </div>
  );
}
