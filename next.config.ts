import type { NextConfig } from "next";

const nodeMajor = Number(process.versions.node.split(".")[0]);

const nextConfig: NextConfig = {
  output: "export",
  images: {
    unoptimized: true,
  },
  experimental: {
    agentFeedback: true,
    ...(process.platform === "win32" && {
      turbopackPluginRuntimeStrategy: nodeMajor >= 26 ? "forceWorkerThreads" : "workerThreads",
    }),
  },
  turbopack: {
    root: import.meta.dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
