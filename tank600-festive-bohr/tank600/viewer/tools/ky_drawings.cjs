// 重出 KY ROVER-01 兩本圖冊（原始概念、掃描建議）。
//   1. 取 claude/zealous-bohr-vtbhw4 分支建好的 drawings/drawings.html（圖是在瀏覽器裡由模型算出來的）；
//   2. 把樣式表的字級放大 1.2 倍（ky_drawings_font.patch）；
//   3. 把 tank600/cad/elec_ky.py 產生的 IEC 展開圖、端子台配線表、直接接線表、電氣元件表插到 E 系列（電路圖、線束表）後面，
//      重排頁次與封面目錄；
//   4. 印成 tank600/out/ky-rover-01-<版本>-drawings.pdf。
// 用法：python3 tank600/cad/elec_ky.py && node tank600/viewer/tools/ky_drawings.cjs [concept sweep] [--png 頁,頁 --dir 資料夾]
// 需要 playwright＋Chromium，以及本機有 origin/claude/zealous-bohr-vtbhw4（git fetch origin claude/zealous-bohr-vtbhw4）。
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '../../..'), OUT = path.resolve(__dirname, '../../out'), REF = 'origin/claude/zealous-bohr-vtbhw4';

function scaleFonts(html) {
  const minus = [], plus = [];
  let n = 0;
  const flush = () => {
    if (minus.length === plus.length) minus.forEach((m, i) => { if (html.includes(m)) { html = html.split(m).join(plus[i]); n++; } else console.log('  樣式表對不上：' + m.slice(0, 70)); });
    minus.length = plus.length = 0;
  };
  for (const ln of fs.readFileSync(path.join(__dirname, 'ky_drawings_font.patch'), 'utf8').split('\n')) {
    if (ln.startsWith('---') || ln.startsWith('+++')) continue;
    if (ln.startsWith('-')) { if (plus.length) flush(); minus.push(ln.slice(1)); } else if (ln.startsWith('+')) plus.push(ln.slice(1)); else flush();
  }
  flush();
  return [html, n];
}

(async () => {
  const args = process.argv.slice(2), png = args.indexOf('--png'), dir = args.indexOf('--dir');
  const designs = args.filter((a, i) => /^(concept|sweep)$/.test(a) && i !== png + 1);
  const pages = JSON.parse(fs.readFileSync(path.join(OUT, 'sheets/elec_ky.json'), 'utf8'));
  const [html, n] = scaleFonts(execFileSync('git', ['-C', REPO, 'show', REF + ':drawings/drawings.html'], { maxBuffer: 1 << 28 }).toString('utf8'));
  const tmp = path.join(OUT, 'sheets/ky_drawings.html');
  fs.writeFileSync(tmp, html);
  console.log(`樣式表放大了 ${n} 行；要插入 ${pages.length} 頁`);
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] });
  for (const design of designs.length ? designs : ['concept', 'sweep']) {
    const pg = await b.newPage();
    pg.on('pageerror', (e) => console.log('page error:', String(e)));
    await pg.goto('file://' + tmp + '?design=' + design);
    await pg.waitForFunction(() => window.__done, null, { timeout: 600000 });
    const total = await pg.evaluate((pages) => {
      const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
      const noOf = (s) => s.querySelector('.tb tr td.mono').textContent;
      const es = [...document.querySelectorAll('section.sheet')].filter((s) => /-E\d+$/.test(noOf(s)));
      const tpl = es[0], prefix = noOf(tpl).replace(/E\d+$/, '');
      let last = es[es.length - 1];
      for (const p of pages) {
        const s = tpl.cloneNode(true);
        for (const ch of [...s.children]) if (!ch.classList.contains('frame') && !ch.classList.contains('tb')) ch.remove();
        s.querySelector('.frame').insertAdjacentHTML('afterend', `<svg viewBox="0 0 420 297" style="position:absolute;inset:0;width:420mm;height:297mm" font-family="'Noto Sans TC','Noto Sans CJK TC','WenQuanYi Zen Hei',sans-serif">${p.svg}</svg>`);
        const rows = s.querySelectorAll('.tb tr');
        rows[0].querySelector('.big').textContent = p.title;
        rows[0].querySelector('td.mono').textContent = prefix + p.no;
        rows[1].querySelector('.sm').textContent = 'IEC 慣例；設備腳位留白，選定型號後填入';
        rows[1].querySelector('td.mono').textContent = '—';
        rows[2].querySelectorAll('td.mono').forEach((td) => { td.textContent = ''; });
        last.after(s);
        last = s;
      }
      const all = [...document.querySelectorAll('section.sheet')];
      all.forEach((s, i) => { const m = s.querySelectorAll('.tb tr')[2].querySelectorAll('td.mono'); m[m.length - 1].textContent = `${i + 1} / ${all.length}`; });
      const idx = document.getElementById('idx');
      const rows = [...idx.querySelectorAll('tr')].filter((tr) => tr.querySelector('td')).map((tr) => [...tr.querySelectorAll('td')].slice(0, 2).map((td) => td.textContent));
      const at = rows.map((r) => /^E\d+$/.test(r[0])).lastIndexOf(true);
      rows.splice(at + 1, 0, ...pages.map((p) => [p.no, p.title]));
      if (rows.length !== all.length - 1) throw new Error(`目錄 ${rows.length} 列、圖 ${all.length} 張，對不上`);
      const per = Math.ceil(rows.length / 4);
      let h = '';
      for (let c = 0; c < 4; c++) h += `<table><tr><th>圖號</th><th>名稱</th><th>頁</th></tr>${rows.slice(c * per, (c + 1) * per).map(([no, t], i) => `<tr><td class="mono">${no}</td><td>${esc(t)}</td><td class="mono">${c * per + i + 2}</td></tr>`).join('')}</table>`;
      idx.innerHTML = h;
      return all.length;
    }, pages);
    await pg.evaluate(() => document.fonts.ready);
    const out = path.join(OUT, `ky-rover-01-${design}-drawings.pdf`);
    await pg.pdf({ path: out, width: '420mm', height: '297mm', printBackground: true, preferCSSPageSize: true });
    console.log(`${design}：${total} 頁 → ${out}（${(fs.statSync(out).size / 1e6).toFixed(1)} MB）`);
    if (png > -1) for (const k of args[png + 1].split(',')) await (await pg.$(`.sheet:nth-of-type(${k})`)).screenshot({ path: path.join(dir > -1 ? args[dir + 1] : path.join(OUT, 'sheets'), `ky-${design}-${k}.png`) });
    await pg.close();
  }
  await b.close();
})();
