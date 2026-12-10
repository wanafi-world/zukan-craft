// 生態系：すみかの条件に合う場所に生き物を出し、動かす
import * as THREE from '../lib/three.module.min.js';
import { B, BLOCKS } from './blocks.js?v=20261210-1049';
import { SPECIES } from './species.js?v=20261210-1049';

const tmpV = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class Ecosystem {
  constructor(world, scene, climateAt) {
    this.world = world; this.scene = scene; this.climateAt = climateAt;
    this.list = [];
    this.spawnT = 0;
    this.hidden = new Set(); // つかまえて、まだはなしていない生き物は出さない…ではなく数は別管理
  }

  // その場所の近くに、ある種類のブロックがあるか
  nearBlock(x, y, z, ids, r = 3) {
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) for (let dy = -2; dy <= 3; dy++) {
      if (ids.includes(this.world.get(x + dx, y + dy, z + dz))) return [x + dx, y + dy, z + dz];
    }
    return null;
  }

  count(id) { return this.list.filter(c => c.sp.id === id).length; }

  trySpawn(sp, px, pz) {
    const w = this.world;
    const a = Math.random() * Math.PI * 2, d = 6 + Math.random() * 20;
    const x = Math.floor(px + Math.cos(a) * d), z = Math.floor(pz + Math.sin(a) * d);
    const y = w.surfaceY(x, z) - 1; // 地面のブロック
    if (y <= 0 || y > 60) return;
    const ground = w.get(x, y, z);
    const h = sp.habitat;
    const cl = this.climateAt(x, y, z);
    if (h.tempMin != null && cl.temp < h.tempMin) return;
    if (h.humMin != null && cl.hum < h.humMin) return;
    if (sp.move === 'flyer') {
      const f = this.nearBlock(x, y + 1, z, h.near, 3); if (!f) return;
      const p = new THREE.Vector3(f[0] + 0.5, f[1] + 0.4 + Math.random() * 1.2, f[2] + 0.5);
      return this.add(sp, p);
    }
    if (sp.move === 'climber') {
      const t = this.nearBlock(x, y + 1, z, [B.LOG], 4); if (!t) return;
      // 幹の横の面で、空気に面しているところ
      const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([sx, sz]) => !BLOCKS[w.get(t[0] + sx, t[1], t[2] + sz)]?.solid);
      if (!sides.length) return;
      const [sx, sz] = sides[Math.floor(Math.random() * sides.length)];
      const p = new THREE.Vector3(t[0] + 0.5 + sx * 0.5, t[1] + Math.random() * 0.8 + 0.1, t[2] + 0.5 + sz * 0.5);
      const c = this.add(sp, p);
      c.normal = new THREE.Vector3(sx, 0, sz); c.trunk = t; c.dir = Math.random() < 0.5 ? 1 : -1;
      return c;
    }
    if (sp.move === 'hopper') {
      if (!h.ground.includes(ground)) return;
      if (!this.nearBlock(x, y, z, h.near, 3)) return;
      if (BLOCKS[w.get(x, y + 1, z)]?.solid || BLOCKS[w.get(x, y + 1, z)]?.liquid) return;
      return this.add(sp, new THREE.Vector3(x + 0.2 + Math.random() * 0.6, y + 1, z + 0.2 + Math.random() * 0.6));
    }
  }

  add(sp, pos, opts = {}) {
    const obj = sp.make({ perched: false });
    obj.position.copy(pos);
    this.scene.add(obj);
    const c = { sp, obj, pos: obj.position, vel: new THREE.Vector3(), t: 0, timer: 1 + Math.random() * 3, state: 'idle', target: null, ...opts };
    if (sp.move === 'hopper') obj.rotation.y = Math.random() * Math.PI * 2;
    this.list.push(c);
    return c;
  }

  remove(c) {
    this.scene.remove(c.obj);
    c.obj.traverse(o => { if (o.isMesh) o.geometry.dispose(); });
    this.list = this.list.filter(x => x !== c);
  }

  update(dt, player) {
    dt = Math.min(dt, 0.05);
    const pp = new THREE.Vector3(player.pos.x, player.pos.y + 0.8, player.pos.z);
    // 出す・片づける
    if ((this.spawnT -= dt) < 0) {
      this.spawnT = 0.7;
      for (const sp of SPECIES) if (this.count(sp.id) < sp.habitat.max) this.trySpawn(sp, player.pos.x, player.pos.z);
      for (const c of [...this.list]) if (c.pos.distanceTo(pp) > 40) this.remove(c);
    }
    for (const c of this.list) {
      c.t += dt;
      const dist = c.pos.distanceTo(pp);
      const fleeD = player.crouch ? (c.sp.fleeCrouch ?? c.sp.flee) : c.sp.flee;
      const scared = fleeD > 0 && dist < fleeD && !c.held;
      if (c.sp.move === 'flyer') this.flyer(c, dt, pp, scared);
      else if (c.sp.move === 'climber') this.climber(c, dt);
      else if (c.sp.move === 'hopper') this.hopper(c, dt, pp, scared);
      c.obj.userData.animate(dt);
    }
  }

  solid(p) { return !!BLOCKS[this.world.get(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))]?.solid; }

  // ひらひら飛ぶ。花にとまって蜜をすう。近づくと逃げる
  flyer(c, dt, pp, scared) {
    const u = c.obj.userData;
    if (scared && c.state !== 'flee') { c.state = 'flee'; c.timer = 2.5; u.perched = false; tmpV.subVectors(c.pos, pp).setY(0).normalize(); c.target = c.pos.clone().addScaledVector(tmpV, 4).add(new THREE.Vector3(0, 2, 0)); }
    c.timer -= dt;
    if (c.state === 'perch') {
      if (c.timer < 0) { c.state = 'fly'; u.perched = false; c.target = null; }
      return;
    }
    if (!c.target || c.pos.distanceTo(c.target) < 0.15 || c.timer < -8) {
      if (c.state === 'flee' && c.timer > 0) return;
      // 次の行き先：近くの花、またはふらっとどこか
      const f = Math.random() < 0.6 ? this.nearBlock(Math.floor(c.pos.x), Math.floor(c.pos.y - 1), Math.floor(c.pos.z), [B.TANPOPO], 4) : null;
      if (f && c.state !== 'flee') { c.target = new THREE.Vector3(f[0] + 0.5 + (Math.random() - 0.5) * 0.2, f[1] + 0.62, f[2] + 0.5); c.toFlower = true; }
      else { c.target = c.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.45) * 1.2, (Math.random() - 0.5) * 4)); c.toFlower = false;
        const gy = this.world.surfaceY(Math.floor(c.target.x), Math.floor(c.target.z)); c.target.y = Math.max(gy + 0.3, Math.min(gy + 2.2, c.target.y)); }
      c.state = 'fly'; c.timer = 0;
    }
    if (c.toFlower && c.pos.distanceTo(c.target) < 0.18) { c.state = 'perch'; u.perched = true; c.timer = 4 + Math.random() * 8; c.pos.copy(c.target); return; }
    const sp = c.state === 'flee' ? 2.6 : 0.9;
    tmpV.subVectors(c.target, c.pos);
    const d = tmpV.length(); tmpV.normalize();
    // ひらひら：横ゆれと上下ゆれをまぜる
    const wob = new THREE.Vector3(Math.sin(c.t * 3.1) * 0.5, Math.sin(c.t * 4.3) * 0.6, Math.cos(c.t * 2.7) * 0.5);
    c.vel.lerp(tmpV.multiplyScalar(sp).add(wob.multiplyScalar(sp * 0.6)), Math.min(1, dt * 3));
    const next = c.pos.clone().addScaledVector(c.vel, dt);
    if (this.solid(next)) { next.y += 0.5; c.target = null; }
    c.pos.copy(next);
    if (c.vel.lengthSq() > 0.01) c.obj.rotation.y = Math.atan2(c.vel.x, c.vel.z);
  }

  // 木の幹をゆっくり上り下りする
  climber(c, dt) {
    if (!c.normal) return;
    const n = c.normal;
    // 体の上＝幹から外向き、体の前＝上（または下）
    const fwd = new THREE.Vector3(0, c.dir, 0);
    const xAxis = new THREE.Vector3().crossVectors(n, fwd);
    const m = new THREE.Matrix4().makeBasis(xAxis, n, fwd);
    c.obj.quaternion.setFromRotationMatrix(m);
    c.timer -= dt;
    const moving = c.timer > 0 && c.timer < 3;
    c.obj.userData.walk = moving;
    if (moving) c.pos.y += c.dir * 0.012 * dt;
    if (c.timer < -2) { c.timer = 1 + Math.random() * 6; if (Math.random() < 0.3) c.dir *= -1; }
    // 幹からはずれないように
    const ty = Math.floor(c.pos.y);
    if (this.world.get(c.trunk[0], ty, c.trunk[2]) !== B.LOG) { c.dir *= -1; c.pos.y += c.dir * 0.05; }
  }

  // じっとしていて、ときどき跳ぶ。近づくと大きく跳んで逃げる
  hopper(c, dt, pp, scared) {
    c.timer -= dt;
    if (c.state === 'hop') {
      c.vel.y -= 9.8 * dt;
      const next = c.pos.clone().addScaledVector(c.vel, dt);
      if (this.solid(next) && c.vel.y < 0) {
        c.pos.y = Math.floor(next.y) + 1; c.state = 'idle'; c.timer = 2 + Math.random() * 6; return;
      }
      if (this.solid(new THREE.Vector3(next.x, c.pos.y, next.z))) { c.vel.x = c.vel.z = 0; }
      else { c.pos.x = next.x; c.pos.z = next.z; }
      c.pos.y = next.y;
      return;
    }
    // 足もとがなくなったら落ちる
    if (!this.solid(new THREE.Vector3(c.pos.x, c.pos.y - 0.05, c.pos.z))) { c.state = 'hop'; c.vel.set(0, 0, 0); return; }
    if (scared || c.timer < 0) {
      let a = c.obj.rotation.y + (Math.random() - 0.5) * 1.5;
      if (scared) { tmpV.subVectors(c.pos, pp); a = Math.atan2(tmpV.x, tmpV.z) + (Math.random() - 0.5) * 0.8; }
      c.obj.rotation.y = a;
      const sp = scared ? 1.6 : 0.6;
      c.vel.set(Math.sin(a) * sp, scared ? 2.6 : 1.6, Math.cos(a) * sp);
      c.state = 'hop';
    }
  }

  // 見ている先にいる生き物（小さいので、少し広めに判定）
  pick(origin, dir, maxD) {
    let best = null, bestD = maxD;
    for (const c of this.list) {
      tmpV.subVectors(c.pos, origin);
      const along = tmpV.dot(dir);
      if (along < 0 || along > maxD) continue;
      const off = tmpV.addScaledVector(dir, -along).length();
      const tol = Math.max(0.04, along * 0.035);
      if (off < tol && along < bestD) { best = c; bestD = along; }
    }
    return best ? { c: best, dist: bestD } : null;
  }
}
