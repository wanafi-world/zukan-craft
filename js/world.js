// ワールド：チャンク（16×16×64）ごとに地形を作り、見た目のメッシュを組み立てる
import * as THREE from '../lib/three.module.min.js';
import { B, BLOCKS, tileUV } from './blocks.js?v=20261210-1049';
import { makeNoise, hash2 } from './noise.js?v=20261210-1049';

export const CS = 16;      // チャンクの横幅
export const CH = 64;      // 高さ
export const WATER_LV = 22; // 水面の高さ

const key = (cx, cz) => cx + ',' + cz;

export class World {
  constructor(seed, scene, atlasTex) {
    this.seed = seed;
    this.noise = makeNoise(seed);
    this.noise2 = makeNoise(seed * 31 + 7);
    this.chunks = new Map();     // key -> { data: Uint8Array, mesh... }
    this.edits = new Map();      // "x,y,z" -> id（プレイヤーが変えたブロック）
    this.scene = scene;
    this.dirty = new Set();
    this.mats = {
      solid: new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, alphaTest: 0.5 }),
      plant: new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide }),
      water: new THREE.MeshBasicMaterial({ map: atlasTex, vertexColors: true, transparent: true, opacity: 0.75, depthWrite: false }),
    };
  }

  // ---------- 地形の形 ----------
  column(x, z) {
    const { fbm } = this.noise;
    const n2 = this.noise2;
    let h = 25 + fbm(x / 140, z / 140, 4) * 11 + fbm(x / 35, z / 35, 2) * 2.5;
    const hill = fbm(x / 260 + 50, z / 260 + 50, 3);
    if (hill > 0.25) h += (hill - 0.25) * 40;     // ところどころ小高い丘
    let surface = B.GRASS, paddy = false, river = false;
    // 小川：細い帯
    const rv = Math.abs(n2.fbm(x / 180, z / 180, 3));
    if (rv < 0.025 && h < 34) { river = true; h = Math.min(h, WATER_LV - 1 - (0.025 - rv) * 40); }
    // 田んぼ：平らで低い所
    const pm = n2.fbm(x / 70 + 100, z / 70 + 100, 2);
    if (!river && pm > 0.22 && h < 28 && h > WATER_LV - 2) {
      paddy = true;
      const inner = pm > 0.25 && (Math.floor(x) % 12 !== 0) && (Math.floor(z) % 9 !== 0);
      h = inner ? WATER_LV - 1 : WATER_LV;       // 中は泥と浅い水、ふちは畦
      surface = inner ? B.MUD : B.GRASS;
    }
    h = Math.floor(h);
    const forest = fbm(x / 90 + 300, z / 90 + 300, 3);
    if (!paddy && !river && forest > 0.08 && h >= WATER_LV) surface = B.HUMUS;
    if (!paddy && h < WATER_LV) surface = river ? B.GRAVEL : B.SAND;
    if (!paddy && h >= WATER_LV && h <= WATER_LV && !river && fbm(x / 20, z / 20, 1) > 0.3) surface = B.SAND;
    if (h > 44) surface = B.STONE;
    return { h, surface, paddy, river, forest };
  }

  treeAt(x, z) {
    const c = this.column(x, z);
    if (c.surface !== B.HUMUS && c.surface !== B.GRASS) return 0;
    const dens = c.surface === B.HUMUS ? 0.035 : 0.003;
    if (hash2(x, z, this.seed) > dens) return 0;
    return 5 + Math.floor(hash2(x, z, this.seed + 1) * 3); // 幹の高さ
  }

  generate(cx, cz) {
    const d = new Uint8Array(CS * CS * CH);
    const idx = (x, y, z) => x + z * CS + y * CS * CS;
    const x0 = cx * CS, z0 = cz * CS;
    for (let lx = 0; lx < CS; lx++) for (let lz = 0; lz < CS; lz++) {
      const wx = x0 + lx, wz = z0 + lz;
      const c = this.column(wx, wz);
      for (let y = 0; y <= c.h && y < CH; y++) {
        let id = B.STONE;
        if (y === c.h) id = c.surface;
        else if (y > c.h - 4) id = (c.surface === B.SAND || c.surface === B.GRAVEL) ? B.SAND : (c.surface === B.MUD ? B.CLAY : B.DIRT);
        if (y === 0) id = B.STONE;
        d[idx(lx, y, lz)] = id;
      }
      for (let y = c.h + 1; y <= WATER_LV - (c.paddy ? 0 : 0) && y < CH; y++) if (c.h < WATER_LV) d[idx(lx, y, lz)] = B.WATER;
      // 足もとの草花
      if (c.h >= WATER_LV && c.h + 1 < CH && (c.surface === B.GRASS || c.surface === B.HUMUS)) {
        const r = hash2(wx, wz, this.seed + 5);
        if (c.surface === B.GRASS) {
          if (r < 0.18) d[idx(lx, c.h + 1, lz)] = B.TALLGRASS;
          else if (r < 0.2) d[idx(lx, c.h + 1, lz)] = B.TANPOPO;
          else if (r < 0.215) d[idx(lx, c.h + 1, lz)] = B.SUSUKI;
        } else if (r < 0.05) d[idx(lx, c.h + 1, lz)] = B.TALLGRASS;
      }
    }
    // 木（となりのチャンクの木の葉もここに書く）
    for (let wx = x0 - 3; wx < x0 + CS + 3; wx++) for (let wz = z0 - 3; wz < z0 + CS + 3; wz++) {
      const th = this.treeAt(wx, wz);
      if (!th) continue;
      const base = this.column(wx, wz).h + 1;
      const put = (x, y, z, id, onlyAir) => {
        const lx = x - x0, lz = z - z0;
        if (lx < 0 || lz < 0 || lx >= CS || lz >= CS || y < 0 || y >= CH) return;
        const i = idx(lx, y, lz);
        if (onlyAir && d[i] !== B.AIR && d[i] !== B.TALLGRASS) return;
        d[i] = id;
      };
      const top = base + th;
      for (let dy = -2; dy <= 1; dy++) {
        const rad = dy >= 0 ? 1.6 : 2.6;
        for (let dx = -3; dx <= 3; dx++) for (let dz = -3; dz <= 3; dz++) {
          if (dx * dx + dz * dz > rad * rad) continue;
          if (hash2(wx + dx * 13, wz + dz * 7 + dy * 31, this.seed + 9) < 0.12) continue; // ところどころ抜く
          put(wx + dx, top + dy, wz + dz, B.LEAVES, true);
        }
      }
      for (let y = base; y < top; y++) put(wx, y, wz, B.LOG, false);
      put(wx, base - 1, wz, B.DIRT, false);
    }
    // プレイヤーが変えたブロック
    for (const [k, id] of this.edits) {
      const [x, y, z] = k.split(',').map(Number);
      const lx = x - x0, lz = z - z0;
      if (lx >= 0 && lz >= 0 && lx < CS && lz < CS && y >= 0 && y < CH) d[idx(lx, y, lz)] = id;
    }
    return d;
  }

  // ---------- 読み書き ----------
  get(x, y, z) {
    if (y < 0) return B.STONE;
    if (y >= CH) return B.AIR;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    const ch = this.chunks.get(key(cx, cz));
    if (!ch) return B.AIR;
    const lx = x - cx * CS, lz = z - cz * CS;
    return ch.data[lx + lz * CS + y * CS * CS];
  }

  set(x, y, z, id, remote = false) {
    if (y < 1 || y >= CH) return false;
    const k = x + ',' + y + ',' + z;
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    const ch = this.chunks.get(key(cx, cz));
    if (remote) this.edits.set(k, id);
    if (!ch) return false;
    const lx = x - cx * CS, lz = z - cz * CS;
    if (ch.data[lx + lz * CS + y * CS * CS] === id && remote) return true;
    ch.data[lx + lz * CS + y * CS * CS] = id;
    this.edits.set(k, id);
    if (!remote && this.onEdit) this.onEdit(k, id);
    this.dirty.add(key(cx, cz));
    if (lx === 0) this.dirty.add(key(cx - 1, cz));
    if (lx === CS - 1) this.dirty.add(key(cx + 1, cz));
    if (lz === 0) this.dirty.add(key(cx, cz - 1));
    if (lz === CS - 1) this.dirty.add(key(cx, cz + 1));
    // 足場がなくなった草花は消す
    if (y + 1 < CH) {
      const above = this.get(x, y + 1, z);
      if (BLOCKS[above]?.cross && (id === B.AIR || BLOCKS[id]?.cross)) this.set(x, y + 1, z, B.AIR, remote);
    }
    return true;
  }

  surfaceY(x, z) {
    for (let y = CH - 1; y > 0; y--) { const b = this.get(x, y, z); if (BLOCKS[b]?.solid) return y + 1; }
    return CH;
  }

  // ---------- まわりのチャンクを読みこむ ----------
  update(px, pz, radius, budget = 2) {
    const pcx = Math.floor(px / CS), pcz = Math.floor(pz / CS);
    const want = [];
    for (let dx = -radius - 1; dx <= radius + 1; dx++) for (let dz = -radius - 1; dz <= radius + 1; dz++) {
      if (dx * dx + dz * dz > (radius + 1.5) ** 2) continue;
      want.push([pcx + dx, pcz + dz, dx * dx + dz * dz]);
    }
    want.sort((a, b) => a[2] - b[2]);
    // データ（見た目なし）は1つ外側まで先に作る
    let gen = 0;
    for (const [cx, cz] of want) {
      const k = key(cx, cz);
      if (!this.chunks.has(k)) {
        this.chunks.set(k, { cx, cz, data: this.generate(cx, cz), meshes: null });
        for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const nk = key(cx + ax, cz + az); if (this.chunks.get(nk)?.meshes) this.dirty.add(nk); }
        if (++gen >= budget * 2) break;
      }
    }
    // 見た目を作る
    let built = 0;
    for (const k of [...this.dirty]) {
      const ch = this.chunks.get(k);
      this.dirty.delete(k);
      if (ch && ch.meshes) { this.buildMesh(ch); built++; }
    }
    for (const [cx, cz, d2] of want) {
      if (d2 > (radius + 0.5) ** 2) continue;
      const ch = this.chunks.get(key(cx, cz));
      if (!ch || ch.meshes) continue;
      let ok = true;
      for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (!this.chunks.has(key(cx + ax, cz + az))) ok = false;
      if (!ok) continue;
      this.buildMesh(ch);
      if (++built >= budget) break;
    }
    // 遠いチャンクを片づける
    for (const [k, ch] of this.chunks) {
      const dx = ch.cx - pcx, dz = ch.cz - pcz;
      if (dx * dx + dz * dz > (radius + 4) ** 2) {
        this.disposeMesh(ch);
        this.chunks.delete(k);
      }
    }
  }

  disposeMesh(ch) {
    if (!ch.meshes) return;
    for (const m of ch.meshes) { this.scene.remove(m); m.geometry.dispose(); }
    ch.meshes = null;
  }

  // ---------- メッシュづくり（見えている面だけ、角は少し暗く） ----------
  buildMesh(ch) {
    this.disposeMesh(ch);
    const bufs = { solid: newBuf(), plant: newBuf(), water: newBuf() };
    const x0 = ch.cx * CS, z0 = ch.cz * CS;
    const get = (x, y, z) => this.get(x, y, z);
    const opaque = id => { const b = BLOCKS[id]; return !!(b && b.solid && !b.cutout); };
    for (let y = 0; y < CH; y++) for (let lz = 0; lz < CS; lz++) for (let lx = 0; lx < CS; lx++) {
      const id = ch.data[lx + lz * CS + y * CS * CS];
      if (!id) continue;
      const bd = BLOCKS[id]; if (!bd) continue;
      const x = x0 + lx, z = z0 + lz;
      if (bd.cross) { addCross(bufs.plant, x, y, z, bd.tiles[0], hash2(x, z, 3)); continue; }
      const isWater = !!bd.liquid;
      for (const f of FACES) {
        const nid = get(x + f.n[0], y + f.n[1], z + f.n[2]);
        if (isWater) { if (nid === B.WATER || (BLOCKS[nid]?.solid)) continue; }
        else if (opaque(nid) || (nid === id && bd.cutout)) continue;
        const tile = f.n[1] > 0 ? bd.tiles[0] : f.n[1] < 0 ? bd.tiles[2] : bd.tiles[1];
        const buf = isWater ? bufs.water : bufs.solid;
        addFace(buf, x, y, z, f, tile, isWater ? null : (dx, dy, dz) => opaque(get(x + dx, y + dy, z + dz)), isWater && f.n[1] > 0 ? 0.12 : 0, isWater);
      }
    }
    ch.meshes = [];
    for (const [name, b] of Object.entries(bufs)) {
      if (!b.pos.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(b.uv, 2));
      g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
      g.setIndex(b.idx);
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, this.mats[name]);
      if (name === 'water') m.renderOrder = 2;
      this.scene.add(m);
      ch.meshes.push(m);
    }
  }
}

