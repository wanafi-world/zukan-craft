// ずかんクラフト — 土台（歩く・こわす・おく・クラフト・セーブ）
import * as THREE from '../lib/three.module.min.js';
import { B, BLOCKS, makeAtlas, tileIcon } from './blocks.js?v=20261210-1049';
import { World, WATER_LV } from './world.js?v=20261210-1049';
import { Player, raycast } from './player.js?v=20261210-1049';
import { Save } from './save.js?v=20261210-1049';
import { Cloud } from './cloud.js?v=20261210-1049';
import { Ecosystem } from './eco.js?v=20261210-1049';
import { SPECIES, SPECIES_BY_ID } from './species.js?v=20261210-1049';

const $ = id => document.getElementById(id);

// ---------- 道具（ブロック以外のもちもの） ----------
const TOOLS = {
  100: { name: '虫眼鏡', emoji: '🔍', zoom: 4 },
};
const RECIPES = [
  { out: B.PLANKS, n: 4, need: { [B.LOG]: 1 }, note: '丸太を割って板にする' },
  { out: B.COBBLE, n: 2, need: { [B.STONE]: 2 }, note: '石を積んで石垣に' },
  { out: B.BRICK, n: 2, need: { [B.CLAY]: 2 }, note: '田んぼの下の粘土を焼く' },
  { out: B.GLASS, n: 1, need: { [B.SAND]: 4 }, note: '砂をとかしてガラスに' },
  { out: 100, n: 1, need: { [B.GLASS]: 1, [B.PLANKS]: 2 }, note: '小さな生き物を大きく見る' },
];
// こわした時に手に入るもの
const DROPS = { [B.GRASS]: B.DIRT, [B.LEAVES]: null, [B.WATER]: null };

// つかまえた生き物も、もちものとして持てる（200番から）
const CRE = {};
SPECIES.forEach((sp, i) => { CRE[200 + i] = sp; sp.item = 200 + i; });
const itemName = id => TOOLS[id]?.name || CRE[id]?.name || BLOCKS[id]?.name || '?';

// ---------- 3D の準備 ----------
const canvas = $('view');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
const SKY = new THREE.Color(0x9fc7e6);
scene.background = SKY;
const camera = new THREE.PerspectiveCamera(70, 1, 0.05, 400);
const RADIUS = 5; // 見える範囲（チャンク）
scene.fog = new THREE.Fog(SKY, RADIUS * 16 * 0.55, RADIUS * 16 * 0.95);
// 生き物を照らす光（地形は光の影響を受けない作り）
scene.add(new THREE.HemisphereLight(0xf2f6ff, 0x6a5a3a, 1.5));
const sunLight = new THREE.DirectionalLight(0xffffff, 2.2); sunLight.position.set(0.5, 1, 0.3); scene.add(sunLight);
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

const atlas = makeAtlas();
const save = new Save('zukan');
const cloud = new Cloud();
const state = save.load() || { seed: Math.floor(Math.random() * 1e9), edits: [], inv: { [B.PLANKS]: 8, [B.TANPOPO]: 1 }, order: [B.PLANKS, B.TANPOPO] };
let world = null, player = null, eco = null;
let zukan = state.zukan || {}; // 種ごとの記録 { found, place, seen, caught }
let inv = state.inv || {};
let order = state.order || Object.keys(inv).map(Number);
let selected = 0; // 0 = 手

// 見ているブロックの枠
const hl = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.004, 1.004, 1.004)), new THREE.LineBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.6 }));
scene.add(hl);

// ---------- 最初の場所 ----------
function findSpawn() {
  for (let r = 0; r < 200; r += 3) for (let a = 0; a < 8; a++) {
    const x = Math.round(Math.cos(a * Math.PI / 4) * r), z = Math.round(Math.sin(a * Math.PI / 4) * r);
    const c = world.column(x, z);
    if (!c.paddy && !c.river && c.h >= WATER_LV && c.h < 34 && !world.treeAt(x, z)) return { x: x + 0.5, z: z + 0.5 };
  }
  return { x: 0.5, z: 0.5 };
}

