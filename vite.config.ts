import { svelte } from "@sveltejs/vite-plugin-svelte";
import tailwindcss from "@tailwindcss/vite";
import { VitePWA } from "vite-plugin-pwa";
import { defineConfig } from "vitest/config";

const WORKER = "http://localhost:8787";
const TO_WORKER = { target: WORKER, changeOrigin: true, headers: { origin: WORKER } };

export default defineConfig({
  resolve: { alias: { $lib: "/src/lib" } },
  server: {
    // The Worker accepts changes only from its own origin.
    proxy: { "/api": TO_WORKER, "/agent/": TO_WORKER, "/mcp": TO_WORKER, "/authorize": TO_WORKER, "/oauth": TO_WORKER, "/.well-known": TO_WORKER },
    // The first line repeats Vite's defaults, which this list replaces. The second holds tokens and local ideas.
    fs: { deny: [
      ".env", ".env.*", "*.{crt,pem}", "**/.git/**",
      "**/.agent-tokens/**", ".dev.vars*", "**/.wrangler/**",
    ] },
  },
  plugins: [
    tailwindcss(),
    svelte(),
    VitePWA({
      registerType: "prompt",
      injectRegister: null,
      includeAssets: ["favicon.svg", "apple-touch-icon-180x180.png"],
      workbox: {
        globPatterns: ["**/*.{js,css,html,woff2,svg}"],
        navigateFallbackDenylist: [/^\/(api|agent|oauth|\.well-known)\//, /^\/(mcp|authorize)([/?]|$)/],
      },
      manifest: {
        id: "/",
        scope: "/",
        start_url: "/",
        name: "quno",
        short_name: "quno",
        description: "Write ideas down before they are gone.",
        display: "standalone",
        background_color: "#17252c",
        theme_color: "#17252c",
        share_target: {
          action: "/",
          method: "GET",
          params: { title: "title", text: "text", url: "url" },
        },
        icons: [
          { src: "pwa-192x192.png", sizes: "192x192", type: "image/png" },
          { src: "pwa-512x512.png", sizes: "512x512", type: "image/png" },
          { src: "maskable-icon-512x512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
        ],
      },
    }),
  ],
});
