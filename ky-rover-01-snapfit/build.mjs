// 把 src/ 與 three.js 打包成單一離線 HTML：ky-rover-01.html
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const out = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, write: false, loader: { '.jpg': 'dataurl' }, legalComments: 'none' });
const js = out.outputFiles[0].text.replaceAll('</script', '<\\/script');
const page = readFileSync('src/page.html', 'utf8').replace('<!--SCRIPT-->', () => `<script>${js}</script>`);
const head = '<!doctype html><html lang="zh-Hant"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><style>body{margin:0}[hidden]{display:none!important}</style></head><body>\n';
writeFileSync('ky-rover-01.html', head + page + '\n</body></html>\n');
if (process.argv[2]) writeFileSync(process.argv[2], page); // 不含外層骨架的版本
// 圖冊頁面（drawings/drawings.html，用 drawings/make_pdf.cjs 轉成 PDF）
const dr = await build({ entryPoints: ['src/drawings.js'], bundle: true, format: 'iife', minify: true, write: false, legalComments: 'none' });
writeFileSync('drawings/drawings.html', readFileSync('src/drawings.html', 'utf8').replace('<!--SCRIPT-->', () => `<script>${dr.outputFiles[0].text.replaceAll('</script', '<\\/script')}</script>`));
console.log('ky-rover-01.html', (Buffer.byteLength(head + page) / 1024).toFixed(0), 'KB');
