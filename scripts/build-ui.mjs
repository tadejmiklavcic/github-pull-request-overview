import { build } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdir, copyFile } from 'node:fs/promises';
await mkdir('dist/public/assets', { recursive: true });
await build({entryPoints:['web/main.tsx'],bundle:true,minify:true,outfile:'dist/public/assets/app.js',jsx:'automatic',tsconfig:'tsconfig.web.json',target:['es2022']});
execFileSync(process.execPath,['node_modules/tailwindcss/lib/cli.js','-i','web/styles.css','-o','dist/public/assets/app.css','--minify'],{stdio:'inherit'});
await copyFile('index.html','dist/public/index.html');
