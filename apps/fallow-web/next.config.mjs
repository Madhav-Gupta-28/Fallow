/** @type {import('next').NextConfig} */
const nextConfig = {
  // The workspace packages ship TypeScript source with explicit .ts import
  // specifiers, because node 23 runs them directly and the repo has no build
  // step. Next has to transpile them rather than expect published JavaScript.
  transpilePackages: ["@fallow/core", "@fallow/mirror", "@fallow/agent", "@fallow/x402", "@fallow/tx"],
};
export default nextConfig;
