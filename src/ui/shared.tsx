import type { useTask } from "./task";
export function Choices({
  label,
  options,
  value,
  change,
}: {
  label: string;
  options: string[];
  value: string;
  change: (v: string) => void;
}) {
  return (
    <fieldset>
      <legend>{label}</legend>
      <div className="choices">
        {options.map((option) => (
          <label key={option}>
            <input
              type="radio"
              name={label}
              checked={value === option}
              onChange={() => change(option)}
            />
            {option}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
export function Save({
  out,
  label,
}: {
  out: NonNullable<ReturnType<typeof useTask>["out"]>;
  label: string;
}) {
  return (
    <a className="primary" href={out.url} download={out.name}>
      {label}
    </a>
  );
}
