// ブロックの種類と、手描き風のテクスチャ（キャンバスで作る）
import * as THREE from '../lib/three.module.min.js';

// id: 0 は空気
export const B = {
  AIR: 0, GRASS: 1, DIRT: 2, STONE: 3, SAND: 4, WATER: 5, LOG: 6, LEAVES: 7,
  PLANKS: 8, GRAVEL: 9, HUMUS: 10, MUD: 11, COBBLE: 12, CLAY: 13, BRICK: 14, GLASS: 15,
  TALLGRASS: 32, TANPOPO: 33, SUSUKI: 34,
};

// tiles: [上, 横, 下] のタイル番号
export const BLOCKS = {
  [B.GRASS]:  { name: '草地',       tiles: [0, 1, 2],  solid: true },
  [B.DIRT]:   { name: '土',         tiles: [2, 2, 2],  solid: true },
  [B.STONE]:  { name: '石（花こう岩）', tiles: [3, 3, 3], solid: true },
  [B.SAND]:   { name: '砂',         tiles: [4, 4, 4],  solid: true },
  [B.WATER]:  { name: '水',         tiles: [5, 5, 5],  solid: false, liquid: true },
  [B.LOG]:    { name: 'クヌギの丸太', tiles: [7, 6, 7], solid: true },
  [B.LEAVES]: { name: 'クヌギの葉',   tiles: [8, 8, 8], solid: true, cutout: true },
  [B.PLANKS]: { name: '板',         tiles: [9, 9, 9],  solid: true },
  [B.GRAVEL]: { name: '砂利',       tiles: [10, 10, 10], solid: true },
  [B.HUMUS]:  { name: '腐葉土',     tiles: [11, 2, 2], solid: true },
  [B.MUD]:    { name: '田んぼの泥',  tiles: [12, 12, 12], solid: true },
  [B.COBBLE]: { name: '石垣',       tiles: [13, 13, 13], solid: true },
  [B.CLAY]:   { name: '粘土',       tiles: [14, 14, 14], solid: true },
  [B.BRICK]:  { name: 'れんが',     tiles: [15, 15, 15], solid: true },
  [B.GLASS]:  { name: 'ガラス',     tiles: [16, 16, 16], solid: true, cutout: true },
  // 十字に置く植物（ぶつからない）
  [B.TALLGRASS]: { name: 'チガヤの草むら', tiles: [24, 24, 24], solid: false, cross: true },
  [B.TANPOPO]:   { name: 'カントウタンポポ', tiles: [25, 25, 25], solid: false, cross: true },
  [B.SUSUKI]:    { name: 'ススキ', tiles: [26, 26, 26], solid: false, cross: true },
};

export const TILE = 32;       // 1タイルのピクセル数
export const ATLAS_COLS = 8;  // 横に8タイル
const ATLAS_ROWS = 4;

// 決まった並びの乱数（同じ見た目を毎回作るため）
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function hex(c) { return [(c >> 16) & 255, (c >> 8) & 255, c & 255]; }
function mix(a, b, t) { return a.map((v, i) => Math.round(v + (b[i] - v) * t)); }

// 1タイルを描く。base 色に細かいゆらぎを足して自然な質感にする
function paint(ctx, idx, fn) {
  const ox = (idx % ATLAS_COLS) * TILE, oy = Math.floor(idx / ATLAS_COLS) * TILE;
  const img = ctx.createImageData(TILE, TILE);
  const r = rng(idx * 7919 + 13);
  for (let y = 0; y < TILE; y++) for (let x = 0; x < TILE; x++) {
    const [cr, cg, cb, ca = 255] = fn(x, y, r);
    const k = (y * TILE + x) * 4;
    img.data[k] = cr; img.data[k + 1] = cg; img.data[k + 2] = cb; img.data[k + 3] = ca;
  }
  ctx.putImageData(img, ox, oy);
}