// ワールドを作る（クラウドの家族ワールドがあればそちらの種と変更を使う）
function initWorld(seed, edits, pl) {
  state.seed = seed;
  world = new World(seed, scene, atlas.tex);
  for (const [k, id] of edits || []) world.edits.set(k, id);
  world.onEdit = (k, id) => cloud.putEdit(k, id);
  player = new Player(world);
  if (pl && pl.pos) { Object.assign(player.pos, pl.pos); player.yaw = pl.yaw || 0; player.pitch = pl.pitch || 0; }
  else { const s = findSpawn(); player.pos.x = s.x; player.pos.z = s.z; player.pos.y = -1; }
  eco = new Ecosystem(world, scene, climateAt);
  window.__game = { world, player, inv, camera, cloud, eco, zukan, give: (id, n = 1) => { addItem(id, n); renderHotbar(); }, select: i => { selected = i; renderHotbar(); }, zoom: setZoom };
}

// ---------- いっしょに遊んでいる人の姿 ----------
const avatars = new Map();
function makeAvatar(name) {
  const g = new THREE.Group();
  const cloth = new THREE.MeshBasicMaterial({ color: 0x4f7d9a }), skin = new THREE.MeshBasicMaterial({ color: 0xe8c39e }), pants = new THREE.MeshBasicMaterial({ color: 0x5a4a3a });
  const box = (w, h, d, m, y) => { const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.y = y; g.add(b); return b; };
  box(0.3, 0.72, 0.2, pants, 0.36); box(0.42, 0.55, 0.24, cloth, 1.0); box(0.26, 0.28, 0.26, skin, 1.42);
  const hat = box(0.32, 0.08, 0.32, new THREE.MeshBasicMaterial({ color: 0xd8c08a }), 1.58);
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
  const c = cv.getContext('2d'); c.fillStyle = 'rgba(30,40,25,.7)'; c.fillRect(0, 0, 256, 64);
  c.fillStyle = '#fff'; c.font = 'bold 38px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(name || '？', 128, 34);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false }));
  sp.scale.set(0.8, 0.2, 1); sp.position.y = 1.85; g.add(sp);
  scene.add(g); return g;
}
function updateAvatars(dt) {
  for (const [id, o] of cloud.others) {
    let a = avatars.get(id);
    if (!a) { a = makeAvatar(o.n); avatars.set(id, a); a.position.set(o.x, o.y, o.z); }
    const k = Math.min(1, dt * 8);
    a.position.x += (o.x - a.position.x) * k; a.position.y += (o.y - a.position.y) * k; a.position.z += (o.z - a.position.z) * k;
    a.rotation.y = o.r;
  }
  for (const [id, a] of avatars) if (!cloud.others.has(id)) { scene.remove(a); avatars.delete(id); }
}

// ---------- もちもの ----------
function addItem(id, n) {
  inv[id] = (inv[id] || 0) + n;
  if (!order.includes(id)) order.push(id);
  if (inv[id] <= 0) { delete inv[id]; order = order.filter(x => x !== id); }
  renderHotbar(); persist();
}
// 生き物の小さな写真（最初に1回だけ描く）
const thumbs = {};
function thumb(sp) {
  if (thumbs[sp.id]) return thumbs[sp.id];
  const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  r.setSize(160, 160); r.outputColorSpace = THREE.SRGBColorSpace;
  const sc = new THREE.Scene();
  sc.add(new THREE.HemisphereLight(0xffffff, 0x80705a, 1.6)); const dl = new THREE.DirectionalLight(0xffffff, 2.2); dl.position.set(1, 2, 1.5); sc.add(dl);
  const o = sp.make({ perched: false }); sc.add(o);
  if (sp.move === 'flyer') o.userData.wings.forEach(w => w.rotation.z = w.userData.side * 0.25);
  const box = new THREE.Box3().setFromObject(o), c = box.getCenter(new THREE.Vector3());
  const rad = box.getBoundingSphere(new THREE.Sphere()).radius;
  const dist = rad / Math.sin(THREE.MathUtils.degToRad(15)) * (sp.move === 'flyer' ? 1.0 : 0.8);
  const cam = new THREE.PerspectiveCamera(30, 1, dist * 0.05, dist * 10);
  const dir = (sp.move === 'flyer' ? new THREE.Vector3(0.25, 1, 0.45) : new THREE.Vector3(0.55, 0.65, 0.75)).normalize();
  cam.position.copy(c).addScaledVector(dir, dist); cam.lookAt(c);
  r.render(sc, cam);
  thumbs[sp.id] = r.domElement.toDataURL();
  r.dispose(); r.forceContextLoss();
  return thumbs[sp.id];
}
const iconHTML = id => TOOLS[id] ? TOOLS[id].emoji : CRE[id] ? `<img class="cre" src="${thumb(CRE[id])}">` : `<img src="${tileIcon(atlas.canvas, BLOCKS[id].tiles[BLOCKS[id].cross ? 0 : 1])}">`;
function hotItems() { return order.filter(id => inv[id] > 0 && !CRE[id]).slice(0, 8); }
function heldItem() { const h = hotItems(); return selected > 0 ? h[selected - 1] : undefined; }
function renderHotbar() {
  const h = hotItems();
  if (selected > h.length) selected = h.length;
  let html = `<div class="slot ${selected === 0 ? 'sel' : ''}" data-i="0">✋</div>`;
  h.forEach((id, i) => { html += `<div class="slot ${selected === i + 1 ? 'sel' : ''}" data-i="${i + 1}">${iconHTML(id)}<span class="n">${inv[id]}</span></div>`; });
  $('hotbar').innerHTML = html;
  const held = heldItem();
  $('btnLook').classList.toggle('hidden', !(held && TOOLS[held]?.zoom));
  if (!(held && TOOLS[held]?.zoom)) setZoom(false);
}
$('hotbar').addEventListener('pointerdown', e => {
  const s = e.target.closest('.slot'); if (!s) return;
  selected = +s.dataset.i; renderHotbar();
  const held = heldItem(); toast(held ? itemName(held) : '手');
});

