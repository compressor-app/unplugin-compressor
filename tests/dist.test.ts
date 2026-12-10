import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The files that are published, loaded the two ways a config file loads them.
// Needs `npm run build` first; CI builds before it tests.
const root = path.resolve(import.meta.dirname, "..");
const entries = ["vite", "rollup", "rolldown", "webpack", "rspack", "esbuild"];
const built = fs.existsSync(path.join(root, "dist/index.cjs"));

const node = (flag: string, code: string) => execFileSync(process.execPath, [flag, code], { cwd: root, encoding: "utf8" }).trim();

describe.skipIf(!built)("the built package", () => {
    it("loads with require(), each entry being the plugin itself", () => {
        const code = `const out = {}; for (const name of ${JSON.stringify(entries)}) out[name] = typeof require("./dist/" + name + ".cjs"); out.next = typeof require("./dist/next.cjs").withCompressor; out.index = typeof require("./dist/index.cjs").compressDirectory; console.log(JSON.stringify(out));`;

        expect(JSON.parse(node("-e", code))).toEqual({ ...Object.fromEntries(entries.map((name) => [name, "function"])), next: "function", index: "function" });
    });

    it("loads with import", () => {
        const code = `const out = {}; for (const name of ${JSON.stringify(entries)}) out[name] = typeof (await import("./dist/" + name + ".js")).default; out.next = typeof (await import("./dist/next.js")).withCompressor; out.index = typeof (await import("./dist/index.js")).compressDirectory; console.log(JSON.stringify(out));`;

        expect(JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { cwd: root, encoding: "utf8" }).trim())).toEqual({ ...Object.fromEntries(entries.map((name) => [name, "function"])), next: "function", index: "function" });
    });

    it("builds with webpack from a CommonJS config", () => {
        const code = `
            const fs = require("fs"), os = require("os"), path = require("path");
            const webpack = require("webpack");
            const compressor = require("./dist/webpack.cjs");
            const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "upc-cjs-"));
            fs.writeFileSync(path.join(dir, "main.js"), 'import hero from "./hero.png"; console.log(hero);');
            fs.writeFileSync(path.join(dir, "hero.png"), Buffer.alloc(4000, 7));
            webpack({ mode: "production", context: dir, entry: "./main.js", output: { path: path.join(dir, "out"), assetModuleFilename: "[name][ext]" },
                module: { rules: [{ test: /\\.png$/, type: "asset/resource" }] },
                plugins: [compressor({ silent: true, cache: false, compress: async (name, data) => data.subarray(0, 1000) })] },
                (err, stats) => { if (err || stats.hasErrors()) { console.error(err || stats.toString()); process.exit(1); } console.log(fs.statSync(path.join(dir, "out/hero.png")).size); fs.rmSync(dir, { recursive: true }); });`;

        expect(node("-e", code)).toBe("1000");
    });
});
