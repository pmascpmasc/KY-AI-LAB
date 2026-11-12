// 把 out/tank600_drawing_*.svg 轉成一份 A3 PDF 與各張 PNG 預覽。
// node tank600/cad/render_drawings.cjs   （需要 playwright 與 Chromium）
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

(async () => {
  const out = path.resolve(__dirname, '../out');
  const sheets = ['tank600_drawing_1.svg', 'tank600_drawing_2.svg'].map((f) => fs.readFileSync(path.join(out, f), 'utf8'));
  const html = `<!doctype html><meta charset="utf-8"><style>@page{size:420mm 297mm;margin:0}html,body{margin:0}
    svg{display:block;width:420mm;height:297mm;page-break-after:always}</style>${sheets.join('')}`;
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1588, height: 1123 }, deviceScaleFactor: 2 });
  await page.setContent(html);
  await page.pdf({ path: path.join(out, 'tank600_drawings.pdf'), width: '420mm', height: '297mm', printBackground: true });
  const svgs = await page.$$('svg');
  for (let i = 0; i < svgs.length; i++) await svgs[i].screenshot({ path: path.join(out, `tank600_drawing_${i + 1}.png`) });
  await browser.close();
  console.log('wrote tank600_drawings.pdf + PNG previews');
})();
