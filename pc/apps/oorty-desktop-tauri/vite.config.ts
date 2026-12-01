import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const HERE = fileURLToPath(new URL(".", import.meta.url));

const manualChunkName = (id: string): string | undefined => {
  const normalizedId = id.replaceAll("\\", "/");

  if (
    normalizedId.includes("/node_modules/react/") ||
    normalizedId.includes("/node_modules/react-dom/") ||
    normalizedId.includes("/node_modules/scheduler/")
  ) {
    return "vendor-react";
  }
  if (normalizedId.includes("/@shikijs/langs/") || normalizedId.includes("/@shikijs/themes/")) {
    return undefined;
  }
  if (
    normalizedId.includes("/node_modules/shiki/") ||
    normalizedId.includes("/node_modules/@shikijs/") ||
    normalizedId.includes("/node_modules/shikiji/")
  ) {
    return "vendor-shiki";
  }
  if (normalizedId.includes("/node_modules/@pierre/diffs/")) {
    return "vendor-diffs";
  }
  if (
    normalizedId.includes("/node_modules/mermaid/") ||
    normalizedId.includes("/node_modules/@mermaid-js/") ||
    normalizedId.includes("/node_modules/@streamdown/mermaid/")
  ) {
    return "vendor-mermaid";
  }
  if (normalizedId.includes("/node_modules/katex/")) {
    return "vendor-katex";
  }
  if (
    normalizedId.includes("/node_modules/pdfjs-dist/") ||
    normalizedId.includes("/node_modules/react-pdf/")
  ) {
    return "vendor-pdf";
  }
  if (
    normalizedId.includes("/node_modules/@aiden0z/pptx-renderer/") ||
    normalizedId.includes("/node_modules/@extend-ai/react-docx/") ||
    normalizedId.includes("/node_modules/@extend-ai/react-xlsx/") ||
    normalizedId.includes("/node_modules/docx-preview/")
  ) {
    return "vendor-office-preview";
  }
  if (normalizedId.includes("/node_modules/@xterm/")) {
    return "vendor-xterm";
  }
  if (normalizedId.includes("/node_modules/lucide-react/")) {
    return "vendor-icons";
  }
  if (
    normalizedId.includes("/node_modules/recharts/") ||
    normalizedId.includes("/node_modules/d3-") ||
    normalizedId.includes("/node_modules/victory-vendor/") ||
    normalizedId.includes("/node_modules/react-smooth/")
  ) {
    return "vendor-charts";
  }

  return undefined;
};

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: [
      { find: "@", replacement: resolve(HERE, "../../packages/ui/src") },
      {
        find: "@oorty/services",
        replacement: resolve(HERE, "../../packages/services/src/index.ts"),
      },
      { find: "d3-path", replacement: resolve(HERE, "../../node_modules/d3-path/src/index.js") },
      {
        find: /^shiki$/,
        replacement: resolve(HERE, "../../packages/ui/src/lib/shikiHighlighter.ts"),
      },
    ],
    dedupe: ["react", "react-dom", "shiki"],
  },
  server: {
    port: 5174,
    strictPort: true,
  },
  base: "./",
  build: {
    target: ["es2021", "chrome105", "safari15"],
    outDir: "dist",
    emptyOutDir: true,
    chunkSizeWarningLimit: 1500,
    reportCompressedSize: false,
    modulePreload: {
      resolveDependencies: (_filename, deps) =>
        deps.filter(
          (d) =>
            !/(?:vendor-mermaid|vendor-katex|vendor-pdf|vendor-office-preview|vendor-xterm|vendor-shiki|vendor-diffs|cytoscape|shiki)/.test(
              d,
            ),
        ),
    },
    rollupOptions: {
      output: {
        manualChunks: manualChunkName,
      },
    },
    rolldownOptions: {
      output: {
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            {
              name: (id) => manualChunkName(id) ?? null,
            },
          ],
        },
      },
    },
  },
});
