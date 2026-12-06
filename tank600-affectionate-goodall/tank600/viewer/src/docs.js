// 「設計圖」與「3D 檔」兩個分頁。
// 圖檔、PDF、zip 不在頁面裡，放在頁面旁邊的 files/：發佈時一起上傳；離線版要和 files/ 放在同一個資料夾
// （viewer/tools/collect_files.py 產生）。清單（圖名、檔名、大小）在 files_manifest.json。
import MANIFEST from './files_manifest.json';
import { zipStore } from './export_glb.js';

const $ = (s) => document.querySelector(s);
const mb = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const BASE = 'files/';
const CAR_OF = { std: 'std', RD: 'RD', RE: 'RE', KYC: 'KYC', KYS: 'KYS', M4: 'M4' };   // 3D 檔的包 → 組裝頁的車款

// 原始檔在 GitHub 上的位置（KY-AI-LAB repo 的 main 分支）。repo 是私有的，要有讀取權限才開得了。
// 清單裡的路徑是相對於這個模組（tank600-affectionate-goodall/）；
// 帶「（xxx 分支）」的是 KY ROVER-01 的檔案，在 KY-AI-LAB 裡放在 ky-rover-01-snapfit/。
const REPO_URL = 'https://github.com/pmascpmasc/KY-AI-LAB';
const SRC_BRANCH = 'main';
function srcLink(f) {
  const m = /^(.*?)（(.+?) 分支）$/.exec(f.path);
  const path = (m ? 'ky-rover-01-snapfit/' : 'tank600-affectionate-goodall/') + (m ? m[1] : f.path);
  return `<small><a href="${REPO_URL}/blob/${SRC_BRANCH}/${esc(path)}" target="_blank" rel="noopener">${esc(path)}</a></small>`;
}
const HOSTED = !!window.claude?.use;      // 發佈在 claude.ai 上（有平台的下載功能）；否則是離線版
// 存檔：發佈版要經過平台的下載功能（會先問使用者）；離線版讓瀏覽器直接下載。
// src 是頁面旁邊的檔案路徑，或一個產生 Blob 的函式。
async function saveFile(src, filename, say) {
  const blobOf = async () => {
    if (typeof src === 'function') return src();
    const res = await fetch(src);
    if (!res.ok) throw new Error(`讀不到檔案（${res.status}）`);
    return res.blob();
  };
  try {
    if (!HOSTED) {
      const a = document.createElement('a');
      a.href = typeof src === 'function' ? URL.createObjectURL(await src()) : src;
      a.download = filename;
      document.body.append(a); a.click(); a.remove();
      say('');
      return;
    }
    say('準備中…');
    const dl = await window.claude.use('downloads');
    if (!dl) { say('這個檢視方式不能下載檔案。'); return; }
    await dl.save({ filename, data: await blobOf() });
    say('已交給裝置儲存。');
  } catch (e) {
    say(e?.code === 'declined' ? '已取消。' : e?.code === 'too_large' ? '檔案太大，這裡存不了。' : e?.code === 'rate_limited' ? '請稍候再試。' : `下載失敗：${e?.message || e?.code || '原因不明'}`);
  }
}

