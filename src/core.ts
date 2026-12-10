import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { Compressor } from "@compressor-app/sdk";

export interface Options {
    /** Your API key. Default: the environment variable COMPRESSOR_API_KEY. */
    apiKey?: string;
    /** File extensions to compress. Default: jpg, jpeg, png, webp, avif, gif, svg. */
    include?: string[];
    /** Files to leave alone: a part of the path, or a regular expression, matched against the path inside the output folder. */
    exclude?: (string | RegExp)[];
    /** How hard to compress. Default: the one of the API (high). */
    level?: "medium" | "high" | "ultra";
    /** Keep a result only when it is at least this many percent smaller. Default: 1. */
    minSavings?: number;
    /** How many files are sent at a time. Default: 4. */
    concurrency?: number;
    /**
     * Results are kept on disk, so a file that did not change is not sent again.
     * A path sets the folder; false turns it off. Default: node_modules/.cache/unplugin-compressor.
     */
    cache?: boolean | string;
    /** Run or not. Default: production builds only, never in watch mode or a dev server. */
    enabled?: boolean;
    /** Fail the build when a file cannot be compressed. Default: false, the original is kept and a warning printed. */
    failOnError?: boolean;
    /** Print nothing but warnings. */
    silent?: boolean;
    /** Another API address, for testing. */
    baseUrl?: string;
    /** @internal Replaces the call to the API in tests. */
    compress?: (name: string, data: Buffer) => Promise<Buffer>;
}

export interface Summary {
    /** Files that matched. */
    files: number;
    /** Files made smaller, by the API or from the cache. */
    compressed: number;
    /** Of the matching files, how many were answered from the cache. */
    cached: number;
    /** Files that could not be processed. */
    failed: number;
    /** Bytes of the files made smaller, before and after. */
    before: number;
    after: number;
}

const DEFAULT_INCLUDE = ["jpg", "jpeg", "png", "webp", "avif", "gif", "svg"];
const NAME = "[compressor]";

function size(bytes: number): string {
    return bytes < 1000 ? `${bytes} B` : bytes < 1_000_000 ? `${(bytes / 1000).toFixed(1)} kB` : `${(bytes / 1_000_000).toFixed(2)} MB`;
}

async function walk(dir: string): Promise<string[]> {
    let entries;

    try {
        entries = await fs.readdir(dir, { withFileTypes: true, recursive: true });
    } catch {
        return [];
    }

    return entries.filter((entry) => entry.isFile()).map((entry) => path.join(entry.parentPath, entry.name)).sort();
}

function matcher(options: Options): (relative: string) => boolean {
    const extensions = new Set((options.include ?? DEFAULT_INCLUDE).map((ext) => ext.toLowerCase().replace(/^\./, "")));
    const exclude = options.exclude ?? [];

    return (relative) => {
        const posix = relative.split(path.sep).join("/");

        if (!extensions.has(path.extname(posix).slice(1).toLowerCase())) {
            return false;
        }

        return !exclude.some((rule) => (typeof rule === "string" ? posix.includes(rule) : rule.test(posix)));
    };
}

const sha = (data: Buffer | string) => createHash("sha256").update(data).digest("hex");

/** Results by the hash of the source. An empty entry means: leave that file as it is. */
class Cache {
    readonly #dir: string | null;
    readonly #salt: string;

    constructor(options: Options, root: string) {
        this.#dir = options.cache === false ? null : path.resolve(root, typeof options.cache === "string" ? options.cache : "node_modules/.cache/unplugin-compressor");
        this.#salt = `${options.level ?? ""}|${options.minSavings ?? 1}`;
    }

    #file(data: Buffer): string {
        return path.join(this.#dir!, sha(`${this.#salt}|${sha(data)}`));
    }

    async get(data: Buffer): Promise<Buffer | null> {
        if (!this.#dir) {
            return null;
        }

        try {
            return await fs.readFile(this.#file(data));
        } catch {
            return null;
        }
    }

    async set(data: Buffer, result: Buffer | null): Promise<void> {
        if (!this.#dir) {
            return;
        }

        try {
            await fs.mkdir(this.#dir, { recursive: true });
            await fs.writeFile(this.#file(data), result ?? Buffer.alloc(0));

            // The result itself is done too: a second run over the same folder sends nothing.
            if (result) {
                await fs.writeFile(this.#file(result), Buffer.alloc(0));
            }
        } catch {
            // A cache that cannot be written only costs time.
        }
    }
}

/**
 * Compresses the images of a folder in place and says what it did.
 * `root` is the project folder, where the cache lives.
 */
export async function compressDirectory(dir: string, options: Options = {}, root: string = process.cwd()): Promise<Summary> {
    const summary: Summary = { files: 0, compressed: 0, cached: 0, failed: 0, before: 0, after: 0 };
    const matches = matcher(options);
    const files = (await walk(dir)).filter((file) => matches(path.relative(dir, file)));

    summary.files = files.length;

    if (files.length === 0) {
        return summary;
    }

    const apiKey = options.apiKey ?? process.env.COMPRESSOR_API_KEY;
    const cache = new Cache(options, root);
    const minSavings = options.minSavings ?? 1;
    let compress = options.compress;
    let missingKey = false;

    if (!compress && apiKey) {
        const client = new Compressor({ apiKey, ...(options.baseUrl ? { baseUrl: options.baseUrl } : {}) });

        compress = async (name, data) => {
            const job = await client.upload(data, options.level ? { image: { compression: options.level } } : {}, { filename: name });

            return job.toBuffer();
        };
    }

    const one = async (file: string) => {
        const relative = path.relative(dir, file).split(path.sep).join("/");
        const source = await fs.readFile(file);
        const known = await cache.get(source);

        if (known) {
            summary.cached++;

            if (known.length > 0) {
                await fs.writeFile(file, known);
                summary.compressed++;
                summary.before += source.length;
                summary.after += known.length;
            }

            return;
        }

        if (!compress) {
            missingKey = true;

            return;
        }

        try {
            const result = await compress(path.basename(file), source);
            const worth = result.length > 0 && result.length <= source.length * (1 - minSavings / 100);

            await cache.set(source, worth ? result : null);

            if (worth) {
                await fs.writeFile(file, result);
                summary.compressed++;
                summary.before += source.length;
                summary.after += result.length;
            }
        } catch (err) {
            summary.failed++;

            const message = `${NAME} ${relative} was not compressed: ${err instanceof Error ? err.message : String(err)}`;

            if (options.failOnError) {
                throw new Error(message, { cause: err });
            }

            console.warn(message);
        }
    };

    // A small pool: the files are independent, and the API takes several at once.
    const queue = [...files];
    const workers = Array.from({ length: Math.max(1, Math.min(options.concurrency ?? 4, queue.length)) }, async () => {
        for (let file = queue.shift(); file; file = queue.shift()) {
            await one(file);
        }
    });

    await Promise.all(workers);

    if (missingKey) {
        console.warn(`${NAME} No API key: set COMPRESSOR_API_KEY or pass apiKey. The images were left as they are. Keys: https://app.compressor.app/api-keys`);
    }

    if (!options.silent && summary.compressed > 0) {
        const percent = ((1 - summary.after / summary.before) * 100).toFixed(1);
        const fromCache = summary.cached > 0 ? `, ${summary.cached} from the cache` : "";

        console.log(`${NAME} ${summary.compressed} of ${summary.files} images compressed: ${size(summary.before)} → ${size(summary.after)} (-${percent}%)${fromCache}`);
    }

    return summary;
}
