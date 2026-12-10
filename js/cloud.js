// クラウド保存と同時プレイ（Firebase Realtime Database）
// しくみは「いきもの採集 3D」と同じ：ログインなし、「家族のあいことば」のハッシュを家族の部屋番号にする。
//   fam/<家族ID>/s/<スロットID>  … プレイヤーごとのセーブ { json, savedAt, name, v }
//   fam/<家族ID>/w/seed           … 家族で共有するワールドの種
//   fam/<家族ID>/w/e/<x_y_z>      … 家族のワールドで変えたブロック（同時プレイ中はすぐ届く）
//   fam/<家族ID>/room/p/<接続ID>  … いまいる人の位置（切断したら自動で消える）
const FAM_KEY = 'zukan_family';
const SLOT_KEY = 'zukan_slot';
const SLOTNAME_KEY = 'zukan_slotname';
const SALT = 'zukan-family:';
const MAX_JSON = 240000;

const norm = s => String(s || '').normalize('NFKC').trim().replace(/\s+/g, '').toLowerCase();
async function sha256(s) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return Array.from(new Uint8Array(b)).map(x => x.toString(16).padStart(2, '0')).join('');
}
const withTimeout = (p, ms) => new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('timeout')), ms);
  p.then(v => { clearTimeout(t); res(v); }, e => { clearTimeout(t); rej(e); });
});
const ls = {
  get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
  del: k => { try { localStorage.removeItem(k); } catch (e) {} },
};

function overlay(html) {
  const ov = document.createElement('div');
  ov.className = 'overlay show'; ov.style.zIndex = 90;
  ov.innerHTML = '<div class="panel center">' + html + '</div>';
  document.body.appendChild(ov);
  ov.querySelectorAll('input').forEach(inp => ['keydown', 'keyup', 'keypress'].forEach(t => inp.addEventListener(t, e => e.stopPropagation())));
  return ov;
}

export class Cloud {
  constructor() {
    const cfg = window.FIREBASE_CONFIG;
    this.db = null;
    try { if (cfg && cfg.databaseURL && window.firebase) { firebase.initializeApp(cfg); this.db = firebase.database(); } }
    catch (e) { console.warn('firebase init failed', e); }
    this.fam = null; this.slot = ls.get(SLOT_KEY); this.name = ls.get(SLOTNAME_KEY) || '';
    this.status = this.db ? '準備中' : 'クラウドなし（この iPad だけ）';
    this.lastSent = ''; this.pending = null; this.timer = 0; this.sentAt = 0;
    this.me = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    this.others = new Map(); // 接続ID -> { name, x, y, z, yaw }
  }
  get on() { return !!(this.db && this.fam); }

  askFamily() {
    return new Promise(res => {
      const ov = overlay('<h2>🔑 家族のあいことば</h2><p>家族の iPad どうしで、セーブとワールドをつなぐための「あいことば」を入れてね。<br><b>同じあいことば</b>を入れると、同じワールドでいっしょに遊べるよ。<br><small>（6文字以上。家族だけが知っている言葉にしてね）</small></p>' +
        '<input type="text" id="famIn" maxlength="60" autocomplete="off" autocapitalize="off" style="width:min(100%,360px)"><div id="famMsg" style="color:#c0392b;font-weight:bold;min-height:24px;margin-top:6px"></div>' +
        '<div class="row"><button class="btn" id="famOk">✅ これにする</button><button class="btn" id="famSkip" style="font-size:16px">あとで（この iPad だけに保存）</button></div>');
      const inp = ov.querySelector('#famIn');
      ov.querySelector('#famOk').onclick = () => {
        const v = norm(inp.value);
        if (v.length < 6) { ov.querySelector('#famMsg').textContent = '6文字以上にしてね'; return; }
        ls.set(FAM_KEY, v); ov.remove(); res(v);
      };
      ov.querySelector('#famSkip').onclick = () => { ov.remove(); res(null); };
      setTimeout(() => { try { inp.focus(); } catch (e) {} }, 50);
    });
  }

  // 起動のとき：あいことば → だれが遊ぶ？ → そのセーブとワールドを読む
  async start(localState) {
    if (!this.db) return null;
    let v = ls.get(FAM_KEY);
    if (!v) v = await this.askFamily();
    if (!v) { this.status = 'この iPad だけに保存（あいことばなし）'; return null; }
    this.fam = await sha256(SALT + v);
    const root = this.db.ref('fam/' + this.fam);
    this.root = root;
    let slots = {}, seed = null;
    try {
      const [s, w] = await Promise.all([withTimeout(root.child('s').get(), 15000), withTimeout(root.child('w/seed').get(), 15000)]);
      slots = s.val() || {}; seed = w.val();
    } catch (e) {
      console.warn(e); this.status = '⚠️ クラウドにつながりません（この iPad に保存中）'; this.fam = null; return null;
    }
    if (!this.slot || !slots[this.slot] && !this.name) await this.pickPlayer(slots);
    else if (!slots[this.slot] && this.name) { /* 新しい人で、まだクラウドにない */ }
    // ワールドの種：家族で1つ。まだなければ、この iPad のワールドを家族のワールドにする
    const result = { seed, edits: null, player: null };
    if (seed == null) {
      await root.child('w/seed').set(localState.seed);
      const up = {};
      for (const [k, id] of localState.edits || []) up[k.replace(/,/g, '_')] = id;
      if (Object.keys(up).length) await root.child('w/e').update(up);
      result.seed = localState.seed;
    }
    const es = await withTimeout(root.child('w/e').get(), 20000).catch(() => null);
    result.edits = [];
    if (es) es.forEach(c => { result.edits.push([c.key.replace(/_/g, ','), c.val()]); });
    const mine = slots[this.slot];
    if (mine && mine.json) { try { result.player = JSON.parse(mine.json); result.player.savedAt = mine.savedAt; } catch (e) {} }
    this.status = '✅ クラウドにつながっています';
    return result;
  }