function newBuf() { return { pos: [], uv: [], col: [], idx: [] }; }

// 面ごとの向きと明るさ
const FACES = [
  { n: [0, 1, 0], shade: 1.0, v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 0.5, v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [1, 0, 0], shade: 0.8, v: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { n: [-1, 0, 0], shade: 0.8, v: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { n: [0, 0, 1], shade: 0.9, v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 0.7, v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

function addFace(buf, x, y, z, f, tile, occ, drop, isWater) {
  const [u0, v0, u1, v1] = tileUV(tile);
  const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
  const base = buf.pos.length / 3;
  const ao = [];
  for (let i = 0; i < 4; i++) {
    const [vx, vy, vz] = f.v[i];
    buf.pos.push(x + vx, y + vy - (vy === 1 ? drop : 0), z + vz);
    buf.uv.push(uvs[i][0], uvs[i][1]);
    let a = 1;
    if (occ) {
      // 頂点のまわり3つのブロックで角の暗さを決める
      const sx = vx ? 1 : -1, sy = vy ? 1 : -1, sz = vz ? 1 : -1;
      let s1, s2, c;
      if (f.n[1]) { s1 = occ(sx, f.n[1], 0); s2 = occ(0, f.n[1], sz); c = occ(sx, f.n[1], sz); }
      else if (f.n[0]) { s1 = occ(f.n[0], sy, 0); s2 = occ(f.n[0], 0, sz); c = occ(f.n[0], sy, sz); }
      else { s1 = occ(sx, 0, f.n[2]); s2 = occ(0, sy, f.n[2]); c = occ(sx, sy, f.n[2]); }
      const lvl = (s1 && s2) ? 0 : 3 - (s1 + s2 + c);
      a = [0.55, 0.7, 0.85, 1][lvl];
    }
    ao.push(a);
    const s = f.shade * a;
    buf.col.push(s, s, s);
  }
  // 暗い角の向きで三角形の分け方を変える（すじが出ないように）
  if (ao[0] + ao[2] < ao[1] + ao[3]) buf.idx.push(base + 1, base + 2, base + 3, base + 1, base + 3, base);
  else buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function addCross(buf, x, y, z, tile, r) {
  const [u0, v0, u1, v1] = tileUV(tile);
  const ox = 0.5 + (r - 0.5) * 0.3, oz = 0.5 + ((r * 7) % 1 - 0.5) * 0.3;
  const quads = [[[-0.45, -0.45], [0.45, 0.45]], [[-0.45, 0.45], [0.45, -0.45]]];
  for (const [[ax, az], [bx, bz]] of quads) {
    const base = buf.pos.length / 3;
    buf.pos.push(x + ox + ax, y, z + oz + az, x + ox + bx, y, z + oz + bz, x + ox + bx, y + 1, z + oz + bz, x + ox + ax, y + 1, z + oz + az);
    buf.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    for (let i = 0; i < 4; i++) { const s = i < 2 ? 0.75 : 1; buf.col.push(s, s, s); }
    buf.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}
