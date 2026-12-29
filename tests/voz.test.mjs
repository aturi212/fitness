// Cómo se junta lo dictado: sale del propio index.html.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const src = html.split('// <voz>')[1].split('// </voz>')[0].replace(/^.*\n/, '');
const { vozNueva, vozSuma, vozTexto } = new Function(`${src}; return { vozNueva, vozSuma, vozTexto };`)();
const dicta = (...trozos) => vozTexto(trozos.reduce((v, t) => vozSuma(v, typeof t === 'string' ? { texto: t } : t), vozNueva()));

test('la frase que crece o se corrige no se repite', () => {
  assert.equal(dicta('Quita', 'Quita el', 'Quita el press', { texto: 'Quita el press banca.', cierre: true }), 'Quita el press banca.');
});
test('tras una pausa empieza de cero y no se pierde lo anterior', () => {
  assert.equal(dicta({ texto: 'Quita el press banca.', cierre: true }, 'Y', 'Y pon', 'Y pon dominadas'), 'Quita el press banca. Y pon dominadas');
  assert.equal(dicta('Quita el press banca', 'Y', 'Y pon dominadas'), 'Quita el press banca Y pon dominadas');
});
test('dos frases que empiezan igual son dos', () => {
  assert.equal(dicta({ texto: 'Cambia el lunes por el martes.', cierre: true }, 'Cambia', 'Cambia el sábado'), 'Cambia el lunes por el martes. Cambia el sábado');
});
test('si el cierre trae el texto entero otra vez, no se duplica', () => {
  assert.equal(dicta({ texto: 'Hoy he dormido mal.', cierre: true }, { texto: 'Hoy he dormido mal.', cierre: true }, { cierre: true }), 'Hoy he dormido mal.');
});
