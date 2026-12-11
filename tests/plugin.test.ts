import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { Plugin } from "rollup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { compressDirectory, type Options } from "../src/index";
import esbuildPlugin from "../src/esbuild";
import { withCompressor } from "../src/next";
import rolldownPlugin from "../src/rolldown";
import rollupPlugin from "../src/rollup";
import vitePlugin from "../src/vite";
import webpackPlugin from "../src/webpack";

const IMAGE = Buffer.alloc(4000, 7);
let dir: string;
let calls: string[];

// Stands in for the API: half the bytes come back.
const half = async (name: string, data: Buffer) => {
    calls.push(name);

    return data.subarray(0, data.length / 2);
};

const options = (more: Options = {}): Options => ({ compress: half, silent: true, ...more });

function write(relative: string, data: Buffer | string = IMAGE) {
    const file = path.join(dir, relative);

    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, data);

    return file;
}

/** The sizes of the files of a folder, by their path in it. */
function sizes(folder: string): Record<string, number> {
    const found: Record<string, number> = {};

    for (const entry of fs.readdirSync(folder, { withFileTypes: true, recursive: true })) {
        if (entry.isFile()) {
            found[path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join("/")] = fs.statSync(path.join(entry.parentPath, entry.name)).size;
        }
    }

    return found;
}

/** A Rollup plugin that adds one image to the output. */
const emits = (fileName: string): Plugin => ({
    name: "emit",
    generateBundle() {
        this.emitFile({ type: "asset", fileName, source: IMAGE });
    }
});

const images = (folder: string) => Object.entries(sizes(folder)).filter(([name]) => name.endsWith(".png"));

beforeEach(() => {
    dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "unplugin-compressor-"));
    calls = [];
    vi.stubEnv("COMPRESSOR_API_KEY", "");
    vi.stubEnv("NODE_ENV", "production");
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    fs.rmSync(dir, { recursive: true, force: true });
});

