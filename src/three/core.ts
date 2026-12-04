// Three.js renderer, scene, lights and small mesh helpers.
import * as THREE from "three";
import type { Palette } from "../types";

export { THREE };

/** Set to false when the browser can't create a WebGL context. */
export const gl = { ok: true };

/**
 * Some browsers (WebGL turned off, old devices, machines without graphics) can't draw 3D.
 * A stand-in keeps the planner working in the 2D plan instead of stopping at startup.
 */
export function makeRenderer(): THREE.WebGLRenderer {
  try {
    return new THREE.WebGLRenderer({ antialias: true });
  } catch {
    gl.ok = false;
    const stub = { domElement: document.createElement("canvas"), shadowMap: {}, outputColorSpace: "", setPixelRatio() {}, setSize() {}, render() {} };
    return stub as unknown as THREE.WebGLRenderer;
  }
}
export function setupRenderer(r: THREE.WebGLRenderer): void {
  r.setPixelRatio(Math.min(devicePixelRatio, 2));
  r.shadowMap.enabled = true;
  r.shadowMap.type = THREE.PCFShadowMap;
  r.outputColorSpace = THREE.SRGBColorSpace;
}

/**
 * Keep the colour maths three.js r128 used, so every palette looks as it was designed:
 * hex colours go to the shader as they are, with no sRGB-to-linear conversion.
 */
THREE.ColorManagement.enabled = false;
/**
 * Since r155 lights use physical units. Light intensities are written in the old (legacy) units
 * and scaled by π here, which gives the same brightness as before.
 */
export const LIGHT = Math.PI;

export const renderer = makeRenderer();
setupRenderer(renderer);

export const scene = new THREE.Scene();
export const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 200);
camera.position.set(9, 11, 13);
export const hemi = new THREE.HemisphereLight(0xffffff, 0x8a7b70, 0.65 * LIGHT);
scene.add(hemi);
export const sun = new THREE.DirectionalLight(0xffffff, 0.75 * LIGHT);
sun.position.set(6, 12, 8);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -14 });
scene.add(sun);
scene.add(new THREE.AmbientLight(0xffffff, 0.2 * LIGHT));
export const roomG = new THREE.Group();
scene.add(roomG);
export const itemsG = new THREE.Group();
scene.add(itemsG);

type MatOpts = THREE.MeshStandardMaterialParameters;
/** A standard material with a sensible default roughness. */
export const M = (color: THREE.Color | string | number, o: MatOpts = {}): THREE.MeshStandardMaterial =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0, ...o });

/** A box standing on y (its bottom), centred on x/z. */
export function box(g: THREE.Object3D, w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}
/** A cylinder standing on y. */
export function cyl(g: THREE.Object3D, r1: number, r2: number, h: number, mat: THREE.Material, x: number, y: number, z: number, seg = 20): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, h, seg), mat);
  m.position.set(x, y + h / 2, z);
  m.castShadow = m.receiveShadow = true;
  g.add(m);
  return m;
}

function canvasTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
function canvas2d(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const x = c.getContext("2d");
  if (!x) throw new Error("2D canvas unavailable");
  return [c, x];
}

/** Shop-floor texture for a palette: terrazzo, checkerboard or wood boards. */
export function floorTexture(p: Palette): THREE.CanvasTexture {
  const [c, x] = canvas2d(512);
  x.fillStyle = p.f1;
  x.fillRect(0, 0, 512, 512);
  if (p.floor === "terrazzo") {
    let s = 7;
    const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const chips = p.chips ?? ["#999"];
    for (let i = 0; i < 900; i++) {
      x.fillStyle = chips[i % chips.length]!;
      x.beginPath();
      const r = 2 + rnd() * 7;
      x.ellipse(rnd() * 512, rnd() * 512, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7);
      x.fill();
    }
  } else if (p.floor === "checker") {
    const n = 6, t = 512 / n;
    x.fillStyle = p.f2 ?? "#ddd";
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) x.fillRect(i * t, j * t, t, t);
  } else {
    const rows = 8, h = 512 / rows;
    for (let r = 0; r < rows; r++) {
      x.fillStyle = r % 2 ? (p.f2 ?? p.f1) : p.f1;
      x.fillRect(0, r * h, 512, h);
      x.fillStyle = "rgba(0,0,0,.12)";
      x.fillRect(0, r * h, 512, 1.5);
      const off = (r * 173) % 512;
      x.fillRect(off, r * h, 1.5, h);
      x.fillRect((off + 256) % 512, r * h, 1.5, h);
    }
  }
  return canvasTexture(c);
}

