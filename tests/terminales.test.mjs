import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fecha, leerTPV, leerTPS } from '../scripts/terminales.mjs';

const ahora = Date.parse('2026-12-17T19:30:00-03:00');
const tpv = {
  encabezado: 'Publicada el 17/12/2026 a las 11:57\n17/12/2026 – 26/12/2026 · Sitio 6, Sitio 7, Sitio 8',
  filas: [
    ['Sitio 7', 'EN SITIO', '01/11/26 12:00 · 06/12/26 07:00 · 18/12/26 12:00'],
    ['Sitio 8', 'ANTERIOR', '30/11/26 07:30 · 05/12/26 23:00 · 12/12/26 05:53'],
    ['Sitio 6', 'POSTERIOR', '07/01/27 15:00 · 07/01/27 15:00 · 07/01/27 16:00'],
  ],
};
test('TPV conserva las escalas del período, sin inventar fechas ni datos de EPV', () => {
  const d = leerTPV(tpv, ahora);
  assert.equal(d.publicacion, '2026-12-17T11:57:00-03:00');
  assert.deepEqual(d.registros, [{nave:'EN SITIO',sitio:'7',eta:'2026-11-01T12:00:00-03:00',etb:'2026-12-06T07:00:00-03:00',etd:'2026-12-18T12:00:00-03:00'}]);
});
test('TPV rechaza publicaciones futuras, vencidas, anteriores e inconsistentes', () => {
  assert.throws(() => leerTPV(tpv, ahora - 86400000));
  assert.throws(() => leerTPV(tpv, ahora + 4 * 86400000));
  assert.throws(() => leerTPV(tpv, ahora, {publicacion:fecha('17/12/26 12:00')}));
  assert.throws(() => leerTPV({ ...tpv, filas: [['Sitio 1', 'NAVE', tpv.filas[0][2]]] }, ahora));
  assert.throws(() => leerTPV({ ...tpv, filas: [] }, ahora));
});
const cierres = {titulo:'CIERRE DE INSCRIPCION', columnas:['NAVE','ROTACIÓN','FECHA  HORA CIERRE'],
  filas:[['NAVE A','26-0001','18-12-2026 18:00'],['VENCIDA','26-0002','16-12-2026 18:00']]};
const carga = {titulo:'CARGA REEFER', columnas:['NAVE','ROT','FECHA INICIO','FECHA TERMINO'],
  filas:[['NAVE B V.0001','26-0003','19.12.2026 15.30','22-12-2026 15:00']]};
test('TPS separa inscripciones y recepción sin convertirlas en atraques', () => {
  const {registros} = leerTPS([cierres,carga], ahora);
  assert.deepEqual(registros.map(n => n.tipo), ['Cierre','Reefer']);
  assert.equal(registros[0].inicio, null);
  assert.equal(registros[1].inicio, '2026-12-19T15:30:00-03:00');
  assert.equal(registros[1].etb, undefined);
});
test('TPS descarta datos vencidos y rechaza fechas, columnas o plazos inválidos', () => {
  for (const error of ['29-02-2026 01:00','01/13/26 12:00','31/12/26 24:01','a confirmar']) assert.throws(() => fecha(error));
  assert.throws(() => leerTPS([{...cierres,columnas:['NAVE','ROTACIÓN','ETA']}], ahora));
  assert.throws(() => leerTPS([{...carga,filas:[['X','26-0002','20-12-26 12:00','19-12-26 16:00']]}], ahora));
  assert.throws(() => leerTPS([cierres,carga], ahora + 9 * 86400000));
});
