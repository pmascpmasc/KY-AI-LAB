// 把展示頁打包成單一離線 HTML：three.js、模型 (GLB)、零件清單與字型都在檔案裡。
// node build.mjs  ->  ../out/tank600_snapfit.html（完整文件）與 dist/page.html（發佈用片段）
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const res = await build({
  entryPoints: [resolve(ROOT, 'src/main.js')], bundle: true, format: 'esm', minify: true, write: false,
  target: 'es2022', legalComments: 'none', loader: { '.glb': 'base64' },
});
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const font = (f) => readFileSync(resolve(ROOT, 'fonts', f)).toString('base64');
// Unbounded 與 Space Grotesk（SIL OFL，拉丁子集）；中文走系統字型。
const fonts = `@font-face{font-family:'Unbounded';font-weight:500 800;font-display:swap;src:url(data:font/woff2;base64,${font('Unbounded-latin.woff2')}) format('woff2')}
@font-face{font-family:'Space Grotesk';font-weight:400 700;font-display:swap;src:url(data:font/woff2;base64,${font('SpaceGrotesk-latin.woff2')}) format('woff2')}`;
const page = readFileSync(resolve(ROOT, 'src/page.html'), 'utf8').replace('/*FONTS*/', fonts)
  + `<!-- three.js (MIT) 已打包於下方。呈現手法參考 Kaivenofficial/snapfit (MIT)。 -->\n<script type="module">${js}</script>\n`;
const [head, body] = [page.slice(0, page.indexOf('<div id="stage">')), page.slice(page.indexOf('<div id="stage">'))];
const full = `<!doctype html>\n<html lang="zh-Hant">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<style>body{margin:0;font-size:14px}</style>\n${head}</head>\n<body>\n${body}</body>\n</html>\n`;
mkdirSync(resolve(ROOT, 'dist'), { recursive: true });
writeFileSync(resolve(ROOT, 'dist/page.html'), page);
writeFileSync(resolve(ROOT, '../out/tank600_snapfit.html'), full);
console.log(`tank600_snapfit.html ${(full.length / 1024).toFixed(0)} KB`);
