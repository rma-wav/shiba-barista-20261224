// Shiba Barista Latte Art Sprint — one original picture, drawn entirely in code.
// Pure TypeScript, no dependencies, no downloads, no image-generation tools.
// A per-pixel signed-distance painter (smoothstep anti-aliased edges) renders
// a 1024x1024 scene, then a hand-written PNG encoder (node:zlib deflate +
// CRC32) writes it to $MAKEFUN_OUTPUT_DIR/entry.png.

import { deflateSync } from "node:zlib";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const W = 1024;
const H = 1024;

type RGB = [number, number, number];
type Paint = RGB | ((x: number, y: number) => RGB);

const px = new Float32Array(W * H * 3);

function hex(s: string): RGB {
  const n = parseInt(s.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function mix(a: RGB, b: RGB, t: number): RGB {
  const k = Math.max(0, Math.min(1, t));
  return [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
}
function shade(c: RGB, f: number): RGB {
  return [c[0] * f, c[1] * f, c[2] * f];
}

// Palette — warm cafe, orange Shiba, teal apron, cream ceramics.
const INK = hex("#3a2417"); // warm dark-brown outline
const ORANGE = hex("#e8862e");
const ORANGE_D = hex("#c96a1d");
const ORANGE_L = hex("#f6a94e");
const CREAM = hex("#fff3df");
const CREAM_D = hex("#f3dcba");
const PINK = hex("#f2a49a");
const TEAL = hex("#14655f");
const TEAL_D = hex("#0d4a46");
const TEAL_L = hex("#2b8a80");
const RED = hex("#c63b2e");
const STEEL = hex("#c9d2d8");
const STEEL_D = hex("#8d9aa4");
const COFFEE = hex("#6b3d1e");
const COFFEE_L = hex("#96603a");
const WOOD = hex("#8a5a33");
const WOOD_D = hex("#6d4423");
const WHITE = hex("#ffffff");

// ---- painter core -----------------------------------------------------------
// Every shape supplies a signed distance (negative inside). Coverage is a
// 1.5px smoothstep across the edge, which is the anti-aliasing.
function paint(
  x0: number, y0: number, x1: number, y1: number,
  sd: (x: number, y: number) => number,
  fill: Paint, alpha = 1,
): void {
  const xa = Math.max(0, Math.floor(x0)), xb = Math.min(W - 1, Math.ceil(x1));
  const ya = Math.max(0, Math.floor(y0)), yb = Math.min(H - 1, Math.ceil(y1));
  for (let y = ya; y <= yb; y++) {
    for (let x = xa; x <= xb; x++) {
      const d = sd(x + 0.5, y + 0.5);
      if (d > 1) continue;
      let cov = Math.max(0, Math.min(1, 0.5 - d / 1.5));
      cov = cov * cov * (3 - 2 * cov) * alpha;
      if (cov <= 0) continue;
      const c = typeof fill === "function" ? (fill as (x: number, y: number) => RGB)(x, y) : fill;
      const i = (y * W + x) * 3;
      px[i] += (c[0] - px[i]) * cov;
      px[i + 1] += (c[1] - px[i + 1]) * cov;
      px[i + 2] += (c[2] - px[i + 2]) * cov;
    }
  }
}

function ellipse(cx: number, cy: number, rx: number, ry: number, fill: Paint, alpha = 1, rot = 0): void {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const R = Math.max(rx, ry) + 2;
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = (dx * cos - dy * sin) / rx, v = (dx * sin + dy * cos) / ry;
    return (Math.sqrt(u * u + v * v) - 1) * Math.min(rx, ry);
  }, fill, alpha);
}
function circle(cx: number, cy: number, r: number, fill: Paint, alpha = 1): void {
  ellipse(cx, cy, r, r, fill, alpha);
}
// Ellipse outline band (for the cup handle, steam rings, saucer rim).
function ellipseRing(cx: number, cy: number, rx: number, ry: number, w: number, fill: Paint, alpha = 1): void {
  const R = Math.max(rx, ry) + w + 2;
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const u = (x - cx) / rx, v = (y - cy) / ry;
    return Math.abs(Math.sqrt(u * u + v * v) - 1) * Math.min(rx, ry) - w / 2;
  }, fill, alpha);
}
function rrect(cx: number, cy: number, w: number, h: number, r: number, fill: Paint, alpha = 1, rot = 0): void {
  const cos = Math.cos(-rot), sin = Math.sin(-rot);
  const R = Math.hypot(w, h) / 2 + 2;
  paint(cx - R, cy - R, cx + R, cy + R, (x, y) => {
    const dx = x - cx, dy = y - cy;
    const u = Math.abs(dx * cos - dy * sin) - (w / 2 - r);
    const v = Math.abs(dx * sin + dy * cos) - (h / 2 - r);
    const ax = Math.max(u, 0), ay = Math.max(v, 0);
    return Math.hypot(ax, ay) + Math.min(Math.max(u, v), 0) - r;
  }, fill, alpha);
}
function segDist(x: number, y: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1;
  const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - (x1 + dx * t), y - (y1 + dy * t));
}
function capsule(x1: number, y1: number, x2: number, y2: number, r: number, fill: Paint, alpha = 1): void {
  paint(Math.min(x1, x2) - r - 2, Math.min(y1, y2) - r - 2,
    Math.max(x1, x2) + r + 2, Math.max(y1, y2) + r + 2,
    (x, y) => segDist(x, y, x1, y1, x2, y2) - r, fill, alpha);
}
// Polyline stroke with per-point radius (arms, steam, milk stream, mouth).
function stroke(pts: Array<[number, number, number]>, fill: Paint, alpha = 1): void {
  for (let i = 0; i + 1 < pts.length; i++) {
    const [x1, y1, r1] = pts[i], [x2, y2, r2] = pts[i + 1];
    const steps = Math.max(2, Math.ceil(Math.hypot(x2 - x1, y2 - y1) / 4));
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      circle(x1 + (x2 - x1) * t, y1 + (y2 - y1) * t, r1 + (r2 - r1) * t, fill, alpha);
    }
  }
}
type Pt = [number, number];
function polygon(pts: Pt[], fill: Paint, alpha = 1): void {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const [x, y] of pts) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  paint(x0 - 2, y0 - 2, x1 + 2, y1 + 2, (x, y) => {
    let d = 1e9, inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      d = Math.min(d, segDist(x, y, xi, yi, xj, yj));
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside ? -d : d;
  }, fill, alpha);
}
// Polygon scaled about its centroid — the cheap outline trick: draw the grown
// copy in INK first, then the true polygon on top.
function polygonOutlined(pts: Pt[], grow: number, fill: Paint): void {
  let cx = 0, cy = 0;
  for (const [x, y] of pts) { cx += x; cy += y; }
  cx /= pts.length; cy /= pts.length;
  const grown = pts.map(([x, y]): Pt => {
    const dx = x - cx, dy = y - cy, L = Math.hypot(dx, dy) || 1;
    return [x + (dx / L) * grow, y + (dy / L) * grow];
  });
  polygon(grown, INK);
  polygon(pts, fill);
}
// Heart via the classic implicit curve, scaled into a box (latte art, logo).
function heart(cx: number, cy: number, s: number, fill: Paint, alpha = 1, squash = 1): void {
  paint(cx - 1.4 * s, cy - 1.4 * s * squash, cx + 1.4 * s, cy + 1.4 * s * squash, (x, y) => {
    const u = (x - cx) / s, v = -(y - cy) / (s * squash) + 0.18;
    const a = u * u + v * v - 1;
    const f = a * a * a - u * u * v * v * v; // < 0 inside
    return f * s * 0.42;
  }, fill, alpha);
}
// Soft radial glow (lamp light, window light, blush).
function glow(cx: number, cy: number, r: number, fill: RGB, alpha: number): void {
  const xa = Math.max(0, Math.floor(cx - r)), xb = Math.min(W - 1, Math.ceil(cx + r));
  const ya = Math.max(0, Math.floor(cy - r)), yb = Math.min(H - 1, Math.ceil(cy + r));
  for (let y = ya; y <= yb; y++) for (let x = xa; x <= xb; x++) {
    const t = Math.hypot(x - cx, y - cy) / r;
    if (t >= 1) continue;
    const cov = (1 - t) * (1 - t) * alpha;
    const i = (y * W + x) * 3;
    px[i] += (fill[0] - px[i]) * cov;
    px[i + 1] += (fill[1] - px[i + 1]) * cov;
    px[i + 2] += (fill[2] - px[i + 2]) * cov;
  }
}

