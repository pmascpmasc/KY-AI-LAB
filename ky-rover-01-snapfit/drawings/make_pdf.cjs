// 把 drawings/drawings.html 轉成逐頁 PDF（A3 橫式）。用法：node drawings/make_pdf.cjs [concept|sweep]
const { chromium } = require('playwright'), path = require('path');
(async () => {
  const design = process.argv[2] || 'concept', b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader'] }), pg = await b.newPage();
  pg.on('pageerror', e => console.log('page error:', String(e)));
  await pg.goto('file://' + path.join(__dirname, 'drawings.html') + '?design=' + design);
  await pg.waitForFunction(() => window.__done, null, { timeout: 600000 }); await pg.evaluate(() => document.fonts.ready);
  const out = path.join(__dirname, `ky-rover-01-${design}-drawings.pdf`);
  await pg.pdf({ path: out, width: '420mm', height: '297mm', printBackground: true, preferCSSPageSize: true });
  console.log(out, await pg.evaluate(() => window.__done), 'pages');
  if (process.argv[3]) for (const n of process.argv[3].split(',')) await (await pg.$(`.sheet:nth-of-type(${n})`)).screenshot({ path: path.join(process.argv[4] || __dirname, `sheet-${n}.png`) });
  await b.close();
})();
