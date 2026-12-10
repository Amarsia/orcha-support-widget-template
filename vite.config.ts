import path from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

import { widgetConfig, type WidgetConfig } from "./config/widget";
import { applyHtmlMeta } from "./server/lib/html-meta";

const root = path.resolve(import.meta.dirname);

function htmlMetaPlugin(): Plugin {
  return {
    name: "orcha-html-meta",
    async transformIndexHtml(html, ctx) {
      let cfg: WidgetConfig = widgetConfig;
      if (ctx.server) {
        try {
          const mod = await ctx.server.ssrLoadModule(path.join(root, "config", "widget.ts"));
          if (mod?.widgetConfig) cfg = mod.widgetConfig as WidgetConfig;
        } catch {
          // Fall back to config loaded at startup
        }
      }
      return applyHtmlMeta(html, {
        title: cfg.name,
        description: cfg.description,
        icon: cfg.icon,
      });
    },
  };
}

export default defineConfig({
  root: path.join(root, "web"),
  publicDir: path.join(root, "web", "public"),
  plugins: [react(), tailwindcss(), htmlMetaPlugin()],
  resolve: {
    alias: {
      "@": root,
    },
  },
  build: {
    outDir: path.join(root, "dist", "client"),
    emptyOutDir: true,
  },
  server: {
    port: 3000,
    proxy: {
      "/api": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
      "/embed.js": {
        target: "http://127.0.0.1:3001",
        changeOrigin: true,
      },
    },
  },
});
