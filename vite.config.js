import { defineConfig } from "vite";
import { dirname, resolve } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [],
  server: {
    host: "0.0.0.0",
    hmr: true,
  },
  resolve: {
    alias: {
      "@paulkinlan/reactive-agent": resolve(__dirname, "lib"),
    },
  },
  build: {
    lib: {
      formats: ["es"],
      entry: {
        index: resolve(__dirname, "lib/index.js"),
      },
    },
    rollupOptions: {
      external: ["@preact/signals-core", "@paulkinlan/reactive-prompt"],
      output: {
        globals: {
          signalsCore: "@preact/signals-core",
        },
      },
    },
    sourcemap: true,
  },
});
