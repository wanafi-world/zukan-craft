// セーブ：いまは端末の中（localStorage）だけ。Firebase の住所が決まったらクラウド保存と同時プレイを足す
export class Save {
  constructor(prefix) { this.key = prefix; this.timer = 0; this.lastJson = ''; this.savedAt = 0; }
  load() {
    try { const s = localStorage.getItem(this.key); if (!s) return null; const o = JSON.parse(s); this.savedAt = o.savedAt || 0; return o; }
    catch (e) { console.warn('load failed', e); return null; }
  }
  write(obj) {
    obj.savedAt = Date.now();
    const json = JSON.stringify(obj);
    if (json === this.lastJson) return;
    try { localStorage.setItem(this.key, json); this.lastJson = json; this.savedAt = obj.savedAt; }
    catch (e) { console.warn('save failed', e); }
  }
  // 何かが変わったら1秒後にまとめて保存
  persist(obj) { clearTimeout(this.timer); this.timer = setTimeout(() => this.write(obj), 1000); }
  flush(obj) { clearTimeout(this.timer); this.write(obj); }
  renderPanel(el) {
    const t = this.savedAt ? new Date(this.savedAt).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ';
    const cloud = window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.databaseURL;
    el.innerHTML = `<p>✅ この iPad に保存ずみ（${t}）</p>
      <p class="small">${cloud ? '☁️ クラウド保存の準備中です。' : '☁️ クラウド保存と同時プレイは、Firebase の準備ができたら使えるようになります。'}</p>
      <div class="row"><button class="btn" id="resetWorld">🗑️ 新しいワールドで始める</button></div>`;
    el.querySelector('#resetWorld').onclick = () => {
      if (confirm('いまのワールドを消して、新しいワールドを作りますか？')) { localStorage.removeItem(this.key); this.lastJson = 'x'; this.write = () => {}; location.reload(); }
    };
    if (window.zukanAddUpdateButton) window.zukanAddUpdateButton(el);
  }
}
