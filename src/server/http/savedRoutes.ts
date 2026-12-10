// An addon's saved variables beyond reading and resetting (routes.ts): edited in the page, kept as snapshots to go
// back to, and taken from the game's own WTF folder (an older version's settings, a character's). Every change
// replaces saved/<Addon>.lua and restarts the game without saving first, as the client reads saved variables only as
// it loads: the running addon would write its own over them as it closed.
//
//   saved/.snapshots/<Addon>/<id>.lua   a snapshot's text (the values in the game when it was taken)
//   saved/.snapshots/<Addon>/<id>.json  { label, at, bytes }
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import type { App } from "../app.ts";
import { SAVED_DIR } from "../config.ts";
import { json, readBody } from "./respond.ts";
import type { RouteTable } from "./routes.ts";

const SNAPSHOTS_DIR = join(SAVED_DIR, ".snapshots");

export type SavedSnapshot = { id: string; label: string; at: string; bytes: number };
export type SavedSource = { path: string; label: string; bytes: number; modified: string };

/** An addon's saved variables file (saved/<Addon>.lua), its name kept to a plain file name */
export const getSavedFile = (addon: unknown): { name: string; path: string } => {
  const name = basename(String(addon ?? ""));
  return { name, path: join(SAVED_DIR, `${name}.lua`) };
};

