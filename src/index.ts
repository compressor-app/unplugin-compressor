import path from "node:path";
import { createUnplugin, type UnpluginInstance } from "unplugin";
import { compressDirectory, type Options } from "./core";

export { compressDirectory };
export type { Options, Summary } from "./core";

const development = () => process.env.NODE_ENV === "development";

/**
 * Compresses the images a build writes, after it has written them. One plugin
 * for every bundler: import it from "unplugin-compressor/vite", "/rollup",
 * "/rolldown", "/webpack", "/rspack" or "/esbuild".
 */
export const unplugin: UnpluginInstance<Options | undefined, false> = createUnplugin((options = {}) => {
    // Vite: where the build goes, and whether this is a build at all.
    let viteDir: string | null = null;
    let viteRoot = process.cwd();
    let viteBuild = false;

    const run = async (dir: string | undefined | null, root: string, byDefault: boolean) => {
        if (dir && (options.enabled ?? byDefault)) {
            await compressDirectory(dir, options, root);
        }
    };

    type Output = { dir?: string; file?: string };
    const outputDir = (output: Output) => output.dir ?? (output.file ? path.dirname(output.file) : undefined);

    return {
        name: "unplugin-compressor",

        vite: {
            apply: "build",
            enforce: "post",
            configResolved(config) {
                viteRoot = config.root;
                viteDir = path.resolve(config.root, config.build.outDir);
                viteBuild = config.command === "build" && !config.build.watch;
            },
            // closeBundle runs after everything is on disk, the public folder included.
            async closeBundle() {
                await run(viteDir, viteRoot, viteBuild);
            }
        },

        rollup: {
            async writeBundle(output: Output) {
                await run(outputDir(output), process.cwd(), !this.meta.watchMode && !development());
            }
        },

        rolldown: {
            async writeBundle(output: Output) {
                await run(outputDir(output), process.cwd(), !this.meta.watchMode && !development());
            }
        },

        webpack(compiler) {
            compiler.hooks.afterEmit.tapPromise("unplugin-compressor", async () => {
                await run(compiler.outputPath, compiler.context, compiler.options.mode === "production" && !compiler.watchMode);
            });
        },

        rspack(compiler) {
            compiler.hooks.afterEmit.tapPromise("unplugin-compressor", async () => {
                await run(compiler.outputPath, compiler.context, compiler.options.mode === "production" && !compiler.watchMode);
            });
        },

        esbuild: {
            setup(build) {
                build.onEnd(async (result) => {
                    const { outdir, outfile, absWorkingDir } = build.initialOptions;
                    const root = absWorkingDir ?? process.cwd();
                    const dir = outdir ?? (outfile ? path.dirname(outfile) : undefined);

                    if (result.errors.length === 0 && dir) {
                        await run(path.resolve(root, dir), root, !development());
                    }
                });
            }
        }
    };
});

export default unplugin;