let toastT = 0;
function toast(msg) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1400); }

// ---------- こわす・おく ----------
function target() {
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  return raycast(world, camera.position.x, camera.position.y, camera.position.z, dir.x, dir.y, dir.z, 5);
}
function doBreak() {
  const t = target(); if (!t) return;
  if (t.y <= 0) return;
  world.set(t.x, t.y, t.z, B.AIR);
  const drop = t.id in DROPS ? DROPS[t.id] : t.id;
  if (drop) addItem(drop, 1);
  if (t.id === B.LEAVES && Math.random() < 0.15) { toast('葉っぱの中は空っぽ…'); }
  persist();
}
function doPlace() {
  const held = heldItem();
  if (!held || !BLOCKS[held]) { toast('下の列から、おくものを選んでね'); return; }
  const t = target(); if (!t) return;
  let x = t.x + t.nx, y = t.y + t.ny, z = t.z + t.nz;
  if (BLOCKS[t.id]?.cross) { x = t.x; y = t.y; z = t.z; }
  const cur = world.get(x, y, z);
  if (cur && !BLOCKS[cur]?.liquid && !BLOCKS[cur]?.cross) return;
  if (BLOCKS[held].cross) {
    const below = world.get(x, y - 1, z);
    if (![B.GRASS, B.DIRT, B.HUMUS].includes(below)) { toast('草花は土の上におこう'); return; }
  }
  world.set(x, y, z, held);
  if (BLOCKS[held].solid && player.collides(player.pos.x, player.pos.y, player.pos.z)) { world.set(x, y, z, cur); return; }
  addItem(held, -1);
}

// ---------- タッチ操作 ----------
const stick = { id: null, cx: 0, cy: 0 };
const look = { id: null, x: 0, y: 0 };
const base = $('stickBase'), knob = $('stickKnob');
$('stickZone').addEventListener('pointerdown', e => {
  if (stick.id !== null) return;
  stick.id = e.pointerId;
  const r = base.getBoundingClientRect();
  stick.cx = r.left + r.width / 2; stick.cy = r.top + r.height / 2;
  moveStick(e);
});
function moveStick(e) {
  let dx = e.clientX - stick.cx, dy = e.clientY - stick.cy;
  const d = Math.hypot(dx, dy), max = 60;
  if (d > max) { dx *= max / d; dy *= max / d; }
  knob.style.transform = `translate(${dx}px,${dy}px)`;
  const dead = 8;
  player.move.x = Math.abs(dx) < dead ? 0 : dx / max;
  player.move.z = Math.abs(dy) < dead ? 0 : dy / max;
}
$('lookZone').addEventListener('pointerdown', e => { if (look.id === null) { look.id = e.pointerId; look.x = e.clientX; look.y = e.clientY; } });
window.addEventListener('pointermove', e => {
  if (e.pointerId === stick.id) moveStick(e);
  if (e.pointerId === look.id) {
    const k = 0.0042 * (zoomed ? 0.3 : 1);
    player.yaw -= (e.clientX - look.x) * k;
    player.pitch = Math.max(-1.55, Math.min(1.55, player.pitch - (e.clientY - look.y) * k));
    look.x = e.clientX; look.y = e.clientY;
  }
});
function endPointer(e) {
  if (e.pointerId === stick.id) { stick.id = null; knob.style.transform = ''; player.move.x = player.move.z = 0; }
  if (e.pointerId === look.id) look.id = null;
}
window.addEventListener('pointerup', endPointer);
window.addEventListener('pointercancel', endPointer);

