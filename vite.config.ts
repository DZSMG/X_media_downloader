import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    include: ["gifenc", "gifuct-js", "mp4box", "@enaium/openh264-kmp"],
  },
  base: process.env.PAGES_BASE || "/",
});
