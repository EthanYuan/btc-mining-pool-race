import { build } from "../../race-sdk/node_modules/esbuild/lib/main.js";
import { resolve } from "node:path";
const web = resolve("../../apps/web/node_modules");
const sdk = resolve("../../race-sdk/node_modules");
await build({
  entryPoints: ["run.tsx"],
  outfile: "dist/run.mjs",
  platform: "node",
  target: "node22",
  format: "esm",
  jsx: "automatic",
  bundle: true,
  external: ["jsdom"],
  banner: {
    js: "import { createRequire } from 'node:module';const require = createRequire(import.meta.url);",
  },
  alias: { "@ckb-ccc/core": web + "/@ckb-ccc/core/dist/index.mjs" },
  nodePaths: [web, sdk],
  define: { "import.meta.env": "{}", "process.env.NODE_ENV": '"development"' },
});
