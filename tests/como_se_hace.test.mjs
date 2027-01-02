// «Cómo se hace»: el Coach busca el vídeo. node --test tests/como_se_hace.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { idYoutube, resolver } from '../supabase/functions/chat/ejercicio.ts';

const BUENO = 'https://www.youtube.com/watch?v=12AQkpfSN9E';
const res = (o, status = 200) => new Response(JSON.stringify(o), { status });
const busca = (...urls) => ({ type: 'web_search_tool_result', content: urls.map((url) => ({ type: 'web_search_result', url, title: 't' })) });
const dice = (input) => ({ type: 'tool_use', name: 'responder', id: 'x', input });
// Las respuestas de la API, en orden; oEmbed contesta `yt`
const falso = (respuestas, yt = 200) => {
  const cuerpos = [];
  const pedir = async (url, o) => {
    if (String(url).includes('oembed')) return res({ title: 'Remo con barra' }, yt);
    cuerpos.push(JSON.parse(o.body));
    return res(respuestas[cuerpos.length - 1]);
  };
  return { pedir, cuerpos };
};
const pide = (f, p = {}) => resolver({ nombre: 'Remo con barra', ...p }, { key: 'k', model: 'claude-sonnet-5-5', pedir: f.pedir });

test('devuelve el vídeo encontrado, con su título', async () => {
  const f = falso([{ stop_reason: 'tool_use', content: [busca(BUENO), dice({ estado: 'ok', texto: 'Así.', video_url: BUENO })] }]);
  assert.deepEqual(await pide(f), { estado: 'ok', texto: 'Así.', video: { url: BUENO, titulo: 'Remo con barra' } });
});
test('un vídeo que no salió en la búsqueda no se enseña', async () => {
  const f = falso([{ stop_reason: 'tool_use', content: [busca(BUENO), dice({ estado: 'ok', texto: 'Así.', video_url: 'https://youtu.be/inventado99' })] }]);
  assert.equal((await pide(f)).video, null);
});
test('un vídeo borrado no se enseña', async () => {
  const f = falso([{ stop_reason: 'tool_use', content: [busca(BUENO), dice({ estado: 'ok', texto: 'Así.', video_url: BUENO })] }], 404);
  assert.equal((await pide(f)).video, null);
});
test('«otro vídeo» no repite el que ya ha visto', async () => {
  const f = falso([{ stop_reason: 'tool_use', content: [busca(BUENO), dice({ estado: 'ok', texto: 'Así.', video_url: BUENO })] }]);
  assert.equal((await pide(f, { evitar: [BUENO] })).video, null);
});
test('si no sabe cuál es, pregunta', async () => {
  const f = falso([{ stop_reason: 'tool_use', content: [dice({ estado: 'duda', texto: '¿Con polea o con mancuernas?', video_url: '' })] }]);
  assert.equal((await pide(f)).estado, 'duda');
});
test('búsqueda en pausa: sigue donde lo dejó, con lo ya encontrado', async () => {
  const f = falso([{ stop_reason: 'pause_turn', content: [busca(BUENO)] }, { stop_reason: 'tool_use', content: [dice({ estado: 'ok', texto: 'Así.', video_url: BUENO })] }]);
  assert.equal((await pide(f, { foto: 'abc' })).video.url, BUENO);
  assert.equal(f.cuerpos[1].messages.length, 2);
  assert.equal(f.cuerpos[0].messages[0].content[0].type, 'image');
});
test('solo direcciones de YouTube', () => {
  assert.equal(idYoutube('https://youtube.com/shorts/2J61UenaFRw?x=1'), '2J61UenaFRw');
  assert.equal(idYoutube('https://malo.com/watch?v=12AQkpfSN9E'), null);
  assert.equal(idYoutube('javascript:alert(1)'), null);
});
