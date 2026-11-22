// 把展示頁打包成單一離線 HTML：three.js、模型 (GLB)、零件清單與字型都在檔案裡。
// node build.mjs  ->  ../out/shalun_ky_rover.html（完整文件）與 dist/page.html（發佈用片段）
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const ROOT = dirname(fileURLToPath(import.meta.url));
// 「3D 檔」分頁的 GitHub 連結指向建置時所在的分支（原始檔要在這個分支上、而且已經 push，連結才開得了）
let branch = 'master';
try { branch = execFileSync('git', ['-C', ROOT, 'rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).trim() || branch; } catch { /* 不在 git 裡就用 master */ }
const res = await build({
  entryPoints: [resolve(ROOT, 'src/main.js')], bundle: true, format: 'esm', minify: true, write: false,
  target: 'es2022', legalComments: 'none', define: { __SRC_BRANCH__: JSON.stringify(branch) }, loader: { '.bin': 'base64', '.jpg': 'dataurl' },
});
const js = res.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const font = (f) => readFileSync(resolve(ROOT, 'fonts', f)).toString('base64');
// Unbounded 與 Space Grotesk（SIL OFL，拉丁子集）；中文走系統字型。
const fonts = `@font-face{font-family:'Unbounded';font-weight:500 800;font-display:swap;src:url(data:font/woff2;base64,${font('Unbounded-latin.woff2')}) format('woff2')}
@font-face{font-family:'Space Grotesk';font-weight:400 700;font-display:swap;src:url(data:font/woff2;base64,${font('SpaceGrotesk-latin.woff2')}) format('woff2')}`;
const src = readFileSync(resolve(ROOT, 'src/page.html'), 'utf8');
const tail = (code) => `<!-- three.js (MIT) 已打包於下方。呈現手法參考 Kaivenofficial/snapfit (MIT)。 -->\n<script type="module">${code}</script>\n`;

// 離線版：字型內嵌，單一檔案不需連網。
const offline = src.replace('/*FONTS*/', fonts) + tail(js);
const cut = offline.indexOf('<div id="app">');
const full = `<!doctype html>\n<html lang="zh-Hant">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<style>body{margin:0;font-size:14px}</style>\n${offline.slice(0, cut)}</head>\n<body>\n${offline.slice(cut)}</body>\n</html>\n`;

// 發佈版：公開分享前平台會審查頁面內嵌的檔案，只接受 JPEG/PNG/GIF/WebP、MP4/WebM、MP3/WAV。
// 所以字型改由 Google Fonts 載入，並拿掉 three.js GLTFLoader 偵測 AVIF/WebP 支援用的測試圖（模型沒有貼圖，用不到）。
const GFONTS = '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@400..700&family=Unbounded:wght@500..800&display=swap">';
const META = '<meta name="claude:viewport-fit-sides" content="cover">';
if (!src.includes(META)) throw new Error('page.html 少了 viewport-fit-sides 的 meta，無法插入字型連結');
const page = src.replace('/*FONTS*/', '').replace(META, `${META}\n${GFONTS}`)
  + tail(js.replace(/data:image\/(avif|webp);base64,[A-Za-z0-9+/=]+/g, ''));
const embedded = (page.match(/data:[\w.+-]+\/[\w.+-]+;base64,/g) || []).filter((d) => !/^data:image\/(jpeg|png|gif|webp);/.test(d));   // 圖片可以內嵌
if (embedded.length) throw new Error(`發佈版仍內嵌檔案，公開分享會被擋：${[...new Set(embedded)].join(' ')}`);
mkdirSync(resolve(ROOT, 'dist'), { recursive: true });
writeFileSync(resolve(ROOT, 'dist/page.html'), page);
writeFileSync(resolve(ROOT, '../out/shalun_ky_rover.html'), full);
console.log(`shalun_ky_rover.html ${(full.length / 1024).toFixed(0)} KB`);
