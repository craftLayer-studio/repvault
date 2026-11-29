import type { NextConfig } from "next";

// `opennextjs-cloudflare build` runs `next build` with NEXT_PRIVATE_STANDALONE=true. Use that to
// keep PGlite (and its WASM) out of the Cloudflare Workers bundle.
const forWorkers = process.env.NEXT_PRIVATE_STANDALONE === "true";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // PGlite ships WebAssembly and node-postgres has optional native bits: load them from node_modules.
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  ...(forWorkers && {
    outputFileTracingExcludes: {
      "/*": ["node_modules/@electric-sql/**", "node_modules/.pnpm/@electric-sql+*/**", ".data/**", "src/**"],
    },
  }),
  webpack(config, { isServer, webpack }) {
    if (forWorkers && isServer) {
      config.plugins.push(
        // ./pglite (dev/test database) -> ./pglite-stub on Workers.
        new webpack.NormalModuleReplacementPlugin(/^\.\/pglite$/, "./pglite-stub"),
        // drizzle-orm/pglite pulls in @electric-sql/pglite; never reachable on Workers.
        new webpack.IgnorePlugin({ resourceRegExp: /^@electric-sql\/pglite|^drizzle-orm\/pglite/ }),
      );
    }
    return config;
  },
};

export default nextConfig;
