import { defineConfig } from "vite";

export default defineConfig({
  server: {
    port: 5190,
    proxy: {
      "/api": {
        target: "http://localhost:8181",
        changeOrigin: true,
      },
    },
  },
});