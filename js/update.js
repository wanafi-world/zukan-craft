// 新しい版のおしらせと「🔄 更新」（いきもの採集 3D と同じしくみ）
(function(){
  'use strict';
  const meta = document.querySelector('meta[name="zukan-build"]');
  const BUILD = meta ? meta.content : '';
  let shown = false, newV = '';
  function saveThenReload(v){
    try{ window.dispatchEvent(new Event('pagehide')); }catch(e){}
    try{ document.dispatchEvent(new Event('visibilitychange')); }catch(e){}
    const b = document.getElementById('zkUpd'); if(b){ b.textContent = '⏳ 保存して更新しています…'; b.disabled = true; }
    setTimeout(() => { location.replace(location.pathname + '?v=' + encodeURIComponent(v || Date.now().toString(36))); }, 1800);
  }
  function showBtn(){
    if(shown) return; shown = true;
    const b = document.createElement('button');
    b.id = 'zkUpd'; b.className = 'btn';
    b.style.cssText = 'position:fixed;left:50%;top:10px;transform:translateX(-50%);z-index:95;padding:8px 16px;font-size:18px;background:#a7d46a';
    b.textContent = '🆕 新しい版があります・タップで更新';
    b.onclick = () => saveThenReload(newV);
    document.body.appendChild(b);
  }
  async function check(){
    if(BUILD === 'dev') return;
    try{
      const j = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then(r => r.json());
      if(j && j.v && BUILD && j.v !== BUILD){ newV = j.v; showBtn(); }
    }catch(e){}
  }
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'visible') check(); });
  setInterval(check, 5 * 60 * 1000);
  setTimeout(check, 8000);
  window.zukanAddUpdateButton = function(sec){
    const d = document.createElement('div'); d.style.marginTop = '10px';
    d.innerHTML = '<button class="btn" style="font-size:16px">🔄 ゲームを更新する（保存してから読みなおす）</button> <small style="color:#6a5a3a">版 ' + BUILD + '</small>';
    sec.appendChild(d);
    d.querySelector('button').onclick = () => saveThenReload(newV);
  };
})();
