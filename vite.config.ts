import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const API = `http://127.0.0.1:${process.env.PORT ?? 7171}`;

export default defineConfig({
  root: "web",
  plugins: [react()],
  build: { outDir: "../dist/web", emptyOutDir: true },
  server: {
    port: 5173,
    strictPort: true,
    open: true,
    // changeOrigin rewrites Host to the API's, which the server's localhost guard expects
    proxy: { "/api": { target: API, changeOrigin: true } },
  },
});