describe("a folder", () => {
    it("has its images compressed in place, and nothing else touched", async () => {
        write("out/a.png");
        write("out/deep/b.JPG");
        write("out/app.js", "console.log(1)");
        write("out/font.woff2");

        const summary = await compressDirectory(path.join(dir, "out"), options(), dir);

        expect(summary).toMatchObject({ files: 2, compressed: 2, cached: 0, failed: 0, before: 8000, after: 4000 });
        expect(sizes(path.join(dir, "out"))).toEqual({ "a.png": 2000, "deep/b.JPG": 2000, "app.js": 14, "font.woff2": 4000 });
    });

    it("is not sent again when nothing changed", async () => {
        write("out/a.png");
        await compressDirectory(path.join(dir, "out"), options(), dir);

        // The same build again: the source is back, the result comes from the cache.
        write("out/a.png");
        const again = await compressDirectory(path.join(dir, "out"), options(), dir);

        expect(again).toMatchObject({ compressed: 1, cached: 1 });
        expect(sizes(path.join(dir, "out"))["a.png"]).toBe(2000);

        // And over a folder that already holds the results: nothing to do.
        const third = await compressDirectory(path.join(dir, "out"), options(), dir);

        expect(third).toMatchObject({ compressed: 0, cached: 1 });
        expect(calls).toEqual(["a.png"]);
    });

    it("sends everything again without a cache, or with another level", async () => {
        write("out/a.png");
        await compressDirectory(path.join(dir, "out"), options(), dir);
        write("out/a.png");
        await compressDirectory(path.join(dir, "out"), options({ level: "ultra" }), dir);
        write("out/a.png");
        await compressDirectory(path.join(dir, "out"), options({ cache: false }), dir);

        expect(calls).toHaveLength(3);
    });

    it("keeps a file whose result is not worth it", async () => {
        write("out/a.png");

        const summary = await compressDirectory(path.join(dir, "out"), options({ compress: async (_, data) => data.subarray(0, 3990), minSavings: 5 }), dir);

        expect(summary).toMatchObject({ files: 1, compressed: 0 });
        expect(sizes(path.join(dir, "out"))["a.png"]).toBe(4000);
    });

    it("follows include and exclude", async () => {
        write("out/a.png");
        write("out/icons/b.png");
        write("out/c.gif");
        write("out/d.bmp");

        await compressDirectory(path.join(dir, "out"), options({ include: ["png", ".bmp"], exclude: ["icons/", /^nothing/] }), dir);

        expect(calls.sort()).toEqual(["a.png", "d.bmp"]);
    });

    it("keeps the original and warns when a file fails", async () => {
        write("out/a.png");
        write("out/b.png");

        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const failing = async (name: string, data: Buffer) => {
            if (name === "a.png") {
                throw new Error("quota used up");
            }

            return half(name, data);
        };

        const summary = await compressDirectory(path.join(dir, "out"), options({ compress: failing }), dir);

        expect(summary).toMatchObject({ compressed: 1, failed: 1 });
        expect(sizes(path.join(dir, "out"))).toEqual({ "a.png": 4000, "b.png": 2000 });
        expect(warn.mock.calls[0]?.[0]).toContain("a.png was not compressed: quota used up");

        // Asked to, it stops the build instead.
        write("out/a.png");
        await expect(compressDirectory(path.join(dir, "out"), options({ compress: failing, failOnError: true, cache: false }), dir)).rejects.toThrow("quota used up");
    });

    it("without a key leaves the files alone and says so once", async () => {
        write("out/a.png");
        write("out/b.png");

        const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
        const summary = await compressDirectory(path.join(dir, "out"), { silent: true }, dir);

        expect(summary).toMatchObject({ files: 2, compressed: 0, failed: 0 });
        expect(warn).toHaveBeenCalledTimes(1);
        expect(warn.mock.calls[0]?.[0]).toContain("No API key");
    });

    it("that does not exist is fine", async () => {
        expect(await compressDirectory(path.join(dir, "missing"), options(), dir)).toMatchObject({ files: 0 });
    });
});