function holdBtn(el, on, off) {
  el.addEventListener('pointerdown', e => { e.preventDefault(); el.classList.add('on'); on(); });
  const up = () => { el.classList.remove('on'); off && off(); };
  el.addEventListener('pointerup', up); el.addEventListener('pointerleave', up); el.addEventListener('pointercancel', up);
}
// こわす・おくは押し続けると、くり返す
let repeatT = 0;
function repeat(fn) { fn(); clearInterval(repeatT); repeatT = setInterval(fn, 280); }
holdBtn($('btnBreak'), () => repeat(doBreak), () => clearInterval(repeatT));
holdBtn($('btnPlace'), () => repeat(doPlace), () => clearInterval(repeatT));
holdBtn($('btnJump'), () => { player.jumpHeld = true; }, () => { player.jumpHeld = false; });
$('btnCrouch').addEventListener('pointerdown', () => { player.crouch = !player.crouch; $('btnCrouch').classList.toggle('on', player.crouch); });
let zoomed = false;
function setZoom(v) { zoomed = v; $('btnLook').classList.toggle('on', v); }
$('btnLook').addEventListener('pointerdown', () => setZoom(!zoomed));

// パソコンで確かめるためのキー操作（iPad では使わない）
const keys = {};
window.addEventListener('keydown', e => {
  keys[e.code] = true;
  if (e.code === 'Space') player.jumpHeld = true;
  if (e.code === 'KeyQ') doBreak();
  if (e.code === 'KeyE') doPlace();
  if (/^Digit[0-9]$/.test(e.code)) { selected = +e.code.slice(5); renderHotbar(); }
});
window.addEventListener('keyup', e => { keys[e.code] = false; if (e.code === 'Space') player.jumpHeld = false; });
function keyMove() {
  if (stick.id !== null) return;
  if (!Object.values(keys).some(Boolean)) return;
  player.move.x = (keys.KeyD ? 1 : 0) - (keys.KeyA ? 1 : 0);
  player.move.z = (keys.KeyS ? 1 : 0) - (keys.KeyW ? 1 : 0);
  if (keys.ArrowLeft) player.yaw += 0.04; if (keys.ArrowRight) player.yaw -= 0.04;
  if (keys.ArrowUp) player.pitch = Math.min(1.5, player.pitch + 0.03); if (keys.ArrowDown) player.pitch = Math.max(-1.5, player.pitch - 0.03);
}

