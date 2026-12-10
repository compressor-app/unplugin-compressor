import path from "node:path";
import { compressDirectory, type Options } from "./core";

export type { Options } from "./core";

interface AfterCompile {
    distDir: string;
    projectDir: string;
}

interface NextConfig {
    compiler?: {
        runAfterProductionCompile?: (context: AfterCompile) => void | Promise<void>;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

/**
 * Compresses the images Next.js writes for your imports (`import hero from
 * "./hero.png"`), after a production build, with webpack and with Turbopack:
 *
 *     export default withCompressor(nextConfig);
 *
 * Needs Next.js 15.4 or newer. Files in public/ are served from your source
 * folder and are not touched; compress those once with the cmpsr command line.
 */
export function withCompressor<T extends NextConfig>(nextConfig: T = {} as T, options: Options = {}): T {
    const previous = nextConfig.compiler?.runAfterProductionCompile;

    return {
        ...nextConfig,
        compiler: {
            ...nextConfig.compiler,
            async runAfterProductionCompile(context: AfterCompile) {
                await previous?.(context);

                if (options.enabled ?? true) {
                    await compressDirectory(path.join(context.distDir, "static", "media"), options, context.projectDir);
                }
            }
        }
    };
}

export default withCompressor;