// ---- scene ------------------------------------------------------------------
function background(): void {
  // Warm cafe wall, lighter where the window light falls (upper right).
  paint(0, 0, W, H, () => -10, (x, y) => {
    const base = mix(hex("#f8dcb4"), hex("#e9b183"), y / H);
    const light = Math.max(0, 1 - Math.hypot(x - 830, y - 190) / 760);
    return mix(base, hex("#fff2d8"), light * 0.55);
  });
  // Arched window, right background, with muntin bars and a soft sky.
  const arch: Pt[] = [];
  for (let i = 0; i <= 24; i++) {
    const a = Math.PI + (i / 24) * Math.PI;
    arch.push([838 + Math.cos(a) * 128, 268 + Math.sin(a) * 150]);
  }
  arch.push([966, 560], [710, 560]);
  polygonOutlined(arch, 7, (x, y) => mix(hex("#bfe0e8"), hex("#fdf3d3"), Math.max(0, (y - 120) / 440)));
  capsule(838, 128, 838, 560, 7, WOOD_D);
  capsule(716, 330, 960, 330, 7, WOOD_D);
  capsule(716, 455, 960, 455, 6, WOOD_D);
  circle(905, 215, 34, hex("#fff6cf"), 0.95); // little sun
  ellipse(775, 235, 46, 17, WHITE, 0.75);
  ellipse(810, 222, 34, 14, WHITE, 0.75);
  glow(838, 330, 330, hex("#ffedbe"), 0.30);

  // Menu board, top-left: dark board, chalk lines, tiny cup doodle.
  rrect(150, 168, 252, 252, 16, INK);
  rrect(150, 168, 234, 234, 12, (x, y) => mix(hex("#2e4038"), hex("#22332c"), (y - 50) / 240));
  rrect(150, 82, 120, 13, 6, CREAM, 0.92);
  const rows: Array<[number, number]> = [[150, 118], [118, 150], [172, 182], [128, 214], [158, 246]];
  for (const [len, y] of rows) {
    rrect(62 + len / 2, y, len, 10, 5, hex("#e9f2e4"), 0.8);
    rrect(238, y, 34, 10, 5, hex("#f6c453"), 0.9);
  }
  heart(150, 272, 13, PINK, 0.95);

  // Shelf with jars and cups, mid-left behind the Shiba.
  rrect(128, 470, 240, 16, 7, WOOD_D);
  const jars: Array<[number, number, RGB]> = [[58, 52, hex("#d96f4e")], [122, 66, TEAL_L], [188, 46, hex("#f6c453")]];
  for (const [x, h, c] of jars) {
    rrect(x, 462 - h / 2, 46, h, 9, INK);
    rrect(x, 462 - h / 2, 38, h - 8, 7, (xx) => mix(c, WHITE, Math.max(0, 1 - Math.abs(xx - (x - 8)) / 22) * 0.35));
    rrect(x, 462 - h - 5, 50, 12, 5, WOOD_D);
  }
  // Hanging pendant lamps.
  for (const [x, len] of [[330, 92], [560, 64], [700, 104]] as Array<[number, number]>) {
    capsule(x, 0, x, len, 4, INK);
    glow(x, len + 58, 118, hex("#ffd98a"), 0.5);
    polygonOutlined([[x - 52, len + 52], [x + 52, len + 52], [x + 22, len], [x - 22, len]], 5,
      (xx) => mix(TEAL, TEAL_L, Math.max(0, 1 - Math.abs(xx - x) / 60)));
    circle(x, len + 58, 17, hex("#fff3c4"));
    circle(x, len + 58, 9, WHITE);
  }
  // Bunting across the top for charm.
  const flagCols = [RED, hex("#f6c453"), TEAL_L, PINK];
  for (let i = 0; i < 9; i++) {
    const t0 = i / 9, t1 = (i + 1) / 9;
    const sag = (t: number) => 26 + Math.sin(t * Math.PI) * 34;
    const x0 = 300 + t0 * 700, x1 = 300 + t1 * 700;
    capsule(x0, sag(t0), x1, sag(t1), 2.5, INK, 0.55);
    if (i % 2 === 0) {
      const xm = (x0 + x1) / 2, ym = sag((t0 + t1) / 2);
      polygon([[x0 + 8, sag(t0) + 2], [x1 - 8, sag(t1) + 2], [xm, ym + 44]], flagCols[(i / 2) % 4], 0.95);
    }
  }
}