// ---------- メニュー（クラフト・もちもの・セーブ） ----------
function openMenu() { $('menu').classList.add('show'); renderZukan(); renderCraft(); renderBag(); renderSave(); }
let zukanSel = SPECIES[0].id;
function renderZukan() {
  const found = SPECIES.filter(sp => zukan[sp.id]).length;
  const grid = SPECIES.map(sp => zukan[sp.id]
    ? `<button class="itile ${sp.id === zukanSel ? 'sel' : ''}" data-z="${sp.id}"><span class="ic"><img class="cre" src="${thumb(sp)}"></span><span class="nm">${sp.name}</span></button>`
    : `<button class="itile unk ${sp.id === zukanSel ? 'sel' : ''}" data-z="${sp.id}"><span class="ic">？</span><span class="nm">？？？</span></button>`).join('');
  const sp = SPECIES_BY_ID[zukanSel], r = zukan[sp.id];
  let detail;
  if (!r) detail = `<h2>？？？</h2><p>まだ見つけていない生き物。</p><p class="small">ヒント：${sp.habitat.places.join('・')}にいるらしい。</p>`;
  else {
    const d = new Date(r.found);
    detail = `<div class="dHead"><span class="bigIc"><img class="cre" src="${thumb(sp)}"></span><div><h2>${sp.name}</h2><div class="small"><i>${sp.sci}</i><br>${sp.group}</div></div></div>
      <table class="zt"><tr><th>大きさ</th><td>${sp.size}</td></tr><tr><th>すむ所</th><td>${sp.habitat.places.join('・')}</td></tr>
      <tr><th>食べる物</th><td>${sp.food}</td></tr><tr><th>食べられる相手</th><td>${sp.eatenBy}</td></tr><tr><th>一生</th><td>${sp.life}</td></tr></table>
      <h3>豆知識</h3><ul>${sp.facts.map(f => '<li>' + f + '</li>').join('')}</ul>
      <h3>観察の記録</h3><p class="small">はじめて見つけた日：${d.getMonth() + 1}月${d.getDate()}日 ${d.getHours()}時${String(d.getMinutes()).padStart(2, '0')}分（${r.place}）<br>見た回数：${r.seen}　つかまえた回数：${r.caught}</p>`;
  }
  $('tab-zukan').innerHTML = `<p class="small" style="margin:0 0 6px">見つけた種：${found} / ${SPECIES.length}</p><div class="split" style="height:calc(100% - 28px)"><div class="grid">${grid}</div><div class="detail">${detail}</div></div>`;
  $('tab-zukan').querySelectorAll('[data-z]').forEach(b => b.addEventListener('click', () => { zukanSel = b.dataset.z; renderZukan(); }));
}
function renderSave() {
  const el = $('cloudSec');
  save.renderPanel(el);
  const d = document.createElement('div');
  if (cloud.on) {
    const n = cloud.others.size;
    d.innerHTML = `<p><b>👤 ${cloud.name}</b>　${cloud.status}</p><p class="small">いまいっしょに遊んでいる人：${n ? [...cloud.others.values()].map(o => o.n).join('、') : 'なし'}</p>
      <div class="row"><button class="btn" id="chgPlayer">👤 プレイヤーをかえる</button><button class="btn" id="chgFam">🔑 家族のあいことばを変える</button></div>`;
    el.prepend(d);
    d.querySelector('#chgPlayer').onclick = () => cloud.changePlayer(flushAll);
    d.querySelector('#chgFam').onclick = () => { if (confirm('家族のあいことばを入れなおしますか？')) cloud.changeFamily(); };
  } else if (cloud.db) {
    d.innerHTML = `<p class="small">${cloud.status}</p><div class="row"><button class="btn" id="chgFam">🔑 家族のあいことばを入れる</button></div>`;
    el.prepend(d);
    d.querySelector('#chgFam').onclick = () => cloud.changeFamily();
  }
}
$('menuBtn').addEventListener('click', openMenu);
$('menuClose').addEventListener('click', () => $('menu').classList.remove('show'));
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('.tabBody').forEach(b => b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab));
}));
// アイテムの説明（図鑑ほど詳しくはなく、使い方と手に入れ方）
const INFO = {
  [B.GRASS]: ['草におおわれた地面。こわすと土になる。', '草地'],
  [B.DIRT]: ['ふつうの土。草花を植えられる。', '草地・雑木林の地面の下'],
  [B.STONE]: ['花こう岩。白い石英、黒い雲母、うすい色の長石のつぶでできている。', '地面の深いところ・高い丘'],
  [B.SAND]: ['細かい岩のつぶ。とかすとガラスになる。', '水辺・浜'],
  [B.LOG]: ['クヌギの幹。樹皮にたての深い割れ目がある。夏の夜は樹液に虫が集まる。', '雑木林'],
  [B.LEAVES]: ['クヌギの葉。ふちがのこぎりの歯のようにギザギザしている。', '雑木林'],
  [B.PLANKS]: ['丸太を割って作った板。建物や道具の材料。', 'クラフト'],
  [B.GRAVEL]: ['川に流されて丸くなった小石。', '小川の底'],
  [B.HUMUS]: ['落ち葉がくさってできた、やわらかい土。ヤマトカブトムシの幼虫のすみか。', '雑木林'],
  [B.MUD]: ['水をたっぷりふくんだ田んぼの泥。', '田んぼ'],
  [B.COBBLE]: ['石を積んだ石垣。すき間にトカゲやクモがすむ。', 'クラフト'],
  [B.CLAY]: ['きめの細かいねばる土。焼くとれんがになる。', '田んぼの泥の下'],
  [B.BRICK]: ['粘土を焼いて作ったれんが。', 'クラフト'],
  [B.GLASS]: ['砂をとかして作ったガラス。虫眼鏡のレンズにも使う。', 'クラフト'],
  [B.TALLGRASS]: ['チガヤなどの細長い葉の草むら。バッタのかくれ場所。', '草地'],
  [B.TANPOPO]: ['関東地方などにもとからある在来のタンポポ。花の下のがく（総苞）が反り返らない。', '草地（春）'],
  [B.SUSUKI]: ['秋に銀色の穂を出すイネ科の草。トノサマバッタがよく食べる。', '草地'],
  100: ['のぞくと4倍に大きく見える。小さな虫や花のつくりを調べるのに使う。', 'クラフト'],
};
let craftSel = 0, bagSel = null;
const tileHTML = (id, extra, on, data) => `<button class="itile ${on ? 'sel' : ''} ${extra || ''}" ${data}><span class="ic">${iconHTML(id)}</span><span class="nm">${itemName(id)}</span></button>`;
function detailHead(id) {
  if (CRE[id]) { const sp = CRE[id]; return `<div class="dHead"><span class="bigIc">${iconHTML(id)}</span><div><h2>${sp.name}</h2><div class="small"><i>${sp.sci}</i></div></div></div><p>${sp.size}。${sp.food.split('／')[0]}</p>`; } return `<div class="dHead"><span class="bigIc">${iconHTML(id)}</span><div><h2>${itemName(id)}</h2><div class="small">${INFO[id] ? '見つかる所：' + INFO[id][1] : ''}</div></div></div><p>${INFO[id] ? INFO[id][0] : ''}</p>`; }