/** Texture for a floor-area finish (see data/finishes.ts). */
export function finishTexture(id: string): THREE.CanvasTexture {
  const [c, x] = canvas2d(512);
  let s = 11;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const speckle = (n: number, cols: string[], r0: number, r1: number) => {
    for (let i = 0; i < n; i++) {
      x.fillStyle = cols[i % cols.length]!;
      x.beginPath();
      const r = r0 + rnd() * (r1 - r0);
      x.ellipse(rnd() * 512, rnd() * 512, r, r * (0.5 + rnd() * 0.5), rnd() * 3, 0, 7);
      x.fill();
    }
  };
  const boards = (a: string, b: string, rows: number) => {
    const h = 512 / rows;
    for (let r = 0; r < rows; r++) {
      x.fillStyle = r % 2 ? b : a;
      x.fillRect(0, r * h, 512, h);
      x.fillStyle = "rgba(0,0,0,.16)";
      x.fillRect(0, r * h, 512, 1.5);
      const off = (r * 173) % 512;
      x.fillRect(off, r * h, 1.5, h);
      x.fillRect((off + 256) % 512, r * h, 1.5, h);
    }
  };
  switch (id) {
    case "terrazzo":
      x.fillStyle = "#e7e1d7";
      x.fillRect(0, 0, 512, 512);
      speckle(900, ["#b7aa98", "#8e9a8a", "#d4b7a6", "#6d6a66"], 2, 8);
      break;
    case "checker": {
      const n = 6, t = 512 / n;
      x.fillStyle = "#f4f1ec";
      x.fillRect(0, 0, 512, 512);
      x.fillStyle = "#3a3a3a";
      for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if ((i + j) % 2) x.fillRect(i * t, j * t, t, t);
      break;
    }
    case "hexagon": {
      x.fillStyle = "#cfd9d5";
      x.fillRect(0, 0, 512, 512);
      const r = 512 / 8 / Math.sqrt(3), w = r * Math.sqrt(3), hh = r * 1.5;
      x.strokeStyle = "#cfd9d5";
      x.lineWidth = 3;
      for (let row = -1; row * hh < 512 + r; row++)
        for (let col = -1; col * w < 512 + w; col++) {
          const cx = col * w + (row % 2 ? w / 2 : 0), cy = row * hh;
          x.beginPath();
          for (let k = 0; k < 6; k++) {
            const a = Math.PI / 6 + (k * Math.PI) / 3;
            x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a));
          }
          x.closePath();
          x.fillStyle = (row * 7 + col * 3) % 11 === 0 ? "#9fbfb3" : "#eef3f1";
          x.fill();
          x.stroke();
        }
      break;
    }
    case "concrete":
      x.fillStyle = "#b9b6b1";
      x.fillRect(0, 0, 512, 512);
      speckle(500, ["rgba(255,255,255,.08)", "rgba(0,0,0,.06)"], 10, 40);
      speckle(600, ["rgba(0,0,0,.12)"], 0.6, 1.4);
      break;
    case "oak":
      boards("#d9bf98", "#cfb38a", 8);
      break;
    case "walnut":
      boards("#6e4c34", "#634330", 8);
      break;
    case "herringbone": {
      // planks in a staircase: one along x, one along z, repeated so the pattern tiles seamlessly
      x.fillStyle = "#8f6b45";
      x.fillRect(0, 0, 512, 512);
      const W = 32, cols = ["#c79f72", "#bd9466", "#d0aa7c", "#c49a6c"];
      let n = 0;
      for (let k = -20; k <= 20; k++)
        for (let j = -12; j <= 12; j++) {
          const ox = k * W + j * 2 * W, oy = k * W - j * 2 * W;
          if (ox < -2 * W || ox > 512 || oy < -2 * W || oy > 512) continue;
          x.fillStyle = cols[n++ % 4]!;
          x.fillRect(ox + 1, oy + 1, 2 * W - 2, W - 2);
          x.fillStyle = cols[n++ % 4]!;
          x.fillRect(ox + 1, oy + W + 1, W - 2, 2 * W - 2);
        }
      break;
    }
    case "carpetgrey":
    case "carpetgreen": {
      const base = id === "carpetgrey" ? "#8e9196" : "#5f7a5e";
      x.fillStyle = base;
      x.fillRect(0, 0, 512, 512);
      speckle(4000, ["rgba(255,255,255,.07)", "rgba(0,0,0,.08)"], 0.6, 1.6);
      break;
    }
    case "rug": {
      x.fillStyle = "#c98b6b";
      x.fillRect(0, 0, 512, 512);
      x.strokeStyle = "#f2e6cf";
      x.lineWidth = 14;
      x.strokeRect(28, 28, 456, 456);
      x.strokeStyle = "#7a3f2e";
      x.lineWidth = 6;
      x.strokeRect(52, 52, 408, 408);
      for (let i = 0; i < 4; i++) {
        x.beginPath();
        x.ellipse(256, 256, 120 - i * 28, 70 - i * 15, 0, 0, 7);
        x.fillStyle = i % 2 ? "#e9c46a" : "#7a3f2e";
        x.fill();
      }
      break;
    }
    default:
      x.fillStyle = "#ccc";
      x.fillRect(0, 0, 512, 512);
  }
  return canvasTexture(c);
}

/** Kitchen tiles or storage concrete. */
export function backRoomTexture(kind: "kitchen" | "storage"): THREE.CanvasTexture {
  const [c, x] = canvas2d(256);
  if (kind === "kitchen") {
    x.fillStyle = "#b4ada6";
    x.fillRect(0, 0, 256, 256);
    const n = 8, q = 256 / n;
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      x.fillStyle = (i * 3 + j) % 4 ? "#d9d4ce" : "#d1cbc4";
      x.fillRect(i * q + 2, j * q + 2, q - 4, q - 4);
    }
  } else {
    x.fillStyle = "#cbc6c0";
    x.fillRect(0, 0, 256, 256);
    let sd = 11;
    const r = () => (sd = (sd * 16807) % 2147483647) / 2147483647;
    for (let k = 0; k < 2600; k++) {
      x.fillStyle = r() < 0.5 ? "rgba(0,0,0,.06)" : "rgba(255,255,255,.09)";
      x.fillRect(r() * 256, r() * 256, 2, 2);
    }
  }
  return canvasTexture(c);
}