function counter(): void {
  // Counter block + lighter top slab with wood streaks; front panel lines.
  polygon([[0, 806], [W, 806], [W, H], [0, H]], (x, y) => mix(WOOD, WOOD_D, (y - 806) / 218));
  for (let i = 0; i < 7; i++) {
    const y = 852 + i * 26;
    capsule(-10, y, W + 10, y + ((i % 3) - 1) * 7, 3, shade(WOOD_D, 0.85), 0.35);
  }
  polygon([[0, 768], [W, 768], [W, 812], [0, 812]], (x, y) => mix(hex("#c98d54"), hex("#a96f3a"), (y - 768) / 44));
  capsule(0, 770, W, 770, 4, hex("#e2ac72"));
  capsule(0, 810, W, 810, 5, INK, 0.8);
  for (const px0 of [150, 392, 634]) {
    rrect(px0, 912, 196, 128, 14, shade(WOOD_D, 0.8), 0.55);
    rrect(px0, 912, 178, 110, 11, (x, y) => mix(WOOD, WOOD_D, (y - 856) / 120));
  }
  // Small props on the counter, far left: bean jar + tiny plant.
  ellipse(96, 782, 62, 13, INK, 0.22);
  rrect(96, 724, 84, 96, 14, INK);
  rrect(96, 724, 74, 86, 11, hex("#5b3a22"));
  for (let i = 0; i < 14; i++) {
    const bx = 68 + ((i * 37) % 56), by = 700 + ((i * 23) % 52);
    ellipse(bx, by, 10, 7, COFFEE_L, 0.95, i * 0.7);
    capsule(bx - 6, by, bx + 6, by, 1.8, COFFEE);
  }
  rrect(96, 672, 90, 16, 6, WOOD_D);
  ellipse(206, 786, 40, 9, INK, 0.2);
  polygonOutlined([[178, 742], [234, 742], [224, 788], [188, 788]], 5, hex("#d96f4e"));
  for (const [dx, dy, r] of [[-22, -26, 17], [0, -40, 20], [24, -24, 16], [-8, -18, 15], [14, -14, 14]] as Array<[number, number, number]>) {
    circle(206 + dx, 742 + dy, r, hex("#4d8f57"));
    circle(206 + dx - 4, 742 + dy - 5, r * 0.55, hex("#6db374"));
  }
}

