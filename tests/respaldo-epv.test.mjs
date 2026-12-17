import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { procesar } from '../scripts/valparaiso.mjs';
import { revisar } from '../scripts/respaldo-epv.mjs';

const archivo = 'valparaiso/planificacion.pdf';
const plan = await procesar(archivo);
const ahora = Date.parse(plan.publicacion_fecha) + 60000;
const sinAcceso = () => assert.fail('No debía contactar con GitHub');

test('la comprobación de escritorio no publica nada y bloquea una copia vencida', async () => {
  assert.match(await revisar(archivo, { ahora, github: sinAcceso }), /sin escritura/);
  await assert.rejects(revisar(archivo, {
    publicar: true, ahora: Date.parse(plan.ventana.hasta) + 60000, github: sinAcceso,
  }), /vencida/);
});

test('el respaldo evita duplicados, rechaza retrocesos y envía solo el PDF al cambiar la publicación', async () => {
  let envios = 0, anterior = plan;
  function github(ruta, cuerpo) {
    if (ruta.endsWith('data/valparaiso.json?ref=main')) return { content: Buffer.from(JSON.stringify(anterior)).toString('base64') };
    if (ruta.endsWith('planificacion.pdf?ref=main')) return { sha: 'anterior' };
    assert.equal(ruta, 'repos/LC1733/martiline-monitor-puertos/contents/valparaiso/planificacion.pdf');
    assert.equal(cuerpo.branch, 'main');
    assert.equal(cuerpo.sha, 'anterior');
    assert.deepEqual(Buffer.from(cuerpo.content, 'base64'), readFileSync(archivo));
    envios++;
    return { commit: { html_url: 'prueba' } };
  }
  const opciones = { ahora, publicar: true, github };
  await revisar(archivo, opciones);
  anterior = { publicacion_fecha: new Date(ahora).toISOString() };
  await assert.rejects(revisar(archivo, opciones), /anterior/);
  assert.equal(envios, 0);
  anterior = { publicacion_fecha: new Date(ahora - 86400000).toISOString() };
  await revisar(archivo, opciones);
  assert.equal(envios, 1);
});