export function initDocs({ showCar, exportCar }) {
  // ---------------------------------------------------------------- 設計圖
  const view = $('#drawView');
  const img = $('#drawImg');
  const sel = $('#drawSel');
  const list = $('#drawList');
  const V = { s: 1, x: 0, y: 0, fit: 1 };
  let cur = MANIFEST.sets[0];
  let idx = 0;
  let opened = false;

  const apply = () => { img.style.transform = `translate(${V.x}px, ${V.y}px) scale(${V.s})`; };
  const fit = () => {
    const w = view.clientWidth;
    const h = view.clientHeight;
    if (!img.naturalWidth || !w || !h) return;
    V.fit = Math.min((w - 16) / img.naturalWidth, (h - 16) / img.naturalHeight);
    V.s = V.fit;
    V.x = (w - img.naturalWidth * V.s) / 2;
    V.y = (h - img.naturalHeight * V.s) / 2;
    apply();
  };
  const zoomAt = (k, cx, cy) => {
    const s = Math.min(Math.max(V.s * k, V.fit * 0.8), Math.max(V.fit * 12, 2));
    V.x = cx - (cx - V.x) * (s / V.s);
    V.y = cy - (cy - V.y) * (s / V.s);
    V.s = s;
    apply();
  };
  const zoomMid = (k) => zoomAt(k, view.clientWidth / 2, view.clientHeight / 2);

  const show = (i) => {
    idx = Math.min(Math.max(i, 0), cur.sheets.length - 1);
    const [no, title] = cur.sheets[idx];
    view.dataset.state = 'load';
    $('#drawState').textContent = '載入中…';
    img.alt = `${cur.name}　${no}　${title}`;
    img.src = `${BASE}draw/${cur.id}/${String(idx + 1).padStart(3, '0')}.webp`;
    sel.value = String(idx);
    $('#drawPos').textContent = `${idx + 1}／${cur.sheets.length}`;
    $('#drawPrev').disabled = idx === 0;
    $('#drawNext').disabled = idx === cur.sheets.length - 1;
    for (const b of list.querySelectorAll('button')) {
      const on = Number(b.dataset.i) === idx;
      b.setAttribute('aria-current', on);
      if (on && opened) b.scrollIntoView({ block: 'nearest' });
    }
  };
  const setSet = (id) => {
    cur = MANIFEST.sets.find((s) => s.id === id) || MANIFEST.sets[0];
    for (const b of document.querySelectorAll('#drawSets button')) b.setAttribute('aria-pressed', b.dataset.set === cur.id);
    $('#drawNote').textContent = `${cur.sheets.length} 張。${cur.note}`;
    $('#drawPdf').textContent = `下載整本 PDF（${mb(cur.size)}）`;
    $('#drawMsg').textContent = '';
    sel.innerHTML = cur.sheets.map(([no, t], i) => `<option value="${i}">${i + 1}. ${esc(no)}　${esc(t)}</option>`).join('');
    list.innerHTML = cur.sheets.map(([no, t], i) => `<li><button data-i="${i}"><span class="num">${esc(no)}</span><span>${esc(t)}</span></button></li>`).join('');
    list.scrollTop = 0;
    if (opened) show(0); else idx = 0;
  };

  $('#drawSets').innerHTML = MANIFEST.sets.map((s) => `<button data-set="${s.id}" aria-pressed="false">${esc(s.name)}</button>`).join('');
  $('#drawSets').addEventListener('click', (e) => { const b = e.target.closest('button[data-set]'); if (b) setSet(b.dataset.set); });
  list.addEventListener('click', (e) => { const b = e.target.closest('button[data-i]'); if (b) show(Number(b.dataset.i)); });
  sel.addEventListener('change', () => show(Number(sel.value)));
  $('#drawPrev').addEventListener('click', () => show(idx - 1));
  $('#drawNext').addEventListener('click', () => show(idx + 1));
  $('#drawIn').addEventListener('click', () => zoomMid(1.5));
  $('#drawOut').addEventListener('click', () => zoomMid(1 / 1.5));
  $('#drawFit').addEventListener('click', fit);
  $('#drawPdf').addEventListener('click', () => saveFile(`${BASE}pdf/${cur.pdf}`, cur.pdf, (m) => { $('#drawMsg').textContent = m; }));
  $('#draw').addEventListener('keydown', (e) => {
    if (e.target.tagName === 'SELECT') return;
    if (e.key === 'ArrowRight') show(idx + 1); else if (e.key === 'ArrowLeft') show(idx - 1);
  });
  img.addEventListener('load', () => { view.dataset.state = 'ok'; $('#drawState').textContent = '拖曳移動・滾輪或兩指縮放'; fit(); });
  img.addEventListener('error', () => { view.dataset.state = 'err'; $('#drawState').textContent = '圖檔載入失敗。離線版需要旁邊的 files 資料夾（執行 viewer/tools/collect_files.py 產生）。'; });

  // 拖曳平移、滾輪與兩指縮放
  const pts = new Map();
  let pinch = 0;
  view.addEventListener('pointerdown', (e) => { view.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; });
  view.addEventListener('pointermove', (e) => {
    const p = pts.get(e.pointerId);
    if (!p) return;
    if (pts.size === 1) { V.x += e.clientX - p[0]; V.y += e.clientY - p[1]; apply(); }
    pts.set(e.pointerId, [e.clientX, e.clientY]);
    if (pts.size === 2) {
      const [a, b] = [...pts.values()];
      const r = view.getBoundingClientRect();
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) zoomAt(d / pinch, (a[0] + b[0]) / 2 - r.left, (a[1] + b[1]) / 2 - r.top);
      pinch = d;
    }
  });
  const up = (e) => { pts.delete(e.pointerId); pinch = 0; };
  view.addEventListener('pointerup', up);
  view.addEventListener('pointercancel', up);
  view.addEventListener('wheel', (e) => { e.preventDefault(); const r = view.getBoundingClientRect(); zoomAt(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
  new ResizeObserver(() => { if (Math.abs(V.s - V.fit) < 1e-6 || !opened) fit(); }).observe(view);
  setSet(MANIFEST.sets[0].id);

  // ---------------------------------------------------------------- 3D 檔
  // 每台車一張卡：原始檔清單（路徑連到 GitHub 上的檔案頁）、由頁面模型轉出的 GLB、離線版另有原始檔 zip
  $('#packList').innerHTML = MANIFEST.packs.map((p) => `<article class="pack">
    <header><h3>${esc(p.name)}</h3></header>
    <div class="tbl"><table><thead><tr><th>原始檔</th><th>大小</th><th>內容</th></tr></thead><tbody>${p.items.map((f) => `<tr><td class="fn">${esc(f.name)}${srcLink(f)}</td><td class="num">${mb(f.size)}</td><td>${esc(f.desc)}</td></tr>`).join('')}</tbody></table></div>
    <div class="row">${CAR_OF[p.id] ? `<button class="primary" data-glb="${CAR_OF[p.id]}" data-name="${esc(p.zip.replace(/_(3D|blend)\.zip$/, ''))}">下載 GLB（zip）</button>` : ''}${HOSTED ? '' : `<button data-zip="${esc(p.zip)}">原始檔 zip（${mb(p.size)}）</button>`}${CAR_OF[p.id] ? `<button data-show="${CAR_OF[p.id]}">在組裝頁看這台車</button>` : ''}<span class="hint" aria-live="polite"></span></div>
  </article>`).join('');
  $('#packList').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const say = (m) => { b.parentElement.querySelector('.hint').textContent = m; };
    if (b.dataset.zip) saveFile(`${BASE}3d/${b.dataset.zip}`, b.dataset.zip, say);
    if (b.dataset.show) showCar(b.dataset.show);
    if (b.dataset.glb) {
      const name = b.dataset.name;
      say('轉檔中…');
      saveFile(async () => zipStore([{ name: `${name}.glb`, data: new Uint8Array(await exportCar(b.dataset.glb)) }]), `${name}_glb.zip`, say);
    }
  });

  return {
    // 第一次打開設計圖分頁才載入第一張圖
    open(name) { if (name === 'draw' && !opened) { opened = true; show(idx); } else if (name === 'draw') fit(); },
  };
}
