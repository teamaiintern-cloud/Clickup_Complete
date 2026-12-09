/** @type {import('next').NextConfig} */
// Next.js 15's parallel webpack workers exhaust the limited memory available
// on some build hosts. Compilation runs in a single worker thread; static
// generation then runs in a single child process (worker threads cannot clone
// Next's generation callbacks). scripts/build.js sets NEXT_BUILD_PHASE.
const compiling = process.env.NEXT_BUILD_PHASE === "compile";

const nextConfig = {
  productionBrowserSourceMaps: false,
  outputFileTracingExcludes: {
    "*": ["./marketing-pages/**/*", "./public/assets/**/*", "./node_modules/@swc/**", "./node_modules/webpack//**"],
  },
  experimental: {
    cpus: 1,
    memoryBasedWorkersCount: false,
    workerThreads: compiling,
    webpackBuildWorker: compiling,
  },
};

export default nextConfig;