function speckle(base, dark, light, amt = 0.5) {
  const a = hex(base), d = hex(dark), l = hex(light);
  return (x, y, r) => {
    const v = r();
    if (v < amt * 0.3) return mix(a, d, 0.5 + r() * 0.5);
    if (v > 1 - amt * 0.2) return mix(a, l, 0.4 + r() * 0.4);
    return mix(a, d, r() * 0.25);
  };
}

export function makeAtlas() {
  const cv = document.createElement('canvas');
  cv.width = TILE * ATLAS_COLS; cv.height = TILE * ATLAS_ROWS;
  const ctx = cv.getContext('2d');
  // 0 草地（上）
  paint(ctx, 0, (x, y, r) => {
    const g = speckle(0x6a9a3c, 0x45722a, 0x8fbf55, 0.7)(x, y, r);
    return (r() < 0.04) ? hex(0x9cc95e) : g;
  });
  // 1 草地（横）: 上の方だけ草
  {
    const grass = speckle(0x6a9a3c, 0x45722a, 0x8fbf55, 0.7), soil = speckle(0x6b4a2f, 0x4a321f, 0x86603d, 0.6);
    const edge = rng(99); const h = Array.from({ length: TILE }, () => 5 + Math.floor(edge() * 6));
    paint(ctx, 1, (x, y, r) => (y < h[x] ? grass(x, y, r) : soil(x, y, r)));
  }
  paint(ctx, 2, speckle(0x6b4a2f, 0x4a321f, 0x86603d, 0.6));            // 2 土
  paint(ctx, 3, (x, y, r) => {                                          // 3 花こう岩（白っぽく黒い粒）
    const v = r();
    if (v < 0.08) return hex(0x2e2e30);
    if (v < 0.18) return hex(0xd9d2c8);
    return mix(hex(0x9b978f), hex(0x7d7a74), r());
  });
  paint(ctx, 4, speckle(0xd8c69a, 0xbba877, 0xeee0b8, 0.6));            // 4 砂
  paint(ctx, 5, (x, y, r) => [...mix(hex(0x2f6fa0), hex(0x3f86b8), Math.sin((x + y * 0.5) * 0.5) * 0.5 + 0.5), 170]); // 5 水
  paint(ctx, 6, (x, y, r) => {                                          // 6 クヌギの樹皮（縦の深い割れ目）
    const crack = Math.abs(Math.sin(x * 0.9 + Math.sin(y * 0.35) * 1.6));
    const base = crack < 0.25 ? hex(0x3a2d22) : mix(hex(0x6b5a48), hex(0x857262), r());
    return base;
  });
  paint(ctx, 7, (x, y, r) => {                                          // 7 年輪
    const d = Math.hypot(x - 15.5, y - 15.5);
    if (d > 14.5) return hex(0x5a4838);
    return Math.sin(d * 1.4) > 0.6 ? hex(0x8c6c48) : mix(hex(0xb48d5f), hex(0xc49d6c), r());
  });
  paint(ctx, 8, (x, y, r) => {                                          // 8 葉（すき間あり）
    if (r() < 0.16) return [0, 0, 0, 0];
    return mix(hex(0x3d6b2a), hex(0x5f8f3a), r());
  });
  paint(ctx, 9, (x, y, r) => {                                          // 9 板
    const plank = Math.floor(y / 8);
    if (y % 8 === 0) return hex(0x6e5233);
    const c = mix(hex(0xb08a5c), hex(0x9a7449), (plank % 2) * 0.4 + r() * 0.2);
    return c;
  });
  paint(ctx, 10, (x, y, r) => {                                         // 10 砂利
    const v = r();
    return v < 0.3 ? hex(0x6f6b66) : v < 0.6 ? hex(0x9a948c) : v < 0.8 ? hex(0x857f77) : hex(0xb5afa6);
  });
  paint(ctx, 11, (x, y, r) => {                                         // 11 腐葉土の上面（落ち葉まじり）
    const v = r();
    if (v < 0.05) return mix(hex(0x8a5a2e), hex(0x9a6a36), r());
    if (v < 0.12) return mix(hex(0x5f6a2e), hex(0x6f7a38), r());
    return mix(hex(0x3d2c1d), hex(0x4f3b27), r());
  });
  paint(ctx, 12, speckle(0x4f4436, 0x3a3228, 0x625544, 0.5));           // 12 田んぼの泥
  paint(ctx, 13, (x, y, r) => {                                         // 13 石垣
    const row = Math.floor(y / 11), off = row % 2 ? 8 : 0;
    if (y % 11 === 0 || (x + off) % 16 === 0) return hex(0x4f4c47);
    return mix(hex(0x8e8a82), hex(0x6f6b64), r());
  });
  paint(ctx, 14, speckle(0xa89a86, 0x8f826f, 0xbcae98, 0.4));           // 14 粘土
  paint(ctx, 15, (x, y, r) => {                                         // 15 れんが
    const row = Math.floor(y / 8), off = row % 2 ? 8 : 0;
    if (y % 8 === 0 || (x + off) % 16 === 0) return hex(0xc9c1b4);
    return mix(hex(0x9c4a32), hex(0x8a3f2a), r());
  });
  paint(ctx, 16, (x, y, r) => {                                         // 16 ガラス
    if (x === 0 || y === 0 || x === TILE - 1 || y === TILE - 1) return [210, 230, 235, 255];
    if ((x - y === 6 || x - y === 9) && x > 4 && x < 20) return [255, 255, 255, 180];
    return [0, 0, 0, 0];
  });
  // 24 草（足もとの草むら、十字に置く）
  paint(ctx, 24, (x, y, r) => {
    const bl = Math.floor(x / 3);
    const h = 10 + ((bl * 7919) % 17);
    if (TILE - y > h || (x % 3 === 2 && r() < 0.6)) return [0, 0, 0, 0];
    return mix(hex(0x4f7d2f), hex(0x86b14a), (TILE - y) / TILE);
  });
  // 25 カントウタンポポ（緑の茎＋黄色い花）
  paint(ctx, 25, (x, y, r) => {
    const cx = 16, cy = 12;
    const d = Math.hypot(x - cx, y - cy);
    if (d < 5) return d < 1.5 ? hex(0xd9a400) : mix(hex(0xf5c90f), hex(0xffe04a), r());
    if (Math.abs(x - cx) < 1 && y > cy) return hex(0x4f7d2f);
    if (y > 24 && Math.abs(x - cx) < (y - 22) * 1.3 && r() < 0.8) return mix(hex(0x3f6e2a), hex(0x5f8f3a), r());
    return [0, 0, 0, 0];
  });
  // 26 ススキ
  paint(ctx, 26, (x, y, r) => {
    const stem = [6, 13, 21, 27];
    for (const s of stem) {
      const sx = s + Math.round((TILE - y) * 0.12 * (s % 2 ? 1 : -1));
      if (Math.abs(x - sx) < 1) return y < 9 ? mix(hex(0xd8cbb0), hex(0xbfae8c), r()) : hex(0x7f8f4a);
    }
    return [0, 0, 0, 0];
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestMipmapLinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  return { tex, canvas: cv };
}

export function tileUV(idx) {
  const u = (idx % ATLAS_COLS) / ATLAS_COLS, v = Math.floor(idx / ATLAS_COLS) / ATLAS_ROWS;
  const du = 1 / ATLAS_COLS, dv = 1 / ATLAS_ROWS;
  // CanvasTexture は flipY=true なので v を反転
  return [u, 1 - v - dv, u + du, 1 - v];
}

// 手で持つアイコン用：タイルの小さな画像を作る
export function tileIcon(canvas, idx) {
  const c = document.createElement('canvas'); c.width = c.height = TILE;
  c.getContext('2d').drawImage(canvas, (idx % ATLAS_COLS) * TILE, Math.floor(idx / ATLAS_COLS) * TILE, TILE, TILE, 0, 0, TILE, TILE);
  return c.toDataURL();
}