function canCraft(r, times = 1) { return Object.entries(r.need).every(([id, n]) => (inv[id] || 0) >= n * times); }
function renderCraft() {
  const grid = RECIPES.map((r, i) => tileHTML(r.out, canCraft(r) ? '' : 'dim', i === craftSel, `data-r="${i}"`)).join('');
  const r = RECIPES[craftSel];
  const need = Object.entries(r.need).map(([id, n]) => `<li class="${(inv[id] || 0) >= n ? '' : 'lack'}"><span class="mi">${iconHTML(+id)}</span>${itemName(+id)} ×${n}<span class="have">もっている：${inv[id] || 0}</span></li>`).join('');
  const max = Math.min(...Object.entries(r.need).map(([id, n]) => Math.floor((inv[id] || 0) / n)));
  const detail = detailHead(r.out) + `<h3>材料</h3><ul class="needs">${need}</ul><p class="small">${r.note}</p>
    <div class="row left"><button class="btn big2" id="mk1" ${max >= 1 ? '' : 'disabled'}>🛠️ ${r.n}こ つくる</button>${max >= 2 ? `<button class="btn" id="mkAll">まとめて ${r.n * max}こ</button>` : ''}</div>`;
  $('tab-craft').innerHTML = `<div class="split"><div class="grid">${grid}</div><div class="detail">${detail}</div></div>`;
  $('tab-craft').querySelectorAll('[data-r]').forEach(b => b.addEventListener('click', () => { craftSel = +b.dataset.r; renderCraft(); }));
  const make = t => { for (const [id, n] of Object.entries(r.need)) addItem(+id, -n * t); addItem(r.out, r.n * t); toast(itemName(r.out) + ' が ' + r.n * t + 'こ できた！'); renderCraft(); renderBag(); };
  $('mk1')?.addEventListener('click', () => make(1));
  $('mkAll')?.addEventListener('click', () => make(max));
}
function renderBag() {
  const ids = order.filter(id => inv[id] > 0);
  if (!ids.length) { $('tab-bag').innerHTML = '<p>まだ何も持っていません。</p>'; return; }
  if (!ids.includes(bagSel)) bagSel = ids[0];
  const grid = ids.map(id => tileHTML(id, '', id === bagSel, `data-id="${id}"`).replace('</button>', `<span class="cnt">${inv[id]}</span></button>`)).join('');
  const inHot = hotItems().includes(bagSel);
  const detail = detailHead(bagSel) + `<p><b>もっている数：${inv[bagSel]}</b></p>
    <div class="row left">${CRE[bagSel] ? '<button class="btn big2" id="release">🌿 ここで、はなす</button>' : '<button class="btn big2" id="toHand">✋ 手に持つ</button>'}</div><p class="small">${CRE[bagSel] ? 'つかまえた生き物は、はなすとまた見られます。' : inHot ? '下の列に入っています。' : '「手に持つ」で下の列の先頭に入ります。'}</p>`;
  $('tab-bag').innerHTML = `<div class="split"><div class="grid">${grid}</div><div class="detail">${detail}</div></div>`;
  $('tab-bag').querySelectorAll('[data-id]').forEach(b => b.addEventListener('click', () => { bagSel = +b.dataset.id; renderBag(); }));
  $('release')?.addEventListener('click', () => { release(bagSel); $('menu').classList.remove('show'); });
  $('toHand')?.addEventListener('click', () => {
    order = [bagSel, ...order.filter(x => x !== bagSel)]; selected = 1; renderHotbar(); persist();
    $('menu').classList.remove('show'); toast(itemName(bagSel) + ' を手に持った');
  });
}

