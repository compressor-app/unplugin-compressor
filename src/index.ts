import path from "node:path";
import { compressDirectory, type Options } from "./core";

export { compressDirectory };
export type { Options, Summary } from "./core";

// The plugins below compress the images a build has written, after it wrote
// them. They use nothing but each bundler's own "the build is done" hook, so
// the package needs no bundler installed and none of their types.

const NAME = "unplugin-compressor";
const development = () => process.env.NODE_ENV === "development";

async function run(options: Options, dir: string | undefined | null, root: string, byDefault: boolean): Promise<void> {
    if (dir && (options.enabled ?? byDefault)) {
        await compressDirectory(dir, options, root);
    }
}

interface Output {
    dir?: string;
    file?: string;
}

const outputDir = (output: Output) => output.dir ?? (output.file ? path.dirname(output.file) : undefined);

/** Vite. Also covers the public folder, which Vite copies into the build. */
export function vite(options: Options = {}) {
    let dir: string | null = null;
    let root = process.cwd();
    let build = false;

    return {
        name: NAME,
        apply: "build" as const,
        enforce: "post" as const,
        configResolved(config: { root: string; command: string; build: { outDir: string; watch?: unknown } }) {
            root = config.root;
            dir = path.resolve(config.root, config.build.outDir);
            build = config.command === "build" && !config.build.watch;
        },
        // closeBundle runs once everything is on disk.
        async closeBundle() {
            await run(options, dir, root, build);
        }
    };
}

/** Rollup. */
export function rollup(options: Options = {}) {
    return {
        name: NAME,
        async writeBundle(this: { meta: { watchMode: boolean } }, output: Output) {
            await run(options, outputDir(output), process.cwd(), !this.meta.watchMode && !development());
        }
    };
}

/** Rolldown: the same hook as Rollup. */
export const rolldown = rollup;

interface Compiler {
    outputPath: string;
    context: string;
    watchMode?: boolean;
    options: { mode?: string };
    hooks: { afterEmit: { tapPromise(name: string, fn: () => Promise<void>): void } };
}

/** webpack. Runs when mode is "production". */
export function webpack(options: Options = {}) {
    return {
        apply(compiler: Compiler) {
            compiler.hooks.afterEmit.tapPromise(NAME, async () => {
                await run(options, compiler.outputPath, compiler.context, compiler.options.mode === "production" && !compiler.watchMode);
            });
        }
    };
}

/** Rspack: the same hook as webpack. */
export const rspack = webpack;

interface EsbuildBuild {
    initialOptions: { outdir?: string; outfile?: string; absWorkingDir?: string };
    onEnd(callback: (result: { errors: unknown[] }) => Promise<void>): void;
}

/** esbuild. */
export function esbuild(options: Options = {}) {
    return {
        name: NAME,
        setup(build: EsbuildBuild) {
            build.onEnd(async (result) => {
                const { outdir, outfile, absWorkingDir } = build.initialOptions;
                const root = absWorkingDir ?? process.cwd();
                const dir = outdir ?? (outfile ? path.dirname(outfile) : undefined);

                if (result.errors.length === 0 && dir) {
                    await run(options, path.resolve(root, dir), root, !development());
                }
            });
        }
    };
}