const isFolder = (path: string): boolean => statSync(path, { throwIfNoEntry: false })?.isDirectory() === true;
const listFolders = (path: string): string[] => {
  try {
    return readdirSync(path, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
  } catch {
    return [];
  }
};

const getSnapshotFolder = (name: string): string => join(SNAPSHOTS_DIR, name);

const listSnapshots = (name: string): SavedSnapshot[] => {
  const folder = getSnapshotFolder(name);
  if (!isFolder(folder)) return [];
  return readdirSync(folder)
    .filter((file) => file.endsWith(".json"))
    .flatMap((file) => {
      try {
        const meta = JSON.parse(readFileSync(join(folder, file), "utf8")) as Omit<SavedSnapshot, "id">;
        return [{ ...meta, id: file.replace(/\.json$/, "") }];
      } catch {
        return [];
      }
    })
    .sort((first, second) => second.at.localeCompare(first.at));
};

/** The game's AddOns folders among the settings' folders (…/Interface/AddOns): their WTF beside, two up */
const findWtfAccounts = (folders: readonly string[]): string[] => {
  const accounts = new Set<string>();
  for (const folder of folders) {
    if (!/[\\/]interface[\\/]addons[\\/]?$/i.test(folder)) continue;
    const accountRoot = resolve(folder, "..", "..", "WTF", "Account");
    for (const account of listFolders(accountRoot)) accounts.add(join(accountRoot, account));
  }
  return [...accounts];
};

/** An addon's saved variables files in the game's WTF folder: each account's, and each character's */
const listGameFiles = (folders: readonly string[], name: string): SavedSource[] => {
  const sources: SavedSource[] = [];
  const add = (path: string, label: string): void => {
    const stat = statSync(path, { throwIfNoEntry: false });
    if (stat?.isFile()) sources.push({ path, label, bytes: stat.size, modified: stat.mtime.toISOString() });
  };
  for (const accountDir of findWtfAccounts(folders)) {
    const account = basename(accountDir);
    add(join(accountDir, "SavedVariables", `${name}.lua`), `${account} (the account's)`);
    for (const realm of listFolders(accountDir)) {
      if (realm === "SavedVariables") continue;
      for (const character of listFolders(join(accountDir, realm))) {
        add(join(accountDir, realm, character, "SavedVariables", `${name}.lua`), `${character} (${realm})`);
      }
    }
  }
  return sources;
};

export const createSavedRoutes = (app: App): RouteTable => {
  const { host, config } = app;

  /** The values in the game now, as text; else the file's; null when there are none */
  const readLiveText = async (name: string, path: string): Promise<string | null> => {
    if (host.isRunning) {
      const answer = (await host.request({ op: "savedText", addon: name })) as { text?: string | null };
      if (typeof answer.text === "string") return answer.text;
    }
    return existsSync(path) ? readFileSync(path, "utf8") : null;
  };

  /** saved/<Addon>.lua replaced (Lua that loads only), the game started again without saving over it */
  const replaceSaved = async (path: string, text: string): Promise<Response> => {
    const check = (await host.request({ op: "checkLua", text })) as { ok?: boolean; problem?: string };
    if (check.ok !== true) return json({ problem: check.problem ?? "the text is not Lua that loads" }, 400);
    await host.stop(false);
    mkdirSync(SAVED_DIR, { recursive: true });
    writeFileSync(path, text);
    return json({ boot: await host.start() });
  };

  const getFolders = (): string[] => [config.addonsRoot, ...(config.addonFolders ?? [])].filter(Boolean);

  return {
    "/api/savedWrite": {
      POST: async (request) => {
        const body = await readBody(request);
        const { name, path } = getSavedFile(body.addon);
        if (!name || typeof body.text !== "string") return json({ problem: "an addon and its text are needed" }, 400);
        return replaceSaved(path, body.text);
      },
    },
    "/api/savedSnapshots": {
      POST: async (request) => {
        const { name } = getSavedFile((await readBody(request)).addon);
        return json({ snapshots: name ? listSnapshots(name) : [] });
      },
    },
    "/api/savedSnapshot": {
      // The values in the game now kept under a label (the file is written only at a reload)
      POST: async (request) => {
        const body = await readBody(request);
        const { name, path } = getSavedFile(body.addon);
        const text = name ? await readLiveText(name, path) : null;
        if (!text) return json({ problem: "nothing saved yet to keep" }, 400);
        const folder = getSnapshotFolder(name);
        mkdirSync(folder, { recursive: true });
        const id = String(Date.now());
        const label = String(body.label ?? "").trim() || new Date().toLocaleString();
        writeFileSync(join(folder, `${id}.lua`), text);
        const meta = { label, at: new Date().toISOString(), bytes: Buffer.byteLength(text) };
        writeFileSync(join(folder, `${id}.json`), JSON.stringify(meta));
        return json({ snapshot: { id, ...meta }, snapshots: listSnapshots(name) });
      },
    },
    "/api/savedRestore": {
      POST: async (request) => {
        const body = await readBody(request);
        const { name, path } = getSavedFile(body.addon);
        const id = String(body.id ?? "");
        const file = join(getSnapshotFolder(name), `${id}.lua`);
        if (!name || !/^\d+$/.test(id) || !existsSync(file)) return json({ problem: "no such snapshot" }, 404);
        return replaceSaved(path, readFileSync(file, "utf8"));
      },
    },
    "/api/savedSnapshotDelete": {
      POST: async (request) => {
        const body = await readBody(request);
        const { name } = getSavedFile(body.addon);
        const id = String(body.id ?? "");
        if (!name || !/^\d+$/.test(id)) return json({ problem: "no such snapshot" }, 404);
        for (const extension of [".lua", ".json"])
          rmSync(join(getSnapshotFolder(name), id + extension), { force: true });
        return json({ snapshots: listSnapshots(name) });
      },
    },
    "/api/savedSources": {
      POST: async (request) => {
        const { name } = getSavedFile((await readBody(request)).addon);
        return json({ sources: name ? listGameFiles(getFolders(), name) : [] });
      },
    },
    "/api/savedImport": {
      // A file of the game's WTF folder taken in: its variables over the ones in the game now (the text of both, the
      // game's after: a variable set twice keeps the last), the rest kept
      POST: async (request) => {
        const body = await readBody(request);
        const { name, path } = getSavedFile(body.addon);
        const source = listGameFiles(getFolders(), name).find((entry) => entry.path === body.path);
        if (!name || !source) return json({ problem: "not one of the game's files for this addon" }, 404);
        const current = (await readLiveText(name, path)) ?? "";
        const imported = readFileSync(source.path, "utf8");
        return replaceSaved(path, `${current}\n-- From ${source.label} (${source.path})\n${imported}`);
      },
    },
  };
};
