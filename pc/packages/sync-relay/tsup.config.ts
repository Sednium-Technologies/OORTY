import { defineConfig } from "tsup";

export default defineConfig({
  entry: { server: "src/main.ts" },
  outDir: "dist",
  format: ["esm"],
  platform: "node",
  target: "node22",
  sourcemap: true,
  splitting: false,
  clean: true,
});