// ---------- 気温と湿度（いまは里山の目安。季節・天気はあとで） ----------
function climateAt(x, y, z) {
  const n = world.noise.fbm(x / 300, z / 300, 2);
  const temp = 18 + n * 3 - Math.max(0, y - 30) * 0.06;  // 100m上るごとに約0.6℃下がる
  const c = world.column(Math.floor(x), Math.floor(z));
  const hum = 62 + n * 8 + (c.forest > 0.08 ? 8 : 0) + (c.paddy || c.river ? 10 : 0);
  return { temp, hum, c };
}
function placeName(c) { return c.paddy ? '田んぼ' : c.river ? '小川' : c.forest > 0.08 ? '雑木林' : '草地'; }
function climate() {
  const { temp: t, hum, c } = climateAt(player.pos.x, player.pos.y, player.pos.z);
  $('cTemp').textContent = '🌡️ ' + t.toFixed(1) + '℃';
  $('cHum').textContent = '💧 ' + Math.round(hum) + '%';
  $('cPlace').textContent = c.paddy ? '田んぼ' : c.river ? '小川' : c.forest > 0.08 ? '雑木林' : '草地';
}

// ---------- セーブ ----------
function snapshot() {
  return { v: 1, seed: state.seed, edits: [...world.edits], inv, order, zukan,
    pos: { x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2) }, yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3) };
}
function playerData() { const o = snapshot(); delete o.seed; delete o.edits; return o; }
function persist() { if (!world) return; save.persist(snapshot()); cloud.queue(playerData()); }
async function flushAll() { if (!world) return; save.flush(snapshot()); cloud.queue(playerData()); await cloud.send(); }
window.addEventListener('pagehide', () => flushAll());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushAll(); });
setInterval(persist, 15000);

