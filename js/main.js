// ずかんクラフト — 土台（歩く・こわす・おく・クラフト・セーブ）
import * as THREE from '../lib/three.module.min.js';
import { B, BLOCKS, makeAtlas, tileIcon } from './blocks.js?v=20261210-0954';
import { World, WATER_LV } from './world.js?v=20261210-0954';
import { Player, raycast } from './player.js?v=20261210-0954';
import { Save } from './save.js?v=20261210-0954';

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

const itemName = id => TOOLS[id]?.name || BLOCKS[id]?.name || '?';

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
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize); resize();

const atlas = makeAtlas();
const save = new Save('zukan');
const state = save.load() || { seed: Math.floor(Math.random() * 1e9), edits: [], inv: { [B.PLANKS]: 8, [B.TANPOPO]: 1 }, order: [B.PLANKS, B.TANPOPO] };
const world = new World(state.seed, scene, atlas.tex);
for (const [k, id] of state.edits || []) world.edits.set(k, id);
const player = new Player(world);
const inv = state.inv || {};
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
if (state.pos) { Object.assign(player.pos, state.pos); player.yaw = state.yaw || 0; player.pitch = state.pitch || 0; }
else { const s = findSpawn(); player.pos.x = s.x; player.pos.z = s.z; player.pos.y = -1; }

// ---------- もちもの ----------
function addItem(id, n) {
  inv[id] = (inv[id] || 0) + n;
  if (!order.includes(id)) order.push(id);
  if (inv[id] <= 0) { delete inv[id]; order = order.filter(x => x !== id); }
  renderHotbar(); persist();
}
const iconHTML = id => TOOLS[id] ? TOOLS[id].emoji : `<img src="${tileIcon(atlas.canvas, BLOCKS[id].tiles[BLOCKS[id].cross ? 0 : 1])}">`;
function hotItems() { return order.filter(id => inv[id] > 0).slice(0, 8); }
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
function openMenu() { $('menu').classList.add('show'); renderCraft(); renderBag(); save.renderPanel($('cloudSec')); }
$('menuBtn').addEventListener('click', openMenu);
$('menuClose').addEventListener('click', () => $('menu').classList.remove('show'));
document.querySelectorAll('.tab').forEach(t => t.addEventListener('click', () => {
  document.querySelectorAll('.tab').forEach(x => x.classList.toggle('on', x === t));
  document.querySelectorAll('.tabBody').forEach(b => b.classList.toggle('hidden', b.id !== 'tab-' + t.dataset.tab));
}));
function renderCraft() {
  $('tab-craft').innerHTML = RECIPES.map((r, i) => {
    const can = Object.entries(r.need).every(([id, n]) => (inv[id] || 0) >= n);
    const need = Object.entries(r.need).map(([id, n]) => `<span class="${(inv[id] || 0) >= n ? '' : 'lack'}">${itemName(+id)} ×${n}（${inv[id] || 0}）</span>`).join('　');
    return `<div class="recipe"><div class="ico">${iconHTML(r.out)}</div><div class="txt"><b>${itemName(r.out)} ×${r.n}</b><div class="need">${need}</div><div class="small">${r.note}</div></div>
      <button class="btn" data-r="${i}" ${can ? '' : 'disabled'}>つくる</button></div>`;
  }).join('');
  $('tab-craft').querySelectorAll('button[data-r]').forEach(b => b.addEventListener('click', () => {
    const r = RECIPES[+b.dataset.r];
    for (const [id, n] of Object.entries(r.need)) addItem(+id, -n);
    addItem(r.out, r.n); toast(itemName(r.out) + ' ができた！'); renderCraft(); renderBag();
  }));
}
function renderBag() {
  const ids = order.filter(id => inv[id] > 0);
  $('tab-bag').innerHTML = ids.length ? '<div class="bagGrid">' + ids.map(id => `<div class="bagItem">${TOOLS[id] ? '<span style="font-size:30px">' + TOOLS[id].emoji + '</span>' : iconHTML(id)}<div><b>${itemName(id)}</b><br>×${inv[id]}</div></div>`).join('') + '</div>' : '<p>まだ何も持っていません。</p>';
}

// ---------- 気温と湿度（いまは里山の目安。季節・天気はあとで） ----------
function climate() {
  const n = world.noise.fbm(player.pos.x / 300, player.pos.z / 300, 2);
  const t = 18 + n * 3 - Math.max(0, player.pos.y - 30) * 0.06;  // 100m上るごとに約0.6℃下がる
  const c = world.column(Math.floor(player.pos.x), Math.floor(player.pos.z));
  const hum = 62 + n * 8 + (c.forest > 0.08 ? 8 : 0) + (c.paddy || c.river ? 10 : 0);
  $('cTemp').textContent = '🌡️ ' + t.toFixed(1) + '℃';
  $('cHum').textContent = '💧 ' + Math.round(hum) + '%';
  $('cPlace').textContent = c.paddy ? '田んぼ' : c.river ? '小川' : c.forest > 0.08 ? '雑木林' : '草地';
}

// ---------- セーブ ----------
function snapshot() {
  return { v: 1, seed: state.seed, edits: [...world.edits], inv, order,
    pos: { x: +player.pos.x.toFixed(2), y: +player.pos.y.toFixed(2), z: +player.pos.z.toFixed(2) }, yaw: +player.yaw.toFixed(3), pitch: +player.pitch.toFixed(3) };
}
function persist() { save.persist(snapshot()); }
window.addEventListener('pagehide', () => save.flush(snapshot()));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') save.flush(snapshot()); });
setInterval(persist, 15000);

// ---------- ループ ----------
let started = false, last = performance.now(), climateT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = (now - last) / 1000; last = now;
  world.update(player.pos.x, player.pos.z, RADIUS, started ? 1 : 4);
  if (player.pos.y < 0) {
    // 地形ができたら地面の上に立たせる
    const cx = Math.floor(player.pos.x), cz = Math.floor(player.pos.z);
    if (world.chunks.get(Math.floor(cx / 16) + ',' + Math.floor(cz / 16))) player.pos.y = world.surfaceY(cx, cz);
  } else if (started) { keyMove(); player.update(dt); }
  camera.position.set(player.pos.x, player.eyeY(), player.pos.z);
  camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
  const fov = zoomed ? 70 / (TOOLS[heldItem()]?.zoom || 1) : 70;
  if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 10); camera.near = zoomed ? 0.02 : 0.05; camera.updateProjectionMatrix(); }
  const t = started ? target() : null;
  hl.visible = !!t;
  if (t) hl.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
  if ((climateT -= dt) < 0) { climateT = 1; if (started) climate(); }
  renderer.render(scene, camera);
}
requestAnimationFrame(frame);

$('startBtn').addEventListener('click', () => {
  $('title').classList.remove('show');
  $('hud').classList.remove('hidden');
  started = true; renderHotbar(); climate();
});
window.__game = { world, player, inv, camera };