  pickPlayer(slots) {
    return new Promise(res => {
      const list = Object.entries(slots).sort((a, b) => (b[1].savedAt || 0) - (a[1].savedAt || 0));
      const btns = list.map(([id, s]) => `<button class="btn" data-id="${id}">👤 ${String(s.name || '？').replace(/[<>&"]/g, '')}</button>`).join('');
      const ov = overlay('<h2>👤 だれが遊ぶ？</h2>' + (btns ? '<div class="row">' + btns + '</div>' : '<p>まだだれもいません。名前を入れてね。</p>') +
        '<p style="margin-top:14px">新しい人：<input type="text" id="nmIn" maxlength="12" style="width:200px"> <button class="btn" id="nmOk">はじめる</button></p><div id="nmMsg" style="color:#c0392b;font-weight:bold;min-height:22px"></div>');
      ov.querySelectorAll('button[data-id]').forEach(b => b.onclick = () => {
        this.slot = b.dataset.id; this.name = slots[this.slot].name || '';
        ls.set(SLOT_KEY, this.slot); ls.set(SLOTNAME_KEY, this.name); ov.remove(); res();
      });
      ov.querySelector('#nmOk').onclick = () => {
        const nm = ov.querySelector('#nmIn').value.trim().slice(0, 12);
        if (!nm) { ov.querySelector('#nmMsg').textContent = '名前を入れてね'; return; }
        if (list.some(([, s]) => s.name === nm)) { ov.querySelector('#nmMsg').textContent = 'その名前はもういるよ。上のボタンを押してね'; return; }
        this.slot = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); this.name = nm;
        ls.set(SLOT_KEY, this.slot); ls.set(SLOTNAME_KEY, this.name); ov.remove(); res();
      };
    });
  }

  // ---------- プレイヤーのセーブ（15秒まとめ送り、閉じる瞬間はすぐ） ----------
  queue(playerObj) {
    if (!this.on) return;
    this.pending = playerObj;
    if (!this.timer) this.timer = setTimeout(() => this.send(), 15000);
  }
  async send() {
    clearTimeout(this.timer); this.timer = 0;
    if (!this.on || !this.pending) return;
    const json = JSON.stringify(this.pending);
    if (json === this.lastSent) return;
    if (json.length > MAX_JSON) { this.status = '⚠️ セーブが大きすぎてクラウドに送れません'; return; }
    const savedAt = Date.now();
    try {
      await withTimeout(this.root.child('s/' + this.slot).set({ json, savedAt, name: this.name, v: 1 }), 20000);
      this.lastSent = json; this.sentAt = savedAt;
      this.status = '✅ クラウドに保存ずみ（' + new Date(savedAt).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' }) + '）';
    } catch (e) {
      this.status = '⏳ あとでもう一度保存します';
      this.timer = setTimeout(() => this.send(), 30000);
    }
  }

  // ---------- 家族のワールド（変えたブロックを送り合う） ----------
  putEdit(k, id) { if (this.on) this.root.child('w/e/' + k.replace(/,/g, '_')).set(id).catch(() => {}); }
  listenEdits(onEdit) {
    if (!this.on) return;
    const h = c => onEdit(c.key.replace(/_/g, ','), c.val());
    this.root.child('w/e').on('child_added', h);
    this.root.child('w/e').on('child_changed', h);
  }

  // ---------- いっしょに遊んでいる人 ----------
  presence(getPos) {
    if (!this.on) return;
    const pRef = this.root.child('room/p');
    const myP = pRef.child(this.me);
    myP.onDisconnect().remove();
    window.addEventListener('pagehide', () => { try { myP.remove(); } catch (e) {} });
    let lastStr = '';
    setInterval(() => {
      const p = getPos();
      const d = { n: this.name, x: +p.x.toFixed(2), y: +p.y.toFixed(2), z: +p.z.toFixed(2), r: +p.yaw.toFixed(2), t: firebase.database.ServerValue.TIMESTAMP };
      const s = [d.x, d.y, d.z, d.r].join();
      if (s === lastStr) return; lastStr = s;
      myP.set(d).catch(() => {});
    }, 250);
    const upd = c => { if (c.key !== this.me && c.val()) this.others.set(c.key, c.val()); };
    pRef.on('child_added', upd); pRef.on('child_changed', upd);
    pRef.on('child_removed', c => this.others.delete(c.key));
  }

  changeFamily() { ls.del(FAM_KEY); ls.del(SLOT_KEY); ls.del(SLOTNAME_KEY); location.reload(); }
  async changePlayer(flush) { await flush(); await this.send(); ls.del(SLOT_KEY); ls.del(SLOTNAME_KEY); location.reload(); }
}
