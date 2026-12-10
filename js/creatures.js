// 生き物の3Dモデル。単位はミリメートルで作り、最後に 0.001 倍して実寸（メートル）にする。
// 前は +Z、上は +Y。どの種も「部品を組み立てる関数」と「動き（animate）」を持つ。
import * as THREE from '../lib/three.module.min.js';

const MM = 0.001;

// ---------- 形づくりの道具 ----------
// 太さが変わる管（脚・触角・角に使う）
function taperTube(points, r0, r1, mat, seg = 16, radial = 8, rFn) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)));
  const g = new THREE.TubeGeometry(curve, seg, 1, radial, false);
  const pos = g.attributes.position;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const c = curve.getPointAt(t);
    const r = rFn ? rFn(t) : r0 + (r1 - r0) * t;
    for (let j = 0; j <= radial; j++) {
      const k = i * (radial + 1) + j;
      const v = new THREE.Vector3().fromBufferAttribute(pos, k).sub(c).multiplyScalar(r).add(c);
      pos.setXYZ(k, v.x, v.y, v.z);
    }
  }
  g.computeVertexNormals();
  // 先端をふさぐ小さな球
  const grp = new THREE.Group();
  grp.add(new THREE.Mesh(g, mat));
  const endR = rFn ? rFn(1) : r1;
  const cap = new THREE.Mesh(new THREE.SphereGeometry(endR, 8, 6), mat); cap.position.copy(curve.getPointAt(1)); grp.add(cap);
  return grp;
}
// 楕円体
function ellipsoid(rx, ry, rz, mat, wseg = 24, hseg = 16) {
  const m = new THREE.Mesh(new THREE.SphereGeometry(1, wseg, hseg), mat);
  m.scale.set(rx, ry, rz); return m;
}
// 回転体（体の節）。profile は [半径, 前後位置] の並び。Z 方向に伸ばす
function lathe(profile, mat, seg = 24) {
  const g = new THREE.LatheGeometry(profile.map(([r, z]) => new THREE.Vector2(Math.max(r, 0.0001), z)), seg);
  g.rotateX(Math.PI / 2); // Y 軸 → Z 軸
  g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}
