// 把 out/sheets/*.svg 合成一份 A3 PDF（一頁一張）；加 --png 3,5,9 另存指定頁的 PNG 預覽到 out/sheets/。
// node tank600r/cad/render_pdf.cjs [--png 頁碼,頁碼...]     需要 playwright 與 Chromium
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const dir = path.resolve(__dirname, '../out/sheets');
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.svg')).sort();
  const svgs = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8'));
  const css = '@page{size:420mm 297mm;margin:0}html,body{margin:0}svg{display:block;width:420mm;height:297mm;page-break-after:always}';
  const html = '<!doctype html><meta charset="utf-8"><style>' + css + '</style>' + svgs.join('');
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1588, height: 1123 }, deviceScaleFactor: 1.5 });
  await page.setContent(html, { waitUntil: 'load' });
  const out = path.resolve(__dirname, '../out/TANK600R_drawings.pdf');
  await page.pdf({ path: out, width: '420mm', height: '297mm', printBackground: true });
  const i = process.argv.indexOf('--png');
  if (i > 0) {
    const els = await page.locator('svg').all();
    for (const n of process.argv[i + 1].split(',').map(Number)) {
      if (els[n - 1]) await els[n - 1].screenshot({ path: path.join(dir, 'p' + String(n).padStart(3, '0') + '.png') });
    }
  }
  await browser.close();
  console.log(files.length + ' 頁 → ' + out + '（' + (fs.statSync(out).size / 1e6).toFixed(1) + ' MB）');
})();
