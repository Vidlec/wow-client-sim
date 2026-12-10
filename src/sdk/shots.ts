// Pictures of a scene: the page's own renderer (src/ui/engine/picture.ts, the ?shot= page shots.ts uses too) drawing
// it in headless Chrome or Edge (chrome.ts), which saves a PNG. The page is served here, in this process, with the game's art,
// fonts and atlases (from the cache) and the scene to draw; so a picture needs no server of the page's running.
// What it costs: Chrome's start and the page's first draw, about a second (Chrome kept running would save half of
// it; not worth its upkeep for pictures an agent takes now and then).
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, extname, isAbsolute, join, resolve } from "node:path";
import type { Project } from "../project/config.ts";
import { listAddonSourcesCached } from "../server/addonSources.ts";
import { Assets } from "../server/assets/index.ts";
import { CACHE_DIR, type Config } from "../server/config.ts";
import { findFlavour } from "../server/flavours/index.ts";
import { loadSettings } from "../server/settings.ts";
import { findChrome, type PictureOutcome, takePicture } from "./chrome.ts";
import page from "./shotPage/index.html";
import type { Scene, ShotOptions, ShotResult } from "./types.ts";

const CHROME_TIMEOUT_MS = 60_000;
// WebP's quality, 0 to 1: the game's text stays crisp and its art clean at a tenth of a PNG's bytes
const DEFAULT_WEBP_QUALITY = 0.9;

const notFound = (): Response => new Response("not found", { status: 404 });
/** A box (x, y, width, height) grown out to whole pixels */
const wholePixels = ([x, y, width, height]: readonly number[]): [number, number, number, number] => {
  const left = Math.floor(x ?? 0);
  const top = Math.floor(y ?? 0);
  return [left, top, Math.ceil((x ?? 0) + (width ?? 0)) - left, Math.ceil((y ?? 0) + (height ?? 0)) - top];
};
/** Bytes as a body (never in a SharedArrayBuffer here: the body types want a plain ArrayBuffer behind them) */
const bytes = (data: Uint8Array, contentType: string): Response =>
  new Response(data as Uint8Array<ArrayBuffer>, { headers: { "Content-Type": contentType } });

export class Shooter {
  readonly #art: Assets;
  readonly #scenes = new Map<string, Scene>();
  #server: ReturnType<typeof Bun.serve> | null = null;
  #nextId = 0;
  #atlasesLoaded: Promise<unknown> | null = null;

