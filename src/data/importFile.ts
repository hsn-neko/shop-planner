// Layout files for export and import. A file is untrusted: it may come from another device, another person,
// or be hand-edited. Everything in it is rebuilt through the same allow-list as saved data (sanitize.ts),
// and the result says what was dropped, so the import screen can tell the person before anything is saved.
// Pure functions, no DOM, so they can be unit-tested.
import { BY } from "./catalog";
import { LIMITS, sanitizeCustom, sanitizeLayout, sanitizeVersion, text } from "./sanitize";
import type { ItemDef, Layout, Version } from "../types";

/** What identifies our files, and the newest file format this version understands. */
export const FILE_APP = "shop-planner";
export const FILE_FORMAT = 1;
/** Bigger than any real export (the 8 presets are ~40 KB), small enough that parsing can't hang the tab. */
export const MAX_FILE_BYTES = 5_000_000;
/** Arrays nested deeper than this are not a layout file, and very deep nesting can crash JSON.parse. */
const MAX_DEPTH = 12;

export interface FileLayout {
  layout: Layout;
  versions: Version[];
}
export interface LayoutFile {
  app: typeof FILE_APP;
  format: number;
  exported: string;
  layouts: FileLayout[];
  /** studio items the layouts use */
  custom: ItemDef[];
  /** back-room names added in Settings */
  roomNames: string[];
}
export type ImportResult =
  | { ok: true; file: LayoutFile; notes: string[] }
  | { ok: false; error: string };

/** Build an export file. Item ids are left out: they are given out again on import. */
export function buildExport(layouts: FileLayout[], custom: ItemDef[], roomNames: string[], now = new Date()): LayoutFile {
  const used = new Set(layouts.flatMap((f) => f.layout.items.map((i) => i.type)));
  return {
    app: FILE_APP,
    format: FILE_FORMAT,
    exported: now.toISOString(),
    layouts: layouts.map((f) => ({
      layout: { ...f.layout, items: f.layout.items.map(({ id: _id, ...rest }) => ({ ...rest }) as Layout["items"][number]) },
      versions: f.versions,
    })),
    custom: custom.filter((c) => used.has(c.type)),
    roomNames,
  };
}

/** How deep arrays and objects nest, without recursion; stops counting past the limit. */
function tooDeep(text: string, limit: number): boolean {
  let depth = 0, inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      if (ch === "\\") i++;
      else if (ch === '"') inStr = false;
    } else if (ch === '"') inStr = true;
    else if (ch === "{" || ch === "[") {
      if (++depth > limit) return true;
    } else if (ch === "}" || ch === "]") depth--;
  }
  return false;
}

const plural = (n: number, one: string, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Check an import file. Fails with a plain reason when it isn't one of our files; otherwise returns a clean copy
 * and notes about anything that was dropped or changed.
 */
export function validateImport(raw: string): ImportResult {
  if (typeof raw !== "string" || !raw.trim()) return { ok: false, error: "The file is empty." };
  if (raw.length > MAX_FILE_BYTES) return { ok: false, error: "The file is too big to be a Shop Planner layout file (over 5 MB)." };
  if (tooDeep(raw, MAX_DEPTH)) return { ok: false, error: "This isn't a Shop Planner layout file." };
  let v: unknown;
  try {
    v = JSON.parse(raw);
  } catch {
    return { ok: false, error: "This isn't a Shop Planner layout file (it can't be read as one)." };
  }
  if (!isObj(v) || v.app !== FILE_APP) return { ok: false, error: "This isn't a Shop Planner layout file." };
  if (typeof v.format !== "number" || !Number.isInteger(v.format) || v.format < 1) return { ok: false, error: "This layout file is damaged: its format is missing." };
  if (v.format > FILE_FORMAT) return { ok: false, error: "This file was made by a newer Shop Planner. Update the page and try again." };

  const notes: string[] = [];
  const rawLayouts = Array.isArray(v.layouts) ? v.layouts : [];
  if (rawLayouts.length > LIMITS.layouts) notes.push(`Only the first ${LIMITS.layouts} layouts were kept.`);

  // studio items first: a layout may use them
  const custom: ItemDef[] = [];
  const customTypes = new Set<string>();
  let badCustom = 0;
  for (const c of (Array.isArray(v.custom) ? v.custom : []).slice(0, LIMITS.custom)) {
    const ok = sanitizeCustom(c);
    if (ok && !customTypes.has(ok.type)) {
      customTypes.add(ok.type);
      custom.push(ok);
    } else badCustom++;
  }
  if (badCustom) notes.push(`${plural(badCustom, "studio item")} couldn't be read and ${badCustom === 1 ? "was" : "were"} left out.`);

  const layouts: FileLayout[] = [];
  let badLayouts = 0;
  for (const [n, entry] of rawLayouts.slice(0, LIMITS.layouts).entries()) {
    const L = isObj(entry) ? sanitizeLayout(entry.layout) : null;
    if (!L) {
      badLayouts++;
      continue;
    }
    const name = L.label?.trim() || `Layout ${n + 1}`;
    const src = (entry as { layout: Record<string, unknown> }).layout;
    // count what the clean-up dropped, so the person knows before saving
    const lost: string[] = [];
    const before = (k: string) => (Array.isArray(src[k]) ? Math.min((src[k] as unknown[]).length, 1e9) : 0);
    const known = L.items.filter((i) => Object.prototype.hasOwnProperty.call(BY, i.type) || customTypes.has(i.type));
    const droppedItems = before("items") - known.length;
    L.items = known;
    if (droppedItems > 0) lost.push(plural(droppedItems, "piece"));
    const droppedWin = before("windows") - (L.windows?.length ?? 0);
    if (droppedWin > 0) lost.push(plural(droppedWin, "window"));
    const droppedAreas = before("areas") - (L.areas?.length ?? 0);
    if (droppedAreas > 0) lost.push(plural(droppedAreas, "floor area"));
    const rawVersions = isObj(entry) && Array.isArray(entry.versions) ? entry.versions : [];
    const versions = rawVersions.slice(0, LIMITS.versions).map(sanitizeVersion).filter((x): x is Version => x !== null);
    const droppedVersions = rawVersions.length - versions.length;
    if (droppedVersions > 0) lost.push(plural(droppedVersions, "saved version"));
    if (lost.length) notes.push(`“${text(name, 40)}”: ${lost.join(", ")} couldn't be read and ${lost.length === 1 && lost[0]!.startsWith("1 ") ? "was" : "were"} left out.`);
    layouts.push({ layout: L, versions });
  }
  if (badLayouts) notes.push(`${plural(badLayouts, "entry", "entries")} in the file ${badLayouts === 1 ? "isn't a layout and was" : "aren't layouts and were"} left out.`);
  if (!layouts.length) return { ok: false, error: "This file has no layouts that can be opened." };

  const roomNames = [...new Set((Array.isArray(v.roomNames) ? v.roomNames : []).slice(0, LIMITS.roomNames).map((s) => text(s, 40).trim()).filter(Boolean))];
  // keep only the studio items some layout uses
  const used = new Set(layouts.flatMap((f) => f.layout.items.map((i) => i.type)));
  return {
    ok: true,
    file: { app: FILE_APP, format: FILE_FORMAT, exported: typeof v.exported === "string" ? text(v.exported, 40) : "", layouts, custom: custom.filter((c) => used.has(c.type)), roomNames },
    notes,
  };
}
