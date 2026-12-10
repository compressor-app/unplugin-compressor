import { defineConfig } from "tsup";

export default defineConfig({
    entry: ["src/index.ts", "src/vite.ts", "src/rollup.ts", "src/rolldown.ts", "src/webpack.ts", "src/rspack.ts", "src/esbuild.ts", "src/next.ts"],
    format: ["esm", "cjs"],
    target: "node20",
    platform: "node",
    dts: true,
    clean: true,
    // module.exports = plugin for the entries with only a default export, so
    // require("unplugin-compressor/webpack") is the plugin itself.
    cjsInterop: true,
    splitting: true,
    // unplugin is ESM only; bundled so that require() works on every supported Node.
    noExternal: ["unplugin"]
});