// キャンバスに描いてテクスチャにする
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return t;
}
function noiseFill(ctx, w, h, alpha, rgb, n = 4000, size = 1.5) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgba(${rgb},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

// ---------- モンシロチョウ ----------
// 翅の輪郭（x：体から外へ, z：前が＋）。前翅長 約25mm
const FORE = [[0.4, 1.2], [6, 3.8], [13, 5.0], [19, 4.6], [22.8, 3.0], [24.4, 0.6], [24.2, -2.6], [22.6, -6.6], [20, -10], [17, -12.4], [12, -11], [6.5, -7.2], [2, -2.8], [0.4, -0.6]];
const HIND = [[0.4, -0.4], [5.5, -1.0], [10.5, -2.8], [14.6, -6.0], [16.4, -9.8], [15.8, -13.8], [13, -17.2], [9, -19], [5, -18], [2.4, -13], [0.9, -6.5]];
const WU = [0, 26], WV = [-24, 8]; // 翅の絵の範囲（mm）
function wingShape(pts) {
  const s = new THREE.Shape();
  // 点をなめらかにつなぐ
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, z, 0)), true, 'centripetal');
  const sm = curve.getPoints(80);
  s.moveTo(sm[0].x, sm[0].y); for (const p of sm.slice(1)) s.lineTo(p.x, p.y);
  const g = new THREE.ShapeGeometry(s, 1);
  const pos = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    uv.setXY(i, (pos.getX(i) - WU[0]) / (WU[1] - WU[0]), (pos.getY(i) - WV[0]) / (WV[1] - WV[0]));
  }
  // 平面を XZ に寝かせる（上面が +Y、翅の前が +Z になるように）
  g.rotateX(-Math.PI / 2);
  g.scale(1, 1, -1);
  const ix = g.index.array; for (let i = 0; i < ix.length; i += 3) { const t = ix[i + 1]; ix[i + 1] = ix[i + 2]; ix[i + 2] = t; }
  // 少しだけ反りをつける（本物の翅は平らではない）
  for (let i = 0; i < pos.count; i++) { const x = pos.getX(i); pos.setY(i, 0.004 * x * x); } // ほんの少しだけ反る
  g.computeVertexNormals();
  return g;
}
const toPx = (x, z, w, h) => [(x - WU[0]) / (WU[1] - WU[0]) * w, h - (z - WV[0]) / (WV[1] - WV[0]) * h];
function pathPts(ctx, pts, w, h, keep) {
  const curve = new THREE.CatmullRomCurve3(pts.map(([x, z]) => new THREE.Vector3(x, z, 0)), true, 'centripetal');
  const sm = curve.getPoints(80);
  if (!keep) ctx.beginPath(); sm.forEach((p, i) => { const [px, py] = toPx(p.x, p.y, w, h); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.closePath();
}
// 表（オスは前翅の黒い紋が1つ、メスは2つ）
function pierisTexture(underside, female) {
  return canvasTex(1024, 1260, (ctx, w, h) => {
    const P = (x, z) => toPx(x, z, w, h);
    const fill = (pts, col) => { pathPts(ctx, pts, w, h); ctx.fillStyle = col; ctx.fill(); };
    // 地の色
    fill(HIND, underside ? '#eee9b8' : '#f5f4ee');
    fill(FORE, underside ? '#f3f1e2' : '#f7f6f1');
    ctx.save(); pathPts(ctx, FORE, w, h); pathPts(ctx, HIND, w, h, true); ctx.clip();
    // 付け根の灰色の鱗粉
    const [rx, ry] = P(0, -1);
    let g = ctx.createRadialGradient(rx, ry, 0, rx, ry, w * (underside ? 0.25 : 0.33));
    g.addColorStop(0, underside ? 'rgba(90,95,70,.55)' : 'rgba(70,72,72,.8)'); g.addColorStop(1, 'rgba(70,72,72,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
    // 翅脈（付け根から放射状に、細く）
    ctx.strokeStyle = underside ? 'rgba(120,120,80,.35)' : 'rgba(140,140,130,.35)'; ctx.lineWidth = 2.2;
    const veinsF = [[[1, 1.5], [12, 4.4], [21, 3.6]], [[1.5, 1], [12, 2.6], [24, 0]], [[2, 0], [13, 0.2], [24, -3]], [[2, -0.5], [13, -2.2], [22.5, -6.8]], [[2, -1], [12, -4.2], [19.8, -10]], [[2, -1], [10, -6], [16.5, -12.2]]];
    const veinsH = [[[1.5, -1], [9, -3.5], [16, -9.5]], [[1.5, -2], [9, -7], [15.6, -13.6]], [[1.5, -3], [8, -10.5], [12.8, -17]], [[1.5, -4], [5, -12.5], [8.5, -18.8]], [[1.2, -5], [3, -12], [4.6, -17.8]]];
    for (const v of [...veinsF, ...veinsH]) {
      ctx.beginPath(); v.forEach(([x, z], i) => { const [px, py] = P(x, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke();
    }
    // 前翅の先の黒っぽい部分（表）／黄色っぽい部分（裏）：翅の先のふちに沿った帯
    ctx.save(); pathPts(ctx, FORE, w, h); ctx.clip();
    ctx.filter = 'blur(10px)';
    ctx.fillStyle = underside ? 'rgba(222,210,110,.85)' : 'rgba(58,58,62,.92)';
    ctx.beginPath();
    [[16.5, 6.5], [21.5, 5.6], [25.5, 1.5], [25, -4.5], [22.6, -7.6], [21.6, -3.8], [20.2, 1.0], [16.2, 4.0]].forEach(([x, z], i) => { const [px, py] = P(x, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); });
    ctx.closePath(); ctx.fill();
    // 前のふち（前縁）の細い灰色
    ctx.filter = 'blur(4px)'; ctx.strokeStyle = underside ? 'rgba(200,190,100,.6)' : 'rgba(90,90,92,.7)'; ctx.lineWidth = 10;
    ctx.beginPath(); [[1, 3.4], [8, 6.2], [16, 6.4]].forEach(([x, z], i) => { const [px, py] = P(x, z); i ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }); ctx.stroke();
    ctx.filter = 'none';
    ctx.restore();
    // 黒い紋（前翅の中ほど。直径 約3mm）
    const spot = (x, z, r, a) => { const [px, py] = P(x, z); ctx.save(); ctx.filter = 'blur(5px)'; ctx.fillStyle = `rgba(32,32,35,${a})`; ctx.beginPath(); ctx.ellipse(px, py, r, r * 0.8, 0.5, 0, 7); ctx.fill(); ctx.restore(); };
    spot(14.8, -4.0, 50, underside ? 0.6 : 0.95);
    if (female || underside) spot(13.4, -8.6, 42, underside ? 0.55 : 0.95);
    if (!underside) spot(11.5, -3.4, 32, 0.85); // 後翅の前のふちの紋（前翅に隠れる所）
    // 鱗粉のざらつき
    noiseFill(ctx, w, h, 0.08, '120,120,110', 30000, 2);
    ctx.restore();
    // 縁の細い線
    ctx.strokeStyle = underside ? 'rgba(170,160,90,.6)' : 'rgba(150,150,140,.6)'; ctx.lineWidth = 2;
    pathPts(ctx, FORE, w, h); ctx.stroke(); pathPts(ctx, HIND, w, h); ctx.stroke();
  });
}

export function makePieris(opts = {}) {
  const female = !!opts.female;
  const root = new THREE.Group();
  const model = new THREE.Group(); model.scale.setScalar(MM); root.add(model);
  const topTex = pierisTexture(false, female), botTex = pierisTexture(true, female);
  const wingTop = new THREE.MeshStandardMaterial({ map: topTex, roughness: 0.85, side: THREE.FrontSide, alphaTest: 0.5 });
  const wingBot = new THREE.MeshStandardMaterial({ map: botTex, roughness: 0.85, side: THREE.BackSide, alphaTest: 0.5 });
  const furTex = canvasTex(128, 128, (c, w, h) => { c.fillStyle = '#9a9c98'; c.fillRect(0, 0, w, h); noiseFill(c, w, h, 0.6, '235,235,228', 3000, 2); noiseFill(c, w, h, 0.5, '50,52,52', 1500, 2); });
  const fur = new THREE.MeshStandardMaterial({ map: furTex, roughness: 1 });
  const abdTex = canvasTex(128, 128, (c, w, h) => { const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, '#e9e8e0'); g.addColorStop(0.5, '#5a5c58'); g.addColorStop(1, '#e9e8e0'); c.fillStyle = g; c.fillRect(0, 0, w, h); noiseFill(c, w, h, 0.4, '240,240,235', 2000, 2); for (let i = 0; i < 7; i++) { c.fillStyle = 'rgba(40,40,40,.25)'; c.fillRect(0, i * h / 7, w, 2); } });
  const abd = new THREE.MeshStandardMaterial({ map: abdTex, roughness: 0.9 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x2a2c2a, roughness: 0.6 });
  const eyeM = new THREE.MeshStandardMaterial({ color: 0x5f6a4a, roughness: 0.25, metalness: 0.1 });
  const legM = new THREE.MeshStandardMaterial({ color: 0xcfcfc6, roughness: 0.8 });
  const antM = new THREE.MeshStandardMaterial({ color: 0x3a3a38, roughness: 0.7 });
  const antTip = new THREE.MeshStandardMaterial({ color: 0xd9c58a, roughness: 0.7 });

  const body = new THREE.Group(); model.add(body);
  // 胸（毛でふさふさ）
  const thorax = ellipsoid(1.9, 1.9, 3.2, fur); thorax.position.set(0, 0, 1.2); body.add(thorax);
  // 腹（節のある細長い形）
  const abdomen = lathe([[0.01, 0], [1.25, -0.6], [1.45, -3], [1.35, -7], [1.0, -11], [0.5, -13.2], [0.05, -13.8]], abd);
  abdomen.position.set(0, -0.2, -1.6); abdomen.rotation.x = 0.05; body.add(abdomen);
  // 頭と複眼
  const head = ellipsoid(1.35, 1.3, 1.2, fur); head.position.set(0, 0.2, 4.6); body.add(head);
  for (const s of [-1, 1]) { const e = ellipsoid(1.0, 1.15, 1.05, eyeM); e.position.set(s * 1.05, 0.35, 4.9); body.add(e); }
  // 口（ゼンマイのように巻いた口吻）
  const curl = []; for (let i = 0; i <= 24; i++) { const a = i / 24 * Math.PI * 3.2, r = 1.1 * (1 - i / 30); curl.push([0, -0.8 - r * Math.sin(a), 5.6 + r * Math.cos(a) - 0.6]); }
  body.add(taperTube(curl, 0.18, 0.1, dark, 40, 6));
  // 触角（先がふくらむ）
  for (const s of [-1, 1]) {
    const pts = [[s * 0.5, 1.2, 5.2], [s * 2.2, 4.2, 9.5], [s * 3.6, 6.4, 13.2]];
    const ant = taperTube(pts, 0.14, 0.12, antM, 20, 6); body.add(ant);
    const club = ellipsoid(0.38, 0.38, 0.9, antM); club.position.set(s * 3.75, 6.6, 13.6); club.lookAt(s * 6, 9.9, 19); body.add(club);
    const tip = ellipsoid(0.3, 0.3, 0.3, antTip); tip.position.set(s * 3.9, 6.8, 14.3); body.add(tip);
  }
  // 脚（6本、細い）
  const legs = [];
  for (const [z, len] of [[2.6, 1.0], [1.4, 1.1], [0.2, 1.2]]) for (const s of [-1, 1]) {
    const pts = [[s * 0.8, -1.2, z], [s * 3.2 * len, -1.4, z + 0.6], [s * 4.4 * len, -4.6, z + 1.5 - (z < 1 ? 2.5 : 0)], [s * 5.0 * len, -6.0, z + 2.2 - (z < 1 ? 3.5 : 0)]];
    const l = taperTube(pts, 0.22, 0.09, legM, 16, 6); body.add(l); legs.push(l);
  }
  // 翅（右と、鏡に映した左）
  const foreG = wingShape(FORE), hindG = wingShape(HIND);
  const wings = [];
  for (const s of [1, -1]) {
    const w = new THREE.Group(); w.position.set(0.7 * s, 1.0, 2.2); w.scale.x = s;
    const fT = new THREE.Mesh(foreG, wingTop), fB = new THREE.Mesh(foreG, wingBot);
    const hT = new THREE.Mesh(hindG, wingTop), hB = new THREE.Mesh(hindG, wingBot);
    hT.position.y = hB.position.y = -0.06; hT.position.z = hB.position.z = -1.2;
    w.add(fT, fB, hT, hB); w.userData.side = s; body.add(w); wings.push(w);
  }
  root.userData = { kind: 'butterfly', wings, body, legs, t: Math.random() * 10, perched: !!opts.perched };
  root.userData.animate = (dt) => {
    const u = root.userData; u.t += dt;
    if (u.perched) {
      // とまっている時は翅を閉じて、ときどき少しだけ開く
      const open = 0.15 + 0.25 * Math.max(0, Math.sin(u.t * 0.9)) ** 6;
      for (const w of wings) w.rotation.z = w.userData.side * (Math.PI / 2 - open);
    } else {
      const a = Math.sin(u.t * Math.PI * 2 * 9); // 1秒に約9回はばたく
      for (const w of wings) w.rotation.z = w.userData.side * (0.15 + a * 0.95);
      body.position.y = -Math.cos(u.t * Math.PI * 2 * 9) * 1.2;
    }
  };
  return root;
}

// ---------- ヤマトカブトムシ（オス） ----------
export function makeKabuto(opts = {}) {
  const root = new THREE.Group();
  const model = new THREE.Group(); model.scale.setScalar(MM); root.add(model);
  // つやのある赤黒い色
  const shellTex = canvasTex(256, 256, (c, w, h) => {
    c.fillStyle = '#3b1a12'; c.fillRect(0, 0, w, h);
    const g = c.createLinearGradient(0, 0, w, 0); g.addColorStop(0, 'rgba(20,8,6,.7)'); g.addColorStop(0.5, 'rgba(90,40,25,.25)'); g.addColorStop(1, 'rgba(20,8,6,.7)');
    c.fillStyle = g; c.fillRect(0, 0, w, h);
    noiseFill(c, w, h, 0.25, '15,6,4', 6000, 1.5);
    // 上ばねのすじ（ごく浅い点刻の列）
    for (let x = 20; x < w; x += 22) { c.fillStyle = 'rgba(15,6,4,.25)'; c.fillRect(x, 0, 1.5, h); }
  });
  const shell = new THREE.MeshStandardMaterial({ map: shellTex, roughness: 0.28, metalness: 0.05, color: 0xffffff });
  const pron = new THREE.MeshStandardMaterial({ color: 0x24100b, roughness: 0.22, metalness: 0.05 });
  const black = new THREE.MeshStandardMaterial({ color: 0x150a07, roughness: 0.4 });
  const leg = new THREE.MeshStandardMaterial({ color: 0x1a0d09, roughness: 0.35 });
  const hair = new THREE.MeshStandardMaterial({ color: 0xa86a2a, roughness: 1 });

  const body = new THREE.Group(); model.add(body); body.position.y = 11;
  // 上ばね（左右2枚。真ん中にすき間の線）
  for (const s of [-1, 1]) {
    const g = new THREE.SphereGeometry(1, 32, 20, s > 0 ? 0 : Math.PI, Math.PI, 0, Math.PI * 0.55);
    const m = new THREE.Mesh(g, shell); m.scale.set(12.5, 11, 16.5); m.rotation.y = s > 0 ? -Math.PI / 2 : -Math.PI / 2;
    m.position.set(s * 0.15, -1.5, -8.5); body.add(m);
  }
  // 上ばねの下（腹）
  const belly = ellipsoid(11.5, 5.5, 16, black); belly.position.set(0, -3, -8.5); body.add(belly);
  // 前胸（丸くもり上がり、短い角がある）
  const pr = ellipsoid(11.5, 8.5, 7.5, pron); pr.position.set(0, 0.5, 9.5); body.add(pr);
  body.add(taperTube([[0, 7.5, 12], [0, 9.6, 15.5], [0, 10.4, 19.5]], 2.2, 0.9, pron, 12, 10));
  for (const s of [-1, 1]) body.add(taperTube([[0, 10.3, 19.2], [s * 1.6, 10.8, 21.6]], 0.9, 0.55, pron, 6, 8));
  // 頭
  const head = ellipsoid(5.5, 4, 4.5, black); head.position.set(0, -2.5, 17.5); body.add(head);
  // 頭の長い角（先が2回ふた又にわかれる）
  const hornR = t => 3.2 - 2.0 * t;
  body.add(taperTube([[0, -1.5, 19], [0, 0.5, 26], [0, 5, 33], [0, 12, 37.5], [0, 19, 38.5]], 0, 0, black, 30, 12, hornR));
  for (const s of [-1, 1]) {
    body.add(taperTube([[0, 19, 38.5], [s * 2.6, 22.4, 38.6], [s * 3.6, 24.8, 37.8]], 1.2, 0.8, black, 10, 8));
    body.add(taperTube([[s * 3.6, 24.8, 37.8], [s * 5.4, 26.6, 36.6]], 0.8, 0.45, black, 6, 6));
    body.add(taperTube([[s * 3.6, 24.8, 37.8], [s * 3.2, 27.6, 39.6]], 0.75, 0.4, black, 6, 6));
  }
  // 口のまわりのオレンジ色の毛
  const brush = ellipsoid(2.2, 1.0, 1.5, hair); brush.position.set(0, -6, 20.5); body.add(brush);
  // 触角（先がくし形）
  for (const s of [-1, 1]) {
    body.add(taperTube([[s * 3.5, -3.5, 19.5], [s * 5.5, -3.2, 21.5], [s * 6.5, -2.6, 22.4]], 0.35, 0.3, leg, 6, 6));
    for (let i = 0; i < 3; i++) { const f = ellipsoid(0.25, 0.9, 0.6, hair); f.position.set(s * (6.6 + i * 0.3), -2.4, 22.6 + i * 0.25); body.add(f); }
  }
  // 脚：もも（腿節）・すね（脛節、とげつき）・あし先（ふ節5つ＋つめ2本）
  const legs = [];
  const legDefs = [
    { base: [7, -5, 11], femur: [16, -7, 18], tibia: [22, -11, 26], tars: [26, -11, 36], teeth: 3 },
    { base: [9, -6, -1], femur: [19, -4, 2], tibia: [24, -11, -3], tars: [30, -11, -9], teeth: 2 },
    { base: [8, -6, -8], femur: [17, -4, -16], tibia: [21, -11, -26], tars: [26, -11, -36], teeth: 2 },
  ];
  for (const d of legDefs) for (const s of [-1, 1]) {
    const L = new THREE.Group();
    const p = a => [a[0] * s, a[1], a[2]];
    L.add(taperTube([p(d.base), p(d.femur)], 2.0, 1.5, leg, 6, 8));
    L.add(taperTube([p(d.femur), p(d.tibia)], 1.3, 1.6, leg, 6, 8));
    // すねの外側のとげ
    for (let i = 1; i <= d.teeth; i++) {
      const t = 0.35 + i * 0.2, a = new THREE.Vector3(...p(d.femur)), b = new THREE.Vector3(...p(d.tibia));
      const q = a.clone().lerp(b, t);
      L.add(taperTube([[q.x, q.y, q.z], [q.x + s * 2.2, q.y + 0.3, q.z + 0.8]], 0.7, 0.15, leg, 3, 6));
    }
    // ふ節（5つの小さな節）
    const a = new THREE.Vector3(...p(d.tibia)), b = new THREE.Vector3(...p(d.tars));
    const segN = 5, segLen = b.distanceTo(a) / segN;
    L.add(taperTube([[a.x, a.y, a.z], [b.x, b.y, b.z]], 0.55, 0.45, leg, 20, 8, t => 0.5 + 0.22 * Math.abs(Math.sin(t * segN * Math.PI))));
    for (const c of [-1, 1]) L.add(taperTube([[b.x, b.y, b.z], [b.x + c * 0.8, b.y - 0.6, b.z + (d.tars[2] > 0 ? 1.5 : -1.5)]], 0.35, 0.1, leg, 3, 5));
    body.add(L); legs.push({ g: L, side: s, idx: legs.length });
  }
  root.userData = { kind: 'beetle', body, legs, t: Math.random() * 10, walk: !!opts.walk };
  root.userData.animate = dt => {
    const u = root.userData; u.t += dt;
    // 3本ずつ交互に動かす（三脚歩行）
    const sp = u.walk ? 3 : 0.4;
    for (const l of legs) {
      const tri = (Math.floor(l.idx / 2) + (l.side > 0 ? 0 : 1)) % 2;
      const ph = u.t * sp * Math.PI * 2 + tri * Math.PI;
      l.g.rotation.y = Math.sin(ph) * (u.walk ? 0.12 : 0.015);
      l.g.position.y = Math.max(0, Math.cos(ph)) * (u.walk ? 1.2 : 0);
    }
    body.position.y = 11 + Math.sin(u.t * 1.3) * 0.15;
  };
  return root;
}

// ---------- ニホンアマガエル ----------
export function makeAmagaeru(opts = {}) {
  const root = new THREE.Group();
  const model = new THREE.Group(); model.scale.setScalar(MM); root.add(model);
  const GREEN = new THREE.Color(0x7cc142), BELLY = new THREE.Color(0xf1efdc), STRIPE = new THREE.Color(0x5b4b2c), DARKG = new THREE.Color(0x5a9a30);
  const skin = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0 });
  const limb = new THREE.MeshStandardMaterial({ color: 0x7cc142, roughness: 0.4 });
  const pad = new THREE.MeshStandardMaterial({ color: 0xd9c79a, roughness: 0.5 });

  // 体：球を「アマガエルの形」に変形する（頭は幅広く短い鼻先、体は洋なし形）
  const g = new THREE.SphereGeometry(1, 96, 64);
  const pos = g.attributes.position;
  const cols = [];
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const zz = z; // -1 後ろ, +1 鼻先
    let wx = 9.2 * (1 - 0.18 * Math.max(0, zz) ** 2) * (1 + 0.08 * Math.max(0, -zz));
    let hy = 6.8 * (1 - 0.25 * Math.max(0, zz) ** 3);
    let lz = 14.5;
    if (y < 0) hy *= 0.8; // おなかは平ら
    if (zz > 0.55) { lz *= 1 - (zz - 0.55) * 0.35; } // 鼻先は短く丸い
    let X = x * wx, Y = y * hy, Z = z * lz;
    // 背中は少し前に下がる
    Y += -Z * 0.06;
    pos.setXYZ(i, X, Y, Z);
    // 色：上は緑、下は白、横に鼻先から目を通る茶色の帯
    let c = GREEN.clone();
    c.lerp(DARKG, Math.max(0, y) * 0.25);
    const side = Math.abs(x);
    const bandY = 0.15 + 0.25 * Math.max(0, zz);  // 帯の高さ（球の座標で）
    // 帯は縁をぼかす（ぎざぎざにならないように）
    const half = 0.1 + 0.05 * Math.max(0, zz);
    const sideK = THREE.MathUtils.smoothstep(side, 0.5, 0.7) * THREE.MathUtils.smoothstep(zz, -0.45, -0.25);
    const bandK = (1 - THREE.MathUtils.smoothstep(Math.abs(y - bandY), half - 0.03, half + 0.03)) * sideK;
    const lineK = (1 - THREE.MathUtils.smoothstep(Math.abs(y - bandY - half - 0.04), 0.01, 0.035)) * sideK;
    c.lerp(new THREE.Color(0xe2ecb8), lineK * 0.5);
    c.lerp(STRIPE, bandK);
    if (y < -0.35) c.lerp(BELLY, Math.min(1, (-0.35 - y) * 4));
    cols.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
  g.computeVertexNormals();
  const torso = new THREE.Mesh(g, skin);
  const body = new THREE.Group(); model.add(body);
  body.position.y = 6.2; body.rotation.x = -0.28; // すわった姿勢で前を上げる
  body.add(torso);
  // 目（金色の虹彩と横長のひとみ）
  const irisTex = canvasTex(256, 128, (c, w, h) => {
    c.fillStyle = '#9a7630'; c.fillRect(0, 0, w, h);
    noiseFill(c, w, h, 0.6, '45,30,8', 4000, 2); noiseFill(c, w, h, 0.35, '220,190,110', 1500, 1.5);
    // 虹彩の細かい網目
    c.strokeStyle = 'rgba(40,25,5,.35)'; c.lineWidth = 1; for (let i = 0; i < 40; i++) { c.beginPath(); c.moveTo(Math.random() * w, Math.random() * h); c.lineTo(Math.random() * w, Math.random() * h); c.stroke(); }
    // ひとみ（横長）：テクスチャの正面（u=0.75 付近）
    c.fillStyle = '#080808'; c.beginPath(); c.ellipse(w * 0.75, h * 0.5, w * 0.115, h * 0.085, 0, 0, 7); c.fill();
    
  });
  const eyeM = new THREE.MeshStandardMaterial({ map: irisTex, roughness: 0.08, metalness: 0.1 });
  const eyes = [];
  for (const s of [-1, 1]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(2.1, 32, 20), eyeM);
    e.position.set(s * 4.9, 3.4, 8.6); e.rotation.y = Math.atan2(-s * 0.8, -0.6); // ひとみを外向き・少し前へ
    body.add(e); eyes.push(e);
    // まぶたのふくらみ（緑）
    // 目のまわりのふくらみ（体と目をなめらかにつなぐ）
    const lid = ellipsoid(2.3, 1.9, 2.6, limb); lid.position.set(s * 4.3, 3.0, 8.0); body.add(lid);
    // 鼓膜（目の後ろの茶色い丸）
    const ty = ellipsoid(0.3, 1.2, 1.2, new THREE.MeshStandardMaterial({ color: 0x4e4026, roughness: 0.5 })); ty.position.set(s * 7.6, 2.6, 4.2); body.add(ty);
    // 鼻の穴
    const nos = ellipsoid(0.35, 0.25, 0.35, new THREE.MeshStandardMaterial({ color: 0x1a1a10 })); nos.position.set(s * 1.8, 2.4, 13.6); body.add(nos);
  }
  // 前あし（細い腕と、指先の吸盤）
  const limbs = [];
  for (const s of [-1, 1]) {
    const arm = new THREE.Group();
    arm.add(taperTube([[s * 6.2, -3, 7], [s * 7.6, -5.8, 7.6], [s * 7.0, -8.4, 10.2]], 1.7, 1.25, limb, 10, 10));
    const fingers = [[-1.2, 1.0], [-0.4, 1.6], [0.5, 1.6], [1.2, 0.9]];
    for (const [fx, fz] of fingers) {
      const tip = [s * (7.0 + fx * 1.3), -9.2, 10.2 + fz * 1.4];
      arm.add(taperTube([[s * 7.0, -8.6, 10.2], tip], 0.5, 0.38, limb, 4, 6));
      const p = ellipsoid(0.75, 0.45, 0.75, pad); p.position.set(...tip); arm.add(p);
    }
    body.add(arm); limbs.push(arm);
    // 後ろあし（折りたたんだもも・すね・長い足先）
    const leg = new THREE.Group();
    // もも：体の横に沿って前へ、ひざは体のわき
    leg.add(taperTube([[s * 5.5, -2.5, -10], [s * 8.8, -4.0, -6], [s * 10.2, -5.0, -1.5]], 2.8, 1.9, limb, 12, 12));
    // すね：ひざから後ろへ折り返す
    leg.add(taperTube([[s * 10.2, -5.0, -1.5], [s * 10.0, -6.8, -8], [s * 8.2, -7.6, -13]], 1.8, 1.2, limb, 12, 10));
    // 足首から前へ
    leg.add(taperTube([[s * 8.2, -7.6, -13], [s * 10.0, -8.9, -7], [s * 11.5, -9.5, -1.5]], 1.1, 0.85, limb, 10, 8));
    for (let k = 0; k < 5; k++) {
      const ang = -0.5 + k * 0.28, len = [3, 4.2, 5.4, 6.2, 4.8][k];
      const tip = [s * (11.5 + Math.sin(ang) * len * s * 0.9 + 0.5), -9.8, -1 + Math.cos(ang) * len];
      leg.add(taperTube([[s * 11.5, -9.6, -1], tip], 0.5, 0.35, limb, 4, 6));
      const p = ellipsoid(0.7, 0.4, 0.7, pad); p.position.set(...tip); leg.add(p);
    }
    body.add(leg); limbs.push(leg);
  }
  // のどぶくろ（オスが鳴く時にふくらむ）
  const throat = ellipsoid(3.4, 1.2, 3.0, new THREE.MeshStandardMaterial({ color: 0xe8e2c0, roughness: 0.4 }));
  throat.position.set(0, -4.0, 9.8); body.add(throat);
  root.userData = { kind: 'frog', body, eyes, throat, t: Math.random() * 10, calling: !!opts.calling };
  root.userData.animate = dt => {
    const u = root.userData; u.t += dt;
    // 息をするたびに、のどが小さく動く
    const br = Math.sin(u.t * 6) * 0.5 + 0.5;
    let s = 0.25 + br * 0.05;
    if (u.calling && (u.t % 3) < 1.2) s = 0.4 + (Math.sin(u.t * 30) * 0.5 + 0.5) * 1.4;
    throat.scale.set(3.4 * Math.max(0.6, s), 1.2 * s, 3.0 * Math.max(0.6, s));
    torso.scale.y = 1 + br * 0.01;
  };
  return root;
}

export const SPECIES = {
  monshiro: { name: 'モンシロチョウ', sci: 'Pieris rapae', make: makePieris },
  kabuto: { name: 'ヤマトカブトムシ', sci: 'Trypoxylus dichotomus septentrionalis', make: makeKabuto },
  amagaeru: { name: 'ニホンアマガエル', sci: 'Dryophytes japonicus', make: makeAmagaeru },
};
