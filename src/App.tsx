import { useState } from "react";
import Download from "./ui/Download";
import Compress from "./ui/Compress";
export default function App() {
  const [tab, select] = useState("Download");
  return (
    <>
      <header>
        <nav>
          <strong>
            <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
              <rect width="28" height="28" rx="8" fill="currentColor" />
              <path
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
                fill="none"
                d="M7 9h10a4 4 0 0 1 4 4v1M21 19H11a4 4 0 0 1-4-4v-1M10 6 7 9l3 3m8 4 3 3-3 3"
              />
            </svg>
            X Media Downloader
          </strong>
          {["Download", "Compress"].map((t) => (
            <button key={t} aria-pressed={t === tab} onClick={() => select(t)}>
              {t}
            </button>
          ))}
        </nav>
      </header>
      <main>{tab === "Download" ? <Download /> : <Compress />}</main>
    </>
  );
}
