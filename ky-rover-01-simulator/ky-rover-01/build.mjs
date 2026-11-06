// Bundles src/main.js with three.js into one offline HTML page: dist/ky-rover-01.html.
import {build} from 'esbuild';
import {mkdirSync, writeFileSync} from 'node:fs';

const out = await build({entryPoints: ['src/main.js'], bundle: true, minify: true, format: 'iife', target: 'es2020', write: false, legalComments: 'none'});
const js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const html = `<!doctype html>
<html lang="zh-Hant">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>KY ROVER-01 爬階模擬器</title>
<meta name="description" content="KY ROVER-01 自主越野車概念：可操作的 3D 爬階模擬器（尺寸為假設值，待工程驗證）">
</head>
<body>
<div id="app"></div>
<script>${js}</script>
</body>
</html>
`;
mkdirSync('dist', {recursive: true});
writeFileSync('dist/ky-rover-01.html', html);
console.log(`dist/ky-rover-01.html  ${(html.length / 1024).toFixed(0)} KB`);
