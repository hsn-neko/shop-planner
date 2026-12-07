// Export and import of layout files (website only: the claude.ai artifact can't download or open files).
// Files are checked by validateImport and nothing is saved until the person confirms.
import { buildExport, MAX_FILE_BYTES, planImport, validateImport, type ImportPlan } from "../data/importFile";
import { SHOP_TYPES, typeOf } from "../data/shopTypes";
import { $, $$, $in, esc } from "../dom";
import { app, countsLabel, save, withIds } from "../state";
import { flashHint } from "./hint";
import { renderCatalog } from "./inventory";
import { loadSlot, renderSlots } from "./layouts";

let plan: ImportPlan | null = null;
let opener: HTMLElement | null = null;

function open(mode: "export" | "import"): void {
  opener = document.activeElement as HTMLElement | null;
  $("#xferTitle").textContent = mode === "export" ? "Export layouts" : "Import layouts";
  $("#xExport").hidden = mode !== "export";
  $("#xImport").hidden = mode !== "import";
  $("#xfer").hidden = $("#xferScrim").hidden = false;
  if (mode === "export") renderList();
  else resetImport();
  $("#xferClose").focus();
}
function close(): void {
  $("#xfer").hidden = $("#xferScrim").hidden = true;
  plan = null;
  opener?.focus();
}

/* ---------- Export ---------- */
function renderList(): void {
  const s = app.store;
  $("#xList").innerHTML = s.order.map((k) => {
    const L = s.slots[k]!, nv = (s.versions[k] ?? []).length;
    return `<label><input type="checkbox" data-xk="${esc(k)}"${k === s.active ? " checked" : ""}><span>${esc(L.label || "Untitled")}<small>${esc(SHOP_TYPES[typeOf(L)].name)} · ${L.items.length} pieces · ${esc(countsLabel(L))}${nv ? ` · ${nv} version${nv > 1 ? "s" : ""}` : ""}</small></span></label>`;
  }).join("");
  $("#xSaveNote").textContent = "";
}
function exportFile(): void {
  const keys = $$<HTMLInputElement>("[data-xk]").filter((c) => c.checked).map((c) => c.dataset.xk!).filter((k) => Object.prototype.hasOwnProperty.call(app.store.slots, k));
  if (!keys.length) {
    $("#xSaveNote").textContent = "Tick at least one layout.";
    return;
  }
  const s = app.store;
  const file = buildExport(keys.map((k) => ({ layout: s.slots[k]!, versions: s.versions[k] ?? [] })), s.custom, s.settings.roomNames);
  const blob = new Blob([JSON.stringify(file, null, 1)], { type: "application/json" });
  const day = new Date().toISOString().slice(0, 10);
  const one = keys.length === 1 ? s.slots[keys[0]!]!.label ?? "" : "";
  const slug = one.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `shop-planner-${slug || `${keys.length}-layouts`}-${day}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  $("#xSaveNote").textContent = `Saved ${keys.length} layout${keys.length > 1 ? "s" : ""} to ${a.download}. Open Import on the other device and choose this file.`;
}

/* ---------- Import ---------- */
function resetImport(): void {
  plan = null;
  $in("#xFile").value = "";
  $("#xCheck").innerHTML = "";
  $("#xGoRow").hidden = true;
}
function showError(msg: string): void {
  plan = null;
  $("#xGoRow").hidden = true;
  $("#xCheck").innerHTML = `<div class="xres bad">${esc(msg)}</div>`;
}
async function checkFile(f: File): Promise<void> {
  if (f.size > MAX_FILE_BYTES) return showError("The file is too big to be a Shop Planner layout file (over 5 MB).");
  let text: string;
  try {
    text = await f.text();
  } catch {
    return showError("The file couldn't be read.");
  }
  const r = validateImport(text);
  if (!r.ok) return showError(r.error);
  const s = app.store;
  const p = planImport(r.file, { labels: s.order.map((k) => s.slots[k]?.label ?? ""), custom: s.custom, roomNames: s.settings.roomNames, layoutCount: s.order.length });
  if ("error" in p) return showError(p.error);
  plan = p;
  const n = p.layouts.length;
  $("#xCheck").innerHTML = `<div class="xres"><b>${n} layout${n > 1 ? "s" : ""} to add</b><ul>${p.layouts.map((f) => `<li>${esc(f.layout.label ?? "")} <small>· ${f.layout.items.length} pieces${f.versions.length ? ` · ${f.versions.length} version${f.versions.length > 1 ? "s" : ""}` : ""}</small></li>`).join("")}</ul>` +
    (p.custom.length ? `<div class="warn">Also adds ${p.custom.length} studio item${p.custom.length > 1 ? "s" : ""}.</div>` : "") +
    (p.roomNames.length ? `<div class="warn">Also adds back-room name${p.roomNames.length > 1 ? "s" : ""}: ${p.roomNames.map(esc).join(", ")}.</div>` : "") +
    r.notes.map((t) => `<div class="warn">${esc(t)}</div>`).join("") + "</div>";
  $("#xGoRow").hidden = false;
  $("#xGo").textContent = `Import ${n} layout${n > 1 ? "s" : ""}`;
  $("#xGo").focus();
}
function applyImport(): void {
  if (!plan) return;
  const s = app.store;
  s.custom.push(...plan.custom);
  s.settings.roomNames.push(...plan.roomNames);
  let first = "";
  plan.layouts.forEach((f, n) => {
    const id = "L" + Date.now().toString(36) + n.toString(36) + Math.random().toString(36).slice(2, 5);
    s.slots[id] = withIds(f.layout);
    s.order.push(id);
    if (f.versions.length) s.versions[id] = f.versions;
    first ||= id;
  });
  const n = plan.layouts.length;
  plan = null;
  renderCatalog();
  renderSlots();
  loadSlot(first);
  save();
  close();
  flashHint(`Imported ${n} layout${n > 1 ? "s" : ""}. The first one is open.`);
}

export function initTransfer(): void {
  // the claude.ai artifact can't download or open files, so it has no export/import
  if (import.meta.env.MODE === "artifact") return;
  $("#xferRow").hidden = false;
  $("#bExport").onclick = () => open("export");
  $("#bImport").onclick = () => open("import");
  $("#xferClose").onclick = close;
  $("#xferScrim").onclick = close;
  $("#xCancel").onclick = resetImport;
  $("#xAll").onclick = () => {
    for (const c of $$<HTMLInputElement>("[data-xk]")) c.checked = true;
  };
  $("#xSave").onclick = exportFile;
  $in("#xFile").addEventListener("change", () => {
    const f = $in("#xFile").files?.[0];
    if (f) void checkFile(f);
  });
  $("#xGo").onclick = applyImport;
  addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !$("#xfer").hidden) {
      e.stopImmediatePropagation();
      close();
    }
  }, true);
}
