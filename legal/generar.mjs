// Genera privacidad.html, terminos.html y soporte.html a partir de legal/*.txt.
// Los datos del titular van en legal/datos.json (sale publicado en la web):
//   {"FECHA":"…","TITULAR":"…","NIF":"…","DOMICILIO":"…","CORREO":"…","PROVEEDOR_CORREO":"…"}
// Sin ese fichero, o si falta alguno, no escribe nada: nunca sale una página a medias.
// Con --borrador <carpeta> las escribe allí con los huecos a la vista.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const aqui = dirname(fileURLToPath(import.meta.url));
const borrador = process.argv[2] === '--borrador' ? process.argv[3] : null;
const fichero = join(aqui, 'datos.json');
const datos = existsSync(fichero) ? JSON.parse(readFileSync(fichero, 'utf8')) : {};
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const linea = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
const paginas = ['privacidad', 'terminos', 'soporte'].map((n) => {
  const txt = readFileSync(join(aqui, `${n}.txt`), 'utf8').replace(/\{\{(\w+)\}\}/g, (h, k) => datos[k] || h);
  let html = '', lista = false, titulo = '';
  for (const l of txt.split('\n').filter((x) => x.trim())) {
    const item = l.startsWith('- ');
    if (item !== lista) { html += item ? '<ul>\n' : '</ul>\n'; lista = item; }
    if (item) html += `<li>${linea(l.slice(2))}</li>\n`;
    else if (l.startsWith('# ')) { titulo = l.slice(2); html += `<h1>${linea(titulo)}</h1>\n`; }
    else if (l.startsWith('## ')) html += `<h2>${linea(l.slice(3))}</h2>\n`;
    else if (l.startsWith('> ')) html += `<p class="fecha">${linea(l.slice(2))}</p>\n`;
    else html += `<p>${linea(l)}</p>\n`;
  }
  if (lista) html += '</ul>\n';
  return { n, faltan: [...new Set(html.match(/\{\{\w+\}\}/g) || [])], html: `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
<meta name="theme-color" content="#0B0B0A" />
<title>${esc(titulo)} · ONIX</title>
<link rel="icon" href="./icon.svg" />
<!-- Generado por legal/generar.mjs: el texto se cambia en legal/${n}.txt -->
<style>
  * { box-sizing: border-box; }
  body { margin: 0; background: #0B0B0A; color: #BDB9B2; font: 400 16px/1.6 -apple-system, 'Helvetica Neue', Arial, sans-serif; }
  main { max-width: 640px; margin: 0 auto; padding: 48px 20px 72px; }
  .marca { font-weight: 800; letter-spacing: .04em; margin: 0 0 36px; color: #ECE8E1; }
  h1 { font-size: 34px; line-height: 1.1; letter-spacing: -.02em; margin: 0 0 14px; color: #ECE8E1; }
  h2 { font-size: 19px; line-height: 1.3; margin: 36px 0 8px; color: #ECE8E1; }
  p { margin: 0 0 12px; }
  ul { margin: 0 0 12px; padding-left: 20px; }
  li { margin-bottom: 8px; }
  b, a { color: #ECE8E1; }
  a { text-underline-offset: 3px; }
  .fecha { font-size: 14px; }
</style>
</head>
<body>
<main>
<p class="marca">ONIX</p>
${html}</main>
</body>
</html>
` };
});
const faltan = [...new Set(paginas.flatMap((p) => p.faltan))];
if (faltan.length && !borrador) { console.error(`No se ha escrito nada. Falta en legal/datos.json: ${faltan.join(', ')}`); process.exit(1); }
const destino = borrador || join(aqui, '..');
mkdirSync(destino, { recursive: true });
for (const p of paginas) writeFileSync(join(destino, `${p.n}.html`), p.html);
console.log(`Escritas en ${destino}${faltan.length ? ` (borrador, falta ${faltan.join(', ')})` : ''}`);
