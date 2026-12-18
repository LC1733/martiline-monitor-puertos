import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fecha, leerTPV, leerTPS, leerMSC, leerCruceros, leerSitios, leerYang } from '../scripts/terminales.mjs';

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

const consulta = '2026-12-18T12:00:00-03:00';
const hoy = Date.parse(consulta);
const msc = (dias, nave = 'NAVE B', viaje = '0001', puerto = 'VALPARAISO') =>
  [nave+'\n'+viaje+'\n'+puerto+', CHILE', 'Date ETB (Vessel on port) '+dias[0]+'\nDate ETD (Vessel Departure) '+dias[1]];
const tps = { generado:consulta, ...leerTPS([carga], hoy) };
const dias = ['Miércoles 16/12','Viernes 18/12'];
test('MSC necesita coincidencia exacta de nave y viaje en TPS y un informe reciente', () => {
  const filas = [msc(dias),msc(dias),msc(dias,'NAVE B','0022'),msc(dias,'NAVE A'),msc(dias,'NAVE B','0001','SAN ANTONIO')];
  assert.deepEqual(leerMSC(filas, consulta, tps, hoy).registros,
    [{nave:'NAVE B', viaje:'0001', rotacion:'26-0003', etb:'2026-12-16', etd:'2026-12-18'}]);
  assert.throws(() => leerMSC(filas, '2026-12-01', tps, hoy));
  assert.throws(() => leerMSC(filas, consulta, {...tps,generado:'2026-12-16'}, hoy));
  assert.throws(() => leerMSC([msc(['Jueves 16/12',dias[1]])], consulta, tps, hoy));
  assert.throws(() => leerMSC([msc(dias),msc(['Jueves 17/12',dias[1]])], consulta, tps, hoy));
});
test('El plazo cerrado solo identifica el viaje, MSC conserva el día del zarpe completo en Chile', () => {
  const cerrada = {...carga,filas:[['NAVE B V.0001','26-0003','15.12.2026 08.00','16.12.2026 13.00']]};
  const d = leerTPS([cerrada,cierres], hoy);
  assert.equal(d.registros.length, 1);
  assert.equal(d.viajes.length, 1);
  const viaje = {generado:consulta,...d};
  assert.equal(leerMSC([msc(dias)], consulta, viaje, Date.parse('2026-12-19T02:59Z')).registros.length,1);
  assert.equal(leerMSC([msc(dias)], consulta, viaje, Date.parse('2026-12-19T03:00Z')).registros.length,0);
  const [escala] = leerMSC([msc(['Jueves 31/12','Viernes 01/01'])], consulta, viaje, hoy).registros;
  assert.equal(escala.etd,'2027-01-01');
  assert.equal(escala.sitio,undefined);
});
test('EPV incluye solo cruceros aceptados en TPS dentro de 21 días', () => {
  const cab = ['Nº','Nave','Eslora','Agencia','Terminal','Fecha de Atraque','Fecha de Zarpe','Observación'];
  const fila = ['1','NAVE C','275','EMPRESA','TPS','22/12/2026 05:00','22/12/2026 18:00','ACEPTADA'];
  const d = leerCruceros([cab,fila,fila.with(4,'TPV'),fila.with(7,'CANCELADA'),
    fila.with(5,'22/01/2027 05:00').with(6,'22/01/2027 18:00')],hoy);
  assert.deepEqual(d.registros,[{nave:'NAVE C',etb:'2026-12-22T05:00:00-03:00',etd:'2026-12-22T18:00:00-03:00'}]);
  assert.throws(()=>leerCruceros([cab,fila.with(6,'21/12/2026 18:00')],hoy));
});
test('Sitios 1 a 5 requieren asignación explícita de EPV, sin convertir el arribo en atraque', () => {
  const cab = ['Nombre Nave','Sitio','Fecha estimada arribo','Fecha estimada zarpe','TRG','Eslora','Terminal','Agencia','Fecha Asignación'];
  const fila = ['NAVE D','1','18/12/26 04:00','19/12/26 10:15','','','TPS','','17/12/26 13:00'];
  const sitios = ['1','2','3','4','5'];
  const d = leerSitios([cab,...sitios.map(s=>fila.with(1,'Sitio '+s)),fila.with(6,'TPV'),fila.with(1,'6'),
    fila.with(8,''),fila.with(8,'09/12/26 10:00'),fila.with(3,'18/12/26 11:59'),fila.with(1,'')],hoy);
  assert.deepEqual(d.registros.map(x=>x.sitio),sitios);
  assert.equal(d.registros[0].eta,'2026-12-18T04:00:00-03:00');
  assert.equal(d.registros[0].etb,undefined);
  assert.deepEqual(leerSitios([cab],hoy).registros,[]);
  assert.throws(()=>leerSitios([cab.with(1,'Posición')],hoy));
});
test('Yang Ming requiere el campo Berth de la misma escala de Valparaíso en TPS', () => {
  const t = 'Terminal Pacífico Sur Valparaiso';
  const a = '2026/12/26 15:00', b = '2026/12/26 17:00', z = '2026/12/28 16:00';
  const escala = ['NAVE E','','','',a,'ESTIMATED',z,'ESTIMATED','',t];
  const cab = ['Port','Terminal','Arrival','Berth','Departure'];
  const sub = ['Date','Status','Date','Status','Date','Status'];
  const f = ['VALPARAISO',t,a,'Estimated',b,'Estimated',z,'Estimated'];
  assert.deepEqual(leerYang(escala,[cab,sub,f],hoy),{nave:'NAVE E',eta:'2026-12-26T15:00:00-03:00',etb:'2026-12-26T17:00:00-03:00',etd:'2026-12-28T16:00:00-03:00',atracada:false});
  for(const mal of [f.with(0,'SAN ANTONIO'),f.with(1,'TPV'),f.with(2,b),f.with(4,''),f.with(4,z),f.with(5,'Cancelled'),f.with(7,'Actual')])
    assert.equal(leerYang(escala,[cab,sub,mal],hoy), null);
  assert.equal(leerYang(escala,[cab,sub,f,f],hoy), null);
  assert.throws(()=>leerYang(escala,[cab.with(3,'Arrival'),sub,f],hoy));
});
