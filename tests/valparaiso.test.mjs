import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { actualizar, procesar, validar } from '../scripts/valparaiso.mjs';

const pdf = 'valparaiso/planificacion.pdf';
const json = 'data/valparaiso.json';

// Conservar una prueba reproducible aunque el PDF que esté en el repositorio ya haya vencido.
test('EPV real: lectura, actualización conjunta, repetición y preservación tras errores', async t => {
  const raiz = fs.mkdtempSync(path.join(os.tmpdir(), 'epv-'));
  t.after(() => fs.rmSync(raiz, { recursive: true, force: true }));
  const d = await procesar(pdf);
  const ahora = Date.parse(d.publicacion_fecha) + 60000;
  const opciones = { raiz, ahora };
  const archivo = path.join(raiz, pdf), datos = path.join(raiz, json);
  assert.ok(d.naves.length);
  assert.equal((await actualizar(pdf, opciones)).cambio, true);
  const guardado = fs.readFileSync(datos, 'utf8');
  const contenido = fs.readFileSync(archivo);
  assert.deepEqual(JSON.parse(guardado).naves, d.naves);
  assert.deepEqual(contenido, fs.readFileSync(pdf));
  assert.equal((await actualizar(pdf, opciones)).cambio, false);
  const fallo = path.join(raiz, 'entrada.pdf');
  for (const buffer of ['<html>Error de conexión</html>', contenido.subarray(0, 512)]) {
    fs.writeFileSync(fallo, buffer);
    await assert.rejects(actualizar(fallo, opciones), /PDF completo/);
  }
  await assert.rejects(actualizar(pdf, { raiz, ahora: Date.parse(d.ventana.hasta) + 60000 }), /vencida/);
  assert.equal(fs.readFileSync(datos, 'utf8'), guardado);
  assert.deepEqual(fs.readFileSync(archivo), contenido);
});

const d = {
  publicacion_fecha: '2026-12-29T11:25:00-03:00',
  ventana: { desde: '2026-12-29T00:00:00-03:00', hasta: '2027-01-04T23:59:00-03:00' },
  naves: [{ nave: 'PRUEBA', tipo: 'atraque', puerto: 'Valparaíso', sitio: '6', inicio: '2027-01-01T04:00:00-03:00' }],
};
const ahora = Date.parse('2026-12-30T12:15:00-03:00');
test('acepta una semana que cruza el cambio de año', () => validar(d, null, ahora));
test('no retrocede a una publicación anterior', () => {
  assert.throws(() => validar(d, { publicacion_fecha: '2026-12-30T11:00:00-03:00' }, ahora), /anterior/);
});
test('rechaza fechas futuras o incoherentes', () => {
  assert.throws(() => validar(d, null, ahora - 2 * 86400000), /futura/);
  assert.throws(() => validar({ ...d, ventana: {} }, null, ahora), /Fechas/);
});
test('rechaza grillas vacías, registros incompletos y sitios inválidos', () => {
  for (const naves of [[], [{}], [{...d.naves[0], sitio: '12'}], [{...d.naves[0], termino: d.publicacion_fecha}]]) {
    assert.throws(() => validar({...d, naves}, null, ahora));
  }
});
