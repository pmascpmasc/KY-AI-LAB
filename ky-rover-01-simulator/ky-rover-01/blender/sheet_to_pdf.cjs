// Turns a drawing SVG into an A2 PDF and a PNG preview with a headless Chromium (needs the `playwright` package).
//   node sheet_to_pdf.cjs out/sweep/ky-rover-01-sweep-drawing.svg
const {chromium} = require('playwright');
const fs = require('fs');
(async () => {
  const svgPath = process.argv[2];
  const svg = fs.readFileSync(svgPath, 'utf8');
  const b = await chromium.launch();
  const p = await b.newPage({viewport: {width: 2376, height: 1680}});
  await p.setContent(`<html><body style="margin:0;background:#fff">${svg.replace('width="594mm" height="420mm"', 'width="2376" height="1680"')}</body></html>`);
  await p.screenshot({path: svgPath.replace(/\.svg$/, '.png')});
  await p.setContent(`<html><head><style>@page{size:594mm 420mm;margin:0}body{margin:0}</style></head><body>${svg}</body></html>`);
  await p.pdf({path: svgPath.replace(/\.svg$/, '.pdf'), width: '594mm', height: '420mm', printBackground: true});
  await b.close();
  console.log('wrote', svgPath.replace(/\.svg$/, '.pdf'), 'and .png');
})();