function shiba(): void {
  const hx = 408, hy = 392; // head centre
  // Body behind counter: shirt, then teal apron with straps and pocket.
  polygonOutlined([[268, 800], [292, 606], [356, 552], [468, 552], [536, 612], [556, 800]], 7,
    (x, y) => mix(CREAM, CREAM_D, (y - 552) / 260));
  polygonOutlined([[322, 800], [336, 632], [486, 632], [502, 800]], 6,
    (x, y) => mix(TEAL_L, TEAL_D, Math.max(0, (y - 632) / 170) * 0.85 + Math.max(0, (x - 430) / 260)));
  capsule(352, 640, 378, 566, 13, TEAL_D); // apron straps
  capsule(472, 640, 446, 566, 13, TEAL_D);
  capsule(330, 700, 496, 700, 5, TEAL_D, 0.7); // waist seam
  rrect(413, 756, 118, 74, 12, TEAL_D);
  rrect(413, 756, 106, 62, 9, TEAL);
  heart(413, 740, 15, CREAM, 0.95); // pocket heart logo
  // Left arm resting toward the counter, cream paw.
  stroke([[300, 640, 44], [252, 716, 40], [238, 772, 36]], INK);
  stroke([[300, 640, 37], [252, 716, 33], [238, 772, 29]], (x, y) => mix(ORANGE_L, ORANGE_D, Math.max(0, (y - 610) / 180)));
  ellipse(238, 780, 52, 30, INK);
  ellipse(238, 776, 46, 25, CREAM);
  capsule(222, 762, 222, 782, 3.5, INK, 0.65);
  capsule(244, 760, 244, 782, 3.5, INK, 0.65);

  // Ears first (behind head): orange triangles, cream-pink inners.
  polygonOutlined([[hx - 168, hy - 92], [hx - 196, hy - 268], [hx - 52, hy - 178]], 8,
    (x, y) => mix(ORANGE_L, ORANGE_D, Math.max(0, (hy - 90 - y) / 190)));
  polygonOutlined([[hx + 168, hy - 92], [hx + 196, hy - 268], [hx + 52, hy - 178]], 8,
    (x, y) => mix(ORANGE_L, ORANGE_D, Math.max(0, (hy - 90 - y) / 190)));
  polygon([[hx - 150, hy - 122], [hx - 168, hy - 226], [hx - 84, hy - 164]], PINK);
  polygon([[hx + 150, hy - 122], [hx + 168, hy - 226], [hx + 84, hy - 164]], PINK);
  polygon([[hx - 146, hy - 140], [hx - 158, hy - 208], [hx - 102, hy - 162]], CREAM_D);
  polygon([[hx + 146, hy - 140], [hx + 158, hy - 208], [hx + 102, hy - 162]], CREAM_D);

  // Head: big orange ellipse with outline, lighter crown, cream cheeks/muzzle.
  ellipse(hx, hy, 212, 196, INK);
  ellipse(hx, hy, 204, 188, (x, y) => {
    const top = mix(ORANGE_L, ORANGE, Math.max(0, (y - (hy - 188)) / 300));
    const side = Math.max(0, (Math.abs(x - hx) - 110) / 110);
    return mix(top, ORANGE_D, side * 0.45);
  });
  // Cream cheek mask: two cheek lobes + chin, the classic Shiba urajiro.
  ellipse(hx - 104, hy + 92, 104, 88, CREAM);
  ellipse(hx + 104, hy + 92, 104, 88, CREAM);
  ellipse(hx, hy + 138, 118, 72, CREAM);
  ellipse(hx, hy + 96, 96, 66, (x, y) => mix(WHITE, CREAM, Math.max(0, (y - (hy + 40)) / 120))); // muzzle
  // Forehead cream blaze tapering up between the eyes.
  polygon([[hx - 27, hy + 36], [hx + 27, hy + 36], [hx + 8, hy - 84], [hx - 8, hy - 84]], CREAM, 0.88);

  // Barista flat cap perched between the ears, tilted, with a button + badge.
  ellipse(hx + 6, hy - 168, 128, 58, INK, 1, -0.06);
  ellipse(hx + 6, hy - 174, 120, 52, (x, y) => mix(TEAL_L, TEAL_D, Math.max(0, (y - (hy - 226)) / 100)), 1, -0.06);
  ellipse(hx + 6, hy - 128, 148, 26, INK, 1, -0.06); // brim
  ellipse(hx + 6, hy - 132, 140, 21, TEAL_D, 1, -0.06);
  circle(hx + 6, hy - 222, 13, INK);
  circle(hx + 6, hy - 224, 10, RED);
  circle(hx + 86, hy - 178, 17, hex("#f6c453")); // cap badge
  heart(hx + 86, hy - 179, 9, RED);

  // Focused eyes looking DOWN toward the cup (pupils low + right), raised
  // inner brows for concentration, cream eye dots above (Shiba markings).
  for (const s of [-1, 1]) {
    const ex = hx + s * 88, ey = hy - 6;
    ellipse(ex, ey - 90, 22, 12, CREAM, 0.9, s * -0.25); // brow dot
    capsule(ex - s * 32, ey - 54, ex + s * 34, ey - 76, 9, INK); // angled brow, inner low = focused
    ellipse(ex, ey, 30, 34, INK);
    ellipse(ex + 7, ey + 9, 24, 28, hex("#2b1a10")); // iris mass shifted down-right
    circle(ex + 15, ey + 18, 10, hex("#120a06")); // pupil, low = looking down
    circle(ex + 19, ey + 13, 4.5, WHITE); // catchlight
    circle(ex + 4, ey + 24, 2.6, WHITE, 0.85);
    capsule(ex - 28, ey - 26, ex + 28, ey - 30, 7, INK); // upper lid line
  }
  // Nose + mouth: glossy black nose, short philtrum, determined little mouth.
  ellipse(hx, hy + 74, 40, 30, INK);
  ellipse(hx, hy + 70, 34, 24, hex("#241611"));
  ellipse(hx - 12, hy + 60, 13, 7, WHITE, 0.75, -0.4);
  capsule(hx, hy + 98, hx, hy + 116, 5, INK);
  stroke([[hx, hy + 116, 5], [hx - 26, hy + 128, 5], [hx - 44, hy + 120, 4.5]], INK);
  stroke([[hx, hy + 116, 5], [hx + 26, hy + 128, 5], [hx + 44, hy + 120, 4.5]], INK);
  // Blush + a tiny sweat-drop of effort near the right ear (humor).
  ellipse(hx - 152, hy + 66, 34, 19, PINK, 0.55, -0.2);
  ellipse(hx + 152, hy + 66, 34, 19, PINK, 0.55, 0.2);
  circle(hx + 224, hy - 24, 19, INK);
  polygonOutlined([[hx + 224, hy - 72], [hx + 206, hy - 22], [hx + 242, hy - 22]], 4, hex("#9fd4e8"));
  circle(hx + 224, hy - 24, 15.5, hex("#9fd4e8"));
  ellipse(hx + 217, hy - 32, 5, 9, WHITE, 0.8, 0.3);

  // Red bowtie at the neck, over the apron straps.
  polygonOutlined([[hx - 8, hy + 196], [hx - 74, hy + 168], [hx - 74, hy + 226]], 6, RED);
  polygonOutlined([[hx + 8, hy + 196], [hx + 74, hy + 168], [hx + 74, hy + 226]], 6, RED);
  circle(hx, hy + 197, 19, INK);
  circle(hx, hy + 197, 15, shade(RED, 0.82));
  circle(hx - 44, hy + 190, 6, CREAM, 0.9);
  circle(hx + 44, hy + 204, 6, CREAM, 0.9);
}