// ---------- 生き物をしらべる・つかまえる ----------
function lookCreature() {
  if (!eco) return null;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir);
  const reach = zoomed ? 12 : 4;
  const hit = eco.pick(camera.position, dir, reach);
  if (!hit) return null;
  // ブロックのかげにいたら見えない
  const b = raycast(world, camera.position.x, camera.position.y, camera.position.z, dir.x, dir.y, dir.z, hit.dist);
  if (b && b.dist < hit.dist - 0.05 && !BLOCKS[b.id]?.cross) return null;
  return hit;
}
let lookT = 0, lookId = null, curCre = null;
function showCreatureHUD(hit, dt) {
  curCre = hit;
  const el = $('creTag');
  if (!hit) { el.classList.add('hidden'); $('btnCatch').classList.add('hidden'); lookT = 0; return; }
  const sp = hit.c.sp, rec = zukan[sp.id];
  el.classList.remove('hidden');
  el.textContent = rec ? sp.name + '（' + (hit.dist * 100).toFixed(0) + 'cm）' : '？？？（じっと見ると、図鑑に記録できる）';
  $('btnCatch').classList.toggle('hidden', !(sp.catchable && hit.dist < 1.3));
  // じっと見つづけると図鑑に記録（近くで1秒、虫眼鏡なら遠くても）
  if (lookId !== hit.c) { lookId = hit.c; lookT = 0; }
  if (hit.dist < 2.5 || zoomed) lookT += dt;
  if (lookT > 1 && !rec) discover(sp, 'seen');
}
function discover(sp, how) {
  const first = !zukan[sp.id];
  const c = world.column(Math.floor(player.pos.x), Math.floor(player.pos.z));
  if (first) zukan[sp.id] = { found: Date.now(), place: placeName(c), seen: 0, caught: 0 };
  const r = zukan[sp.id];
  if (how === 'seen') r.seen++; else r.caught++;
  if (first) toast('📖 ' + sp.name + ' を図鑑に記録した！');
  persist();
}
function doCatch() {
  if (!curCre) return;
  const c = curCre.c;
  discover(c.sp, 'caught');
  eco.remove(c);
  addItem(c.sp.item, 1);
  toast(c.sp.name + ' をつかまえた');
}
function release(id) {
  const sp = CRE[id]; if (!sp || !(inv[id] > 0)) return;
  const dir = new THREE.Vector3(); camera.getWorldDirection(dir); dir.y = 0; dir.normalize();
  const p = new THREE.Vector3(player.pos.x + dir.x * 1.2, 0, player.pos.z + dir.z * 1.2);
  p.y = world.surfaceY(Math.floor(p.x), Math.floor(p.z)) + (sp.move === 'flyer' ? 0.8 : 0);
  const c = eco.add(sp, p);
  if (sp.move === 'climber') { const t = eco.nearBlock(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z), [B.LOG], 3); if (t) { c.normal = new THREE.Vector3(1, 0, 0); c.trunk = t; c.dir = 1; c.pos.set(t[0] + 1, t[1] + 0.5, t[2] + 0.5); } else c.obj.userData.walk = false; }
  addItem(id, -1);
  toast(sp.name + ' をはなした');
}
$('btnCatch').addEventListener('pointerdown', e => { e.preventDefault(); doCatch(); });

// ---------- ループ ----------
let started = false, last = performance.now(), climateT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = (now - last) / 1000; last = now;
  if (!world) { renderer.render(scene, camera); return; }
  world.update(player.pos.x, player.pos.z, RADIUS, started ? 1 : 4);
  updateAvatars(dt);
  if (player.pos.y < 0) {
    // 地形ができたら地面の上に立たせる
    const cx = Math.floor(player.pos.x), cz = Math.floor(player.pos.z);
    if (world.chunks.get(Math.floor(cx / 16) + ',' + Math.floor(cz / 16))) player.pos.y = world.surfaceY(cx, cz);
  } else if (started) { keyMove(); player.update(dt); }
  camera.position.set(player.pos.x, player.eyeY(), player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  const fov = zoomed ? 70 / (TOOLS[heldItem()]?.zoom || 1) : 70;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 10); camera.near = zoomed ? 0.02 : 0.05; camera.updateProjectionMatrix(); }
  if (started && eco) eco.update(dt, player);
  const cre = started ? lookCreature() : null;
  const t = started && !cre ? target() : null;
  hl.visible = !!t;
  if (t) hl.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
  showCreatureHUD(cre, dt);
  if ((climateT -= dt) < 0) { climateT = 1; if (started) climate(); }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

$('startBtn').addEventListener('click', async () => {
  $('startBtn').disabled = true; $('startBtn').textContent = '⏳ じゅんび中…';
  let seed = state.seed, edits = state.edits, pl = state;
  const r = await cloud.start(state).catch(e => { console.warn(e); return null; });
  if (r) {
    seed = r.seed; edits = r.edits;
    // クラウドのほうが新しければ、そのもちものと場所を使う
    if (r.player && (r.player.savedAt || 0) > (state.savedAt || 0) + 1000) { pl = r.player; inv = r.player.inv || {}; order = r.player.order || Object.keys(inv).map(Number); zukan = r.player.zukan || zukan; }
    if (seed !== state.seed) pl = r.player || {};
  }
  initWorld(seed, edits, pl);
  if (r) { cloud.listenEdits((k, id) => { const [x, y, z] = k.split(',').map(Number); world.set(x, y, z, id, true); }); cloud.presence(() => ({ ...player.pos, yaw: player.yaw })); }
  $('title').classList.remove('show');
  $('hud').classList.remove('hidden');
  started = true; renderHotbar();
  const wait = () => { if (player.pos.y < 0) return setTimeout(wait, 200); climate(); persist(); if (cloud.on) toast('👋 ' + cloud.name + 'さん、ようこそ'); };
  wait();
});
