// プレイヤー：実寸の体（幅0.5m・身長1.55m）、歩く・ジャンプ・1マスの段差は自動で上る
import { BLOCKS } from './blocks.js?v=20261210-0954';

export const BODY = { w: 0.5, h: 1.55, eye: 1.42 };

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 0, y: 40, z: 0 }; // 足もとの中心
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0; this.pitch = 0;
    this.onGround = false;
    this.inWater = false;
    this.crouch = false;
    this.move = { x: 0, z: 0 };     // -1..1（スティック）
    this.jumpHeld = false;
  }

  solidAt(x, y, z) {
    const b = this.world.get(Math.floor(x), Math.floor(y), Math.floor(z));
    return !!BLOCKS[b]?.solid;
  }

  collides(px, py, pz) {
    const hw = BODY.w / 2, h = this.crouch ? BODY.h - 0.25 : BODY.h;
    for (let x = Math.floor(px - hw); x <= Math.floor(px + hw - 1e-6); x++)
      for (let y = Math.floor(py); y <= Math.floor(py + h - 1e-6); y++)
        for (let z = Math.floor(pz - hw); z <= Math.floor(pz + hw - 1e-6); z++)
          if (BLOCKS[this.world.get(x, y, z)]?.solid) return true;
    return false;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    const w = this.world;
    const feet = w.get(Math.floor(this.pos.x), Math.floor(this.pos.y + 0.3), Math.floor(this.pos.z));
    this.inWater = !!BLOCKS[feet]?.liquid;
    const speed = (this.crouch ? 1.6 : 4.2) * (this.inWater ? 0.6 : 1);
    // スティックの向きを、見ている方向に合わせる
    const sin = Math.sin(this.yaw), cos = Math.cos(this.yaw);
    const mx = this.move.x, mz = this.move.z;
    const tx = (mx * cos + mz * sin) * speed, tz = (-mx * sin + mz * cos) * speed;
    const acc = this.onGround ? 18 : 6;
    this.vel.x += (tx - this.vel.x) * Math.min(1, acc * dt);
    this.vel.z += (tz - this.vel.z) * Math.min(1, acc * dt);
    if (this.inWater) {
      this.vel.y -= 6 * dt; this.vel.y *= 0.9;
      if (this.jumpHeld) this.vel.y = Math.min(this.vel.y + 18 * dt, 2.5);
    } else {
      this.vel.y -= 24 * dt;
      if (this.jumpHeld && this.onGround) this.vel.y = 7.6;
    }
    if (this.vel.y < -40) this.vel.y = -40;

    // 横の移動（ぶつかったら1マスまでの段差を上ってみる）
    const stepTry = (dx, dz) => {
      const nx = this.pos.x + dx, nz = this.pos.z + dz;
      if (!this.collides(nx, this.pos.y, nz)) {
        // しゃがんでいる時は崖から落ちない
        if (this.crouch && this.onGround && !this.collides(nx, this.pos.y - 0.6, nz) && !this.solidAt(nx, this.pos.y - 0.6, nz)) return false;
        this.pos.x = nx; this.pos.z = nz; return true;
      }
      if (this.onGround || this.inWater) {
        for (const up of [0.5, 1.0]) {
          if (!this.collides(nx, this.pos.y + up, nz) && !this.collides(this.pos.x, this.pos.y + up, this.pos.z)) {
            this.pos.x = nx; this.pos.z = nz; this.pos.y += up; this.camLift = (this.camLift || 0) - up;
            return true;
          }
        }
      }
      return false;
    };
    if (!stepTry(this.vel.x * dt, 0)) this.vel.x = 0;
    if (!stepTry(0, this.vel.z * dt)) this.vel.z = 0;

    // 縦の移動
    const ny = this.pos.y + this.vel.y * dt;
    if (this.collides(this.pos.x, ny, this.pos.z)) {
      if (this.vel.y < 0) { this.pos.y = Math.floor(ny) + 1; this.onGround = true; }
      else this.pos.y = Math.ceil(ny + BODY.h) - BODY.h - 0.001;
      this.vel.y = 0;
    } else { this.pos.y = ny; this.onGround = false; }
    if (this.vel.y === 0 && this.collides(this.pos.x, this.pos.y - 0.05, this.pos.z)) this.onGround = true;

    // 段差を上った時のカメラをなめらかに
    if (this.camLift) { this.camLift *= Math.pow(0.0005, dt); if (Math.abs(this.camLift) < 0.01) this.camLift = 0; }
    if (this.pos.y < -10) this.pos.y = w.surfaceY(Math.floor(this.pos.x), Math.floor(this.pos.z)) + 1;
  }

  eyeY() { return this.pos.y + (this.crouch ? BODY.eye - 0.3 : BODY.eye) + (this.camLift || 0); }
}

// 見ている先のブロックを探す（ボクセルを1マスずつたどる）
export function raycast(world, ox, oy, oz, dx, dy, dz, maxD) {
  let x = Math.floor(ox), y = Math.floor(oy), z = Math.floor(oz);
  const sx = Math.sign(dx), sy = Math.sign(dy), sz = Math.sign(dz);
  const tdx = Math.abs(1 / dx), tdy = Math.abs(1 / dy), tdz = Math.abs(1 / dz);
  let tmx = (sx > 0 ? x + 1 - ox : ox - x) * tdx;
  let tmy = (sy > 0 ? y + 1 - oy : oy - y) * tdy;
  let tmz = (sz > 0 ? z + 1 - oz : oz - z) * tdz;
  let nx = 0, ny = 0, nz = 0, t = 0;
  while (t <= maxD) {
    const id = world.get(x, y, z);
    const b = BLOCKS[id];
    if (b && !b.liquid) return { x, y, z, id, nx, ny, nz, dist: t };
    if (tmx < tmy && tmx < tmz) { x += sx; t = tmx; tmx += tdx; nx = -sx; ny = 0; nz = 0; }
    else if (tmy < tmz) { y += sy; t = tmy; tmy += tdy; nx = 0; ny = -sy; nz = 0; }
    else { z += sz; t = tmz; tmz += tdz; nx = 0; ny = 0; nz = -sz; }
  }
  return null;
}