function pourAndCup(): void {
  // Left paw resting on the counter top (over the slab, beside the plant).
  ellipse(248, 772, 40, 23, INK);
  ellipse(248, 768, 34, 18, CREAM);
  capsule(234, 757, 234, 772, 3.5, INK, 0.6);
  capsule(256, 755, 256, 772, 3.5, INK, 0.6);
  // Right arm reaching out to the pitcher (drawn over body, under pitcher).
  stroke([[512, 648, 40], [596, 606, 36], [664, 566, 32]], INK);
  stroke([[512, 648, 33], [536, 632, 31]], CREAM); // shirt sleeve
  stroke([[536, 632, 29], [596, 606, 29], [664, 566, 26]], (x, y) => mix(ORANGE_L, ORANGE_D, Math.max(0, (y - 540) / 150)));
  capsule(524, 604, 548, 654, 5, CREAM_D); // sleeve cuff seam, over the fur edge

  // Steel milk pitcher, tilted toward the cup: body, spout lip, handle,
  // milk surface glimpsed at the tilted mouth, brushed-metal highlight.
  // Handle behind body.
  ellipseRing(648, 540, 34, 46, 15, INK);
  ellipseRing(648, 540, 34, 46, 9, STEEL_D);
  const body: Pt[] = [[656, 478], [772, 512], [748, 646], [676, 632]];
  polygonOutlined(body, 7, (x) => {
    const t = Math.max(0, Math.min(1, (x - 656) / 116));
    return mix(mix(STEEL, WHITE, Math.max(0, 1 - Math.abs(t - 0.34) / 0.3) * 0.55), STEEL_D, Math.max(0, t - 0.62) * 1.4);
  });
  // Tilted mouth ellipse + milk inside + pouring spout beak at lower right.
  ellipse(714, 494, 66, 24, INK, 1, 0.28);
  ellipse(714, 493, 59, 19, STEEL_D, 1, 0.28);
  ellipse(722, 496, 50, 15, hex("#fffaf0"), 1, 0.28);
  polygonOutlined([[742, 494], [790, 528], [750, 548]], 5, (x) => mix(STEEL, STEEL_D, Math.max(0, (x - 742) / 60)));
  capsule(682, 540, 700, 622, 9, WHITE, 0.55); // vertical sheen
  capsule(716, 552, 728, 620, 5, WHITE, 0.35);
  // Paw gripping the handle: cream paw over the ring with toe lines.
  ellipse(656, 552, 40, 34, INK, 1, -0.3);
  ellipse(656, 550, 34, 28, CREAM, 1, -0.3);
  capsule(640, 534, 634, 556, 4, INK, 0.6);
  capsule(660, 530, 656, 554, 4, INK, 0.6);
  capsule(678, 534, 676, 556, 4, INK, 0.6);

  // Milk stream: a tapering white ribbon on a gentle curve from spout to cup,
  // with a soft shadow twin so it reads against the warm background.
  const stream: Array<[number, number, number]> = [
    [788, 536, 7], [798, 594, 6], [800, 656, 5.5], [798, 716, 5], [796, 764, 4.5],
  ];
  stroke(stream.map(([x, y, r]): [number, number, number] => [x + 5, y + 3, r]), INK, 0.28);
  stroke(stream, hex("#fffdf6"));
  circle(796, 770, 8, hex("#fffdf6"), 0.95); // splash where it lands

  // Saucer + shadow, then the big ceramic cup in the right foreground.
  ellipse(772, 928, 196, 34, INK, 0.28);
  ellipse(772, 916, 190, 36, INK);
  ellipse(772, 912, 182, 32, (x, y) => mix(WHITE, CREAM_D, Math.max(0, (y - 884) / 56)));
  ellipse(772, 908, 128, 22, CREAM_D);
  ellipse(772, 906, 118, 19, hex("#e8d3ae"));
  // Cup handle (right), behind the cup wall.
  ellipseRing(918, 842, 52, 58, 26, INK);
  ellipseRing(918, 842, 52, 58, 17, (x) => mix(WHITE, CREAM_D, Math.max(0, (x - 880) / 90)));
  // Cup wall: gently tapered, teal band + heart emblem, glossy highlight.
  const cup: Pt[] = [[628, 788], [916, 788], [884, 902], [660, 902]];
  polygonOutlined(cup, 7, (x, y) => {
    const t = Math.max(0, Math.min(1, (x - 628) / 288));
    const base = mix(WHITE, hex("#ead9bd"), Math.max(0, t - 0.55) * 1.5);
    return mix(base, CREAM_D, Math.max(0, (y - 860) / 60) * 0.5);
  });
  polygon([[640, 838], [904, 838], [896, 876], [648, 876]], TEAL);
  polygon([[640, 838], [904, 838], [902, 848], [642, 848]], TEAL_L);
  heart(772, 857, 12.5, CREAM);
  capsule(668, 806, 682, 884, 11, WHITE, 0.65);
  // Coffee surface with latte art: white heart + rosetta leaves + crema ring.
  ellipse(772, 788, 150, 40, INK);
  ellipse(772, 786, 143, 36, (x, y) => {
    const q = Math.hypot((x - 772) / 143, (y - 786) / 36);
    return mix(COFFEE_L, COFFEE, Math.max(0, q - 0.25));
  });
  ellipseRing(772, 786, 128, 30, 7, hex("#c68b52"), 0.85); // crema ring
  // Rosetta: stacked chevron leaves either side of a centre stem.
  capsule(766, 792, 766, 810, 3.5, hex("#fff6e6"), 0.9);
  for (let i = 0; i < 3; i++) {
    const y = 794 + i * 7, spread = 34 - i * 8;
    stroke([[766, y, 4], [766 - spread * 0.55, y + 6, 3.5], [766 - spread, y + 1, 2.6]], hex("#fff6e6"), 0.9);
    stroke([[766, y, 4], [766 + spread * 0.55, y + 6, 3.5], [766 + spread, y + 1, 2.6]], hex("#fff6e6"), 0.9);
  }
  heart(766, 782, 37, hex("#fffaf0"), 1, 0.52); // hero heart, foreshortened on the coffee
  // Rim highlight arc.
  stroke([[648, 776, 5], [706, 758, 5], [772, 752, 5], [842, 758, 5], [896, 776, 5]], WHITE, 0.8);

  // Steam curls rising left of the stream, soft and translucent.
  for (const [sx, ph] of [[676, 0], [714, 2.1]] as Array<[number, number]>) {
    const pts: Array<[number, number, number]> = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10;
      pts.push([sx + Math.sin(ph + t * 5.2) * 13 * (0.4 + t), 744 - t * 82, 4.5 + t * 5]);
    }
    stroke(pts, WHITE, 0.3);
  }
  // Scattered coffee beans + a spoon resting on the counter near the saucer.
  for (const [bx, by, a] of [[560, 936, 0.5], [604, 958, -0.4], [952, 950, 0.9]] as Array<[number, number, number]>) {
    ellipse(bx, by, 17, 12, INK, 1, a);
    ellipse(bx, by, 14, 9.5, COFFEE, 1, a);
    capsule(bx - Math.cos(a) * 10, by - Math.sin(a) * 10, bx + Math.cos(a) * 10, by + Math.sin(a) * 10, 2.2, hex("#3d2210"));
  }
  capsule(520, 884, 606, 920, 7, STEEL_D);
  ellipse(628, 928, 30, 17, INK, 1, 0.42);
  ellipse(628, 927, 25, 13, STEEL, 1, 0.42);
  ellipse(620, 922, 12, 5, WHITE, 0.7, 0.42);
}

function finish(): void {
  // Warm vignette to seat the scene; corners darken, centre stays bright.
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const d = Math.hypot(x - 512, y - 470) / 760;
    const f = 1 - Math.max(0, d - 0.62) * 0.34;
    const i = (y * W + x) * 3;
    px[i] *= f; px[i + 1] *= f; px[i + 2] *= f;
  }
}

// ---- PNG encoder (own CRC32 + zlib deflate, filter 0 rows) ------------------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body), 0);
  return Buffer.concat([len, body, crc]);
}
function encodePng(): Buffer {
  const raw = Buffer.alloc(H * (1 + W * 3));
  let o = 0;
  for (let y = 0; y < H; y++) {
    raw[o++] = 0; // filter: none
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 3;
      raw[o++] = Math.max(0, Math.min(255, Math.round(px[i])));
      raw[o++] = Math.max(0, Math.min(255, Math.round(px[i + 1])));
      raw[o++] = Math.max(0, Math.min(255, Math.round(px[i + 2])));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

background();
shiba();
counter();
pourAndCup();
finish();

const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
const png = encodePng();
writeFileSync(outPath, png);
console.log(`wrote ${outPath} ${W}x${H} ${png.length} bytes`);
