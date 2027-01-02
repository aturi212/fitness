// Prepara www/ para la app de iPhone a partir de la web, que sigue siendo la
// única fuente (../index.html). Cambia solo lo que dentro de una app no puede
// venir de internet: la librería de Supabase, la letra y el service worker.
// Si un reemplazo no encuentra su sitio, falla: mejor aquí que en el móvil.
import { build } from 'esbuild';
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const raiz = join(aqui, '..');
const www = join(aqui, 'www');

await rm(www, { recursive: true, force: true });
await mkdir(join(www, 'fuentes'), { recursive: true });
await cp(join(raiz, 'data'), join(www, 'data'), { recursive: true });
for (const f of ['icon.svg', 'icon-180.png', 'icon-192.png']) await cp(join(raiz, f), join(www, f));

const letra = join(aqui, 'node_modules/@fontsource-variable/archivo');
for (const f of ['latin', 'latin-ext']) {
  await cp(join(letra, `files/archivo-${f}-standard-normal.woff2`), join(www, `fuentes/archivo-${f}.woff2`));
}
await cp(join(letra, 'LICENSE'), join(www, 'fuentes/LICENSE'));

const paquete = { bundle: true, minify: true, target: 'safari16', absWorkingDir: aqui };
await build({ ...paquete, format: 'esm', outfile: join(www, 'supabase.js'),
  stdin: { contents: "export { createClient } from '@supabase/supabase-js';", resolveDir: aqui } });
await build({ ...paquete, format: 'iife', entryPoints: [join(aqui, 'nativo.js')], outfile: join(www, 'nativo.js') });

let html = await readFile(join(raiz, 'index.html'), 'utf8');
const cambiar = (que, busca, pone) => {
  const nuevo = html.replaceAll(busca, pone);
  if (nuevo === html) throw new Error(`preparar.mjs: no encuentro ${que} en index.html`);
  html = nuevo;
};
const cara = (archivo, rango) => `@font-face { font-family: 'Archivo'; font-weight: 100 900; font-stretch: 62% 125%; font-display: block;
    src: url(./fuentes/${archivo}.woff2) format('woff2'); unicode-range: ${rango}; }`;
const RANGO_LATIN = 'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD';
const RANGO_EXT = 'U+0100-02BA, U+02BD-02C5, U+02C7-02CC, U+02CE-02D7, U+02DD-02FF, U+1D00-1DBF, U+1E00-1E9F, U+1EF2-1EFF, U+2020, U+20A0-20AB, U+20AD-20C4, U+2113, U+2C60-2C7F, U+A720-A7FF';

cambiar('Supabase', 'https://esm.sh/@supabase/supabase-js@2', './supabase.js');
cambiar('esm.sh en la cabecera de seguridad', "'unsafe-inline' https://esm.sh;", "'unsafe-inline';");
cambiar('la hoja de Google Fonts', /<link href="https:\/\/fonts\.googleapis\.com[^>]*>/g,
  `<style>${cara('archivo-latin', RANGO_LATIN)}\n${cara('archivo-latin-ext', RANGO_EXT)}</style>`);
cambiar('los preconnect', /<link rel="preconnect"[^>]*>\n/g, '');
cambiar('la letra latina', /https:\/\/fonts\.gstatic\.com\/s\/archivo\/[^)]*LmvDIaI\.woff2/g, './fuentes/archivo-latin.woff2');
cambiar('la letra latina extendida', /https:\/\/fonts\.gstatic\.com\/s\/archivo\/[^)]*DIaK18A\.woff2/g, './fuentes/archivo-latin-ext.woff2');
cambiar('el manifest', /<link rel="manifest"[^>]*>\n/g, '');
cambiar('el service worker', "navigator.serviceWorker.register('./sw.js').catch(() => {});", '');
cambiar('el primer script', '<script src="./data/exercises.js"></script>',
  '<script src="./nativo.js"></script>\n<script src="./data/exercises.js"></script>');
if (process.env.DIAGNOSTICO) {
  cambiar('startSession', '  function startSession(routineId, aMano) {',
    '  window.__empezar = (id) => startSession(id);\n  function startSession(routineId, aMano) {');
  await build({ ...paquete, format: 'iife', entryPoints: [join(aqui, 'diagnostico.js')], outfile: join(www, 'diagnostico.js') });
  cambiar('el cierre', '</body>', '<script src="./diagnostico.js"></script>\n</body>');
}
const resto = html.match(/(?:src|href)=["']https?:[^"']+|url\(https?:[^)]+|from 'https?:[^']+/g)
  ?.filter((u) => !u.includes('youtube-nocookie.com'));
if (resto?.length) throw new Error(`preparar.mjs: queda código o letra de internet: ${resto.join(', ')}`);

await writeFile(join(www, 'index.html'), html);
console.log('www/ listo');