describe("a real build", () => {
    it("with Vite: imported images and the public folder", async () => {
        const { build } = await import("vite");

        write("index.html", `<script type="module" src="/main.js"></script>`);
        write("main.js", `import hero from "./hero.png"; document.title = hero;`);
        write("hero.png");
        write("public/logo.png");

        await build({ root: dir, logLevel: "silent", configFile: false, build: { assetsInlineLimit: 0 }, plugins: [vitePlugin(options())] });

        const found = images(path.join(dir, "dist"));

        expect(found).toHaveLength(2);
        expect(found.every(([, bytes]) => bytes === 2000)).toBe(true);
        // The sources stay as they are.
        expect(fs.statSync(path.join(dir, "hero.png")).size).toBe(4000);
        expect(fs.statSync(path.join(dir, "public/logo.png")).size).toBe(4000);
    });

    it("with Vite, a dev server sends nothing", async () => {
        const { createServer } = await import("vite");

        write("index.html", "<p>hi</p>");
        write("public/logo.png");

        const server = await createServer({ root: dir, logLevel: "silent", configFile: false, plugins: [vitePlugin(options())], server: { middlewareMode: true } });

        await server.close();

        expect(calls).toEqual([]);
    });

    it("with Rollup", async () => {
        const { rollup } = await import("rollup");

        write("main.js", "export default 1;");

        const emit = emits("assets/hero.png");
        const bundle = await rollup({ input: path.join(dir, "main.js"), plugins: [emit, rollupPlugin(options())] });

        await bundle.write({ dir: path.join(dir, "dist") });
        await bundle.close();

        expect(images(path.join(dir, "dist"))).toEqual([["assets/hero.png", 2000]]);
    });

    it("with Rolldown", async () => {
        const { rolldown } = await import("rolldown");

        write("main.js", "export default 1;");

        const bundle = await rolldown({ input: path.join(dir, "main.js"), plugins: [emits("assets/hero.png") as never, rolldownPlugin(options()) as never] });

        await bundle.write({ dir: path.join(dir, "dist") });
        await bundle.close();

        expect(images(path.join(dir, "dist"))).toEqual([["assets/hero.png", 2000]]);
    });

    it("with Rollup in watch mode nothing is sent", async () => {
        const { watch } = await import("rollup");

        write("main.js", "export default 1;");

        const emit = emits("hero.png");
        const watcher = watch({ input: path.join(dir, "main.js"), plugins: [emit, rollupPlugin(options())], output: { dir: path.join(dir, "dist") } });

        await new Promise<void>((resolve, reject) => watcher.on("event", (event) => (event.code === "END" ? resolve() : event.code === "ERROR" ? reject(event.error) : undefined)));
        await watcher.close();

        expect(calls).toEqual([]);
        expect(images(path.join(dir, "dist"))).toEqual([["hero.png", 4000]]);
    });

    it("with webpack, in production mode only", async () => {
        const { default: webpack } = await import("webpack");

        write("main.js", `import hero from "./hero.png"; console.log(hero);`);
        write("hero.png");

        const run = (mode: "production" | "development") =>
            new Promise<void>((resolve, reject) => {
                webpack(
                    {
                        mode,
                        context: dir,
                        entry: "./main.js",
                        output: { path: path.join(dir, mode), assetModuleFilename: "[name][ext]" },
                        module: { rules: [{ test: /\.png$/, type: "asset/resource" }] },
                        plugins: [webpackPlugin(options())]
                    },
                    (err, stats) => (err || stats?.hasErrors() ? reject(err ?? new Error(stats?.toString())) : resolve())
                );
            });

        await run("development");
        expect(images(path.join(dir, "development"))).toEqual([["hero.png", 4000]]);
        expect(calls).toEqual([]);

        await run("production");
        expect(images(path.join(dir, "production"))).toEqual([["hero.png", 2000]]);
    });

    it("with esbuild", async () => {
        const { build } = await import("esbuild");

        write("main.js", `import hero from "./hero.png"; console.log(hero);`);
        write("hero.png");

        await build({ absWorkingDir: dir, entryPoints: ["main.js"], bundle: true, outdir: "dist", loader: { ".png": "file" }, logLevel: "silent", plugins: [esbuildPlugin(options())] });

        const found = images(path.join(dir, "dist"));

        expect(found).toHaveLength(1);
        expect(found[0]?.[1]).toBe(2000);
    });

    it("is switched off with enabled: false", async () => {
        const { build } = await import("esbuild");

        write("main.js", `import hero from "./hero.png"; console.log(hero);`);
        write("hero.png");

        await build({ absWorkingDir: dir, entryPoints: ["main.js"], bundle: true, outdir: "dist", loader: { ".png": "file" }, logLevel: "silent", plugins: [esbuildPlugin(options({ enabled: false }))] });

        expect(calls).toEqual([]);
    });
});

describe("Next.js", () => {
    it("compresses the images of the build after it, and keeps a hook that was there", async () => {
        write(".next/static/media/hero.abc123.png");
        write(".next/server/app.js", "x");
        write("public/logo.png");

        const before = vi.fn();
        const config = withCompressor({ reactStrictMode: true, compiler: { removeConsole: true, runAfterProductionCompile: before } }, options());

        expect(config.reactStrictMode).toBe(true);
        expect(config.compiler?.removeConsole).toBe(true);

        await config.compiler!.runAfterProductionCompile!({ distDir: path.join(dir, ".next"), projectDir: dir });

        expect(before).toHaveBeenCalledOnce();
        expect(sizes(dir)).toMatchObject({ ".next/static/media/hero.abc123.png": 2000, "public/logo.png": 4000 });
    });
});