  constructor(
    readonly project: Project,
    readonly config: Config,
  ) {
    // (the game's files from Blizzard's CDN, for the settings' flavour)
    this.#art = new Assets(CACHE_DIR, {
      build: config.build,
      locale: config.locale ?? "enUS",
      product: findFlavour(loadSettings().flavour).product,
    });
  }

  /** The folder an addon's files are read from for /media: wherever the addon is (addonSources.ts) */
  #mediaRoot(path: string): string {
    const name = /^interface[/\\]addons[/\\]([^/\\]+)/i.exec(path)?.[1]?.toLowerCase();
    const source = listAddonSourcesCached(this.config, this.project.addons).get(name ?? "");
    return source ? dirname(source.dir) : this.config.addonsRoot;
  }

  #serve(): ReturnType<typeof Bun.serve> {
    if (this.#server) return this.#server;
    const art = this.#art;
    this.#atlasesLoaded ??= art.loadAtlases();
    this.#server = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      development: false,
      routes: {
        "/": page,
        "/art": async (request) => {
          const target = new URL(request.url).searchParams.get("p") ?? "";
          const image = await art.image(/^\d+$/.test(target) ? Number(target) : target);
          return image ? bytes(image.data, image.contentType) : Response.json({ error: "unknown" }, { status: 404 });
        },
        // By the element's name, as the client looks it up (as the server's /atlas)
        "/atlas": async (request) => {
          await this.#atlasesLoaded;
          return Response.json(art.atlas(new URL(request.url).searchParams.get("n") ?? "") ?? {});
        },
        "/font": async (request) => {
          const font = await art.font(new URL(request.url).searchParams.get("p") ?? "");
          return font ? bytes(font, "font/ttf") : notFound();
        },
        "/media": async (request) => {
          const path = new URL(request.url).searchParams.get("p") ?? "";
          const media = await art.media(this.#mediaRoot(path), path);
          return media ? bytes(media.data, media.contentType) : notFound();
        },
        "/api/metrics": () => Response.json({ ok: true }),
        "/snapshots/*": (request) => {
          const name = decodeURIComponent(new URL(request.url).pathname.slice("/snapshots/".length));
          const scene = this.#scenes.get(name.replace(/\.scene\.json$/, ""));
          return scene ? Response.json(scene) : notFound();
        },
      },
      fetch: () => notFound(),
    });
    return this.#server;
  }

  /** A scene a scenario saved: a .scene.json file, or "<scenario>/<name>" of its last run (or a snapshot's) */
  readScene(name: string): Scene {
    const candidates = [
      resolve(name),
      resolve(this.project.root, name),
      join(this.project.scenariosDir, ".last-run", `${name}.scene.json`),
      join(this.project.scenariosDir, `${name}.scene.json`),
      join(this.project.scenariosDir, "golden", `${name}.scene.json`),
    ];
    const path = candidates.find((candidate) => candidate.endsWith(".json") && existsSync(candidate));
    if (!path) throw new Error(`no saved scene ${name} (scenarios save them with saveScene("name"))`);
    return JSON.parse(readFileSync(path, "utf8")) as Scene;
  }

  /**
   * The scene drawn into a picture (a PNG or WebP: options.format, else out's extension): the part crop says (x, y, width,
   * height from the top left), else the part the scene was saved with (saveScene's only, on a clear ground), else the
   * whole screen
   */
  async draw(
    scene: Scene,
    options: ShotOptions & { crop?: [number, number, number, number] | null },
  ): Promise<ShotResult> {
    const chrome = findChrome();
    if (!chrome) throw new Error("no Chrome or Edge found to draw the picture with (ADDONSIM_CHROME names one)");
    const started = performance.now();
    const server = this.#serve();
    this.#nextId += 1;
    const id = `sdk/${this.#nextId}`;
    this.#scenes.set(id, scene);
    // (a saved box widened to whole pixels, so its edges' half pixels are in the picture)
    const saved = scene.crop && wholePixels(scene.crop);
    const [x, y, width, height] = options.crop ?? saved ?? [0, 0, scene.width, scene.height];
    const query = new URLSearchParams({ shot: id, crop: `${x},${y},${width},${height}` });
    if (options.backdrop) query.set("backdrop", options.backdrop);
    // (a backdrop asked for wins over a scene's clear ground)
    const isClear = options.transparent === true || (scene.isClear === true && !options.backdrop);
    if (isClear) query.set("transparent", "1");
    const scale = options.scale ?? 1;
    const out = options.out ? (isAbsolute(options.out) ? options.out : resolve(options.out)) : null;
    const format = options.format ?? (out && extname(out).toLowerCase() === ".webp" ? "webp" : "png");
    // (named apart from every other process's: two shooters, each counting from 1, met on one name in one millisecond,
    // and the second cleared the first's picture before drawing its own)
    const target =
      out ??
      join(
        tmpdir(),
        "addonsim-shots",
        `shot-${Date.now()}-${process.pid}-${this.#nextId}-${crypto.randomUUID().slice(0, 8)}.${format}`,
      );
    mkdirSync(dirname(target), { recursive: true });
    rmSync(target, { force: true });
    let outcome: PictureOutcome;
    try {
      outcome = await takePicture({
        chrome,
        url: `${server.url.href}?${query.toString()}`,
        width,
        height,
        scale,
        target,
        format,
        quality: options.quality ?? DEFAULT_WEBP_QUALITY,
        isClear,
        timeoutMs: CHROME_TIMEOUT_MS,
      });
    } finally {
      this.#scenes.delete(id);
    }
    if (!outcome.isSaved) throw new Error(`Chrome drew no picture (${basename(chrome)}: ${outcome.title})`);
    return {
      path: target,
      width: Math.round(width * scale),
      height: Math.round(height * scale),
      seconds: (performance.now() - started) / 1000,
    };
  }

  async close(): Promise<void> {
    await this.#server?.stop(true);
    this.#server = null;
  }
}
