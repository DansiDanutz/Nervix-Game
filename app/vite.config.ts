import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

type Command = "serve" | "build";

/**
 * The Nervix World API the dev server proxies to. There is deliberately no
 * default: port 8787 belongs to another service on this machine, so a dev or
 * test run must name its own API (Playwright sets VITE_API_TARGET).
 */
export function apiTarget(env: Record<string, string | undefined>, command: Command): string {
  const target = env.VITE_API_TARGET?.trim();
  if (target) return target;
  if (command === "serve") {
    throw new Error("Set VITE_API_TARGET to the Nervix World API (for example http://127.0.0.1:28797). There is no default port. `vite preview` reuses the same /api and /presence proxy, so it needs it too.");
  }
  return "";
}

const THREE_ENTRIES = [
  "three",
  "three/webgpu",
  "three/tsl",
  "three/examples/jsm/tsl/display/GTAONode.js",
  "three/examples/jsm/tsl/display/SSRNode.js",
  "three/examples/jsm/tsl/display/BloomNode.js",
  "three/examples/jsm/tsl/display/TRAANode.js",
  "three/examples/jsm/tsl/display/FXAANode.js",
  "three/examples/jsm/postprocessing/EffectComposer.js",
  "three/examples/jsm/postprocessing/RenderPass.js",
  "three/examples/jsm/postprocessing/GTAOPass.js",
  "three/examples/jsm/postprocessing/UnrealBloomPass.js",
  "three/examples/jsm/postprocessing/OutputPass.js",
  "three/examples/jsm/postprocessing/ShaderPass.js",
  "three/examples/jsm/utils/SkeletonUtils.js",
  "@react-three/fiber",
  "@react-three/drei",
];

export default defineConfig(({ command }) => {
  const target = apiTarget(process.env, command);
  return {
    plugins: [react()],
    // Pre-bundle every three entry the app imports in one pass, so the lazily loaded WebGPU kit
    // (src/render/webgpu) shares three's core with the WebGL path instead of a second copy.
    optimizeDeps: { include: THREE_ENTRIES },
    server: {
      port: 5173,
      // The DEV corner view (src/corner) and round square (src/square) read their models and pictures from the repo's assets, outside app/.
      fs: { allow: [".", "../assets/models", "../assets/textures/corner"] },
      // xfwd: changeOrigin rewrites Host to the API's own, so the API can tell
      // a client on another machine (a Vite server reached over the LAN or
      // Funnel) only from the X-Forwarded-For hop the proxy appends. A devCode
      // API refuses sign-in and demo payments to any non-loopback hop.
      proxy: {
        "/api": {
          target,
          changeOrigin: true,
          xfwd: true,
          cookieDomainRewrite: "localhost",
          rewrite: (p: string) => p.replace(/^\/api/, ""),
        },
        // Same-origin WebSocket, so the HttpOnly session cookie reaches the
        // presence upgrade and the server can bind the connection to it.
        "/presence": {
          target,
          ws: true,
          changeOrigin: true,
          xfwd: true,
        },
      },
    },
    build: {
      target: "es2022",
      sourcemap: true,
      rollupOptions: {
        output: {
          manualChunks: {
            three: ["three", "@react-three/fiber", "@react-three/drei"],
            react: ["react", "react-dom"],
          },
        },
      },
    },
  };
});
