# unplugin-compressor

[![npm](https://img.shields.io/npm/v/unplugin-compressor.svg)](https://www.npmjs.com/package/unplugin-compressor) [![CI](https://github.com/compressor-app/unplugin-compressor/actions/workflows/ci.yml/badge.svg)](https://github.com/compressor-app/unplugin-compressor/actions/workflows/ci.yml) [![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

> **Try Compressor free.** Every account starts with 200 MB of compression and full API access. No credit card needed. [Create a free account](https://app.compressor.app/signup?utm_source=github&utm_medium=readme&utm_campaign=unplugin-compressor)

Compresses the images of your build with [Compressor](https://compressor.app). One plugin for **Vite**, **Rollup**, **Rolldown**, **webpack**, **Rspack**, **esbuild** and **Next.js**.

Overview, examples and recipes: [compressor.app/integrations/vite](https://compressor.app/integrations/vite)

- Runs after a production build, on the images the build wrote: imported images, and whatever else lands in the output folder (the `public` folder of Vite, copied files).
- Your source files are never changed.
- Results are cached on disk: an image that did not change is not sent again, so only the first build takes longer.
- Does nothing in a dev server or in watch mode.
- A build without an API key still succeeds: the images are left as they are, with a warning.

## Install

```sh
npm install --save-dev unplugin-compressor
```

Create an API key at [app.compressor.app/api-keys](https://app.compressor.app/api-keys) and set it where the build runs:

```sh
export COMPRESSOR_API_KEY=your-api-key
```

## Use

<details open>
<summary>Vite</summary>

```js
// vite.config.js
import { defineConfig } from "vite";
import compressor from "unplugin-compressor/vite";

export default defineConfig({
    plugins: [compressor()]
});
```

This also covers what is built with Vite: SvelteKit, SolidStart, Remix and React Router, Qwik, VitePress.
</details>

<details>
<summary>Next.js</summary>

```js
// next.config.mjs
import { withCompressor } from "unplugin-compressor/next";

export default withCompressor({
    // your Next.js config
});
```

Needs Next.js 15.4 or newer; works with Turbopack and with webpack. It compresses the images you import (`import hero from "./hero.png"`), which Next.js writes to `.next/static/media`. Files in `public/` are served straight from your source folder and are not touched: compress those once with the [`cmpsr` command line](https://compressor.app/docs/api/cli) or on every pull request with the [GitHub Action](https://github.com/compressor-app/compress-action).
</details>

<details>
<summary>webpack</summary>

```js
// webpack.config.js
const compressor = require("unplugin-compressor/webpack");

module.exports = {
    plugins: [compressor()]
};
```

Runs when `mode` is `production`.
</details>

<details>
<summary>Rspack</summary>

```js
// rspack.config.js
const compressor = require("unplugin-compressor/rspack");

module.exports = {
    plugins: [compressor()]
};
```
</details>

<details>
<summary>Rollup and Rolldown</summary>

```js
// rollup.config.js
import compressor from "unplugin-compressor/rollup"; // or "unplugin-compressor/rolldown"

export default {
    plugins: [compressor()]
};
```
</details>

<details>
<summary>esbuild</summary>

```js
import { build } from "esbuild";
import compressor from "unplugin-compressor/esbuild";

await build({
    entryPoints: ["src/main.js"],
    bundle: true,
    outdir: "dist",
    loader: { ".png": "file", ".jpg": "file" },
    plugins: [compressor()]
});
```
</details>

## Options

All are optional. Pass them to the plugin, or as the second argument of `withCompressor`.

| Option | Default | What it does |
|---|---|---|
| `apiKey` | `COMPRESSOR_API_KEY` | Your API key. Keep it out of the repository. |
| `include` | `["jpg", "jpeg", "png", "webp", "avif", "gif", "svg"]` | The file extensions to compress. |
| `exclude` | `[]` | Files to leave alone: a part of the path (`"icons/"`) or a regular expression, matched against the path inside the output folder. |
| `level` | the one of the API (`high`) | `medium`, `high` or `ultra`. |
| `minSavings` | `1` | Keep a result only when it is at least this many percent smaller. |
| `concurrency` | `4` | How many files are sent at a time. |
| `cache` | `node_modules/.cache/unplugin-compressor` | A folder for the cache, or `false` for none. |
| `enabled` | production builds | `true` or `false` to decide yourself. |
| `failOnError` | `false` | Fail the build when a file cannot be compressed. By default the original is kept and a warning printed. |
| `silent` | `false` | Print warnings only. |

```js
compressor({
    level: "ultra",
    exclude: ["icons/", /\.min\.svg$/],
    failOnError: true
})
```

## In CI

Add the key as a secret and keep the cache between runs, so only new and changed images are sent:

```yaml
- uses: actions/cache@v4
  with:
    path: node_modules/.cache/unplugin-compressor
    key: compressor-${{ github.sha }}
    restore-keys: compressor-
- run: npm run build
  env:
    COMPRESSOR_API_KEY: ${{ secrets.COMPRESSOR_API_KEY }}
```

## Any other tool

The plugin is a thin layer over one function, for build tools that are not listed:

```js
import { compressDirectory } from "unplugin-compressor";

const summary = await compressDirectory("dist", { level: "high" });
// { files: 12, compressed: 11, cached: 0, failed: 0, before: 4812093, after: 1920311 }
```

## Development

```sh
npm install
npm test          # includes real builds with Vite, Rollup, webpack and esbuild; no API key needed
npm run build
```

## License

[MIT](LICENSE)
