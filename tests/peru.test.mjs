import {test} from 'node:test';
import assert from 'node:assert/strict';
import {horaPE,leerDP,leerParacas,leerSTI,leerIlo,leerVUCE,tablaInforme,conservarNacional,validarFuente} from '../scripts/peru.mjs';

const ahora=Date.parse('2026-12-18T11:10:00-05:00');
test('Perú usa hora de Lima en verano e invierno y valida día y hora',()=>{
  assert.equal(horaPE('01/07/2026 00:00'),'2026-07-01T00:00:00-05:00');
  assert.equal(horaPE('31-12-2026 23:59:00'),'2026-12-31T23:59:00-05:00');
  assert.equal(horaPE('---'),null);
  for (const s of ['29-02-26 13:00','31/12/26 24:00','31/12/26 17:61']) assert.throws(()=>horaPE(s));
});
test('DP World separa cortes de atraques, omite zarpadas y datos inválidos',()=>{
  const cab='LINE|PHASE|VESSEL NAME|I/B VYG|O/B VYG|SERVICE|MANIFEST|ETB|DRY CUTOFF|REEFER CUTOFF|ATA|ETD|ATD|DISCHARGE COMPLETED'.split('|');
  const f=['LIN','20INBOUND','NAVE 1','001E','001W','NORTE','','20-12-2026 08:30:00','18-12-2026 16:00:00','19-12-2026 02:00:00','---','21-12-2026 09:10:00','---','---'];
  const a=leerDP([[],cab,f,f.with(1,'60DEPARTED'),f.with(11,'00-00-0000 00:00:00'),f.with(11,'18-12-2026 10:00:00'),f.with(12,'18-12-2026 10:00:00')],ahora);
  assert.equal(a.length,1);
  assert.equal(a[0].etb,'2026-12-20T08:30:00-05:00');
  assert.equal(a[0].seca,horaPE(f[8]));
  assert.equal(a[0].reefer,horaPE(f[9]));
  assert.equal(a[0].sitio,undefined);
  assert.throws(()=>leerDP([cab.with(7,'ETA'),f],ahora));
});
test('Paracas distingue ETA de ETB y aparta los zarpes vencidos',()=>{
  const cab='Avance|Nave|Mfto|Viaje|Muelle|Eslora|ETA|ETB|ETC|ETD|Operación|Ag. Maritimo'.split('|');
  const f=['','NAVE 2','','009 / 009','C/D','','18/12/2026 - 07:00','-','-','20/12/2026 - 14:00','CONTENEDORES',''];
  const [n]=leerParacas([cab,f],false,ahora);
  assert.equal(n.viaje,'009');assert.equal(n.etb,null);assert.equal(n.sitio,'C/D');
  assert.equal(leerParacas([cab,f.with(9,'18/12/2026 - 11:00')],true,ahora).length,0);
});
test('Salaverry conserva ATB y muelle explícito, descarta juntas antiguas y horas ambiguas',()=>{
  const s='SALAVERRY PORT - LINE UP 17 DE DICIEMBRE DEL 2026\nVessels Berthed\nETA ACTUAL BERTH ATB ETD VESSEL MAX. DRAFT\n14/0630 1-A 14/1200 19/2300 BUQUE UNO 9.50 179.95 30.00\nVessels Announced\n18/1700 BUQUE DOS TBC 186.61 31.84\n23/PM NAVE TRES 10.00 186.61 30.00';
  const r=leerSTI(s,ahora);
  assert.equal(r.registros.length,2);
  assert.equal(r.registros[0].atb,true); assert.equal(r.registros[0].sitio,'1-A');
  assert.equal(r.registros[1].etb,null);
  assert.throws(()=>leerSTI(s,ahora+86400000));
  const fin=leerSTI(s.replace('17 DE','31 DE').replace('14/0630 1-A 14/1200 19/2300','31/0630 1-A 31/1200 02/2300'),Date.parse('2027-01-01T11:00-05:00'));
  assert.equal(fin.registros[0].etd,'2027-01-02T23:00:00-05:00');
});
test('Ilo no convierte una nave anunciada en una atracada',()=>{
  const p=['N° Manifiesto','Amarradero','ETB (Hora estimada de atraque)','Nave','ETD (Hora estimada de desatraque)'];
  const a=['ETA (Estimado de Arribo)','Nave','Eslora'];
  const r=leerIlo([p,['No se hallaron resultados.']],[a,['19/12/2026 02:00','NAVE 4','200']],ahora);
  assert.equal(r[0].etb,null);assert.equal(r[0].puerto,'Ilo');
});
test('VUCE cruza por DUE, separa viajes y puertos, omite duplicados exactos y zarpes pasados',()=>{
  const ac=['N° DUE','Nave','ETA','Agencia','Pto. Procedencia','País Procedencia','Lugar','ETB','Tipo Nave'];
  const zc=['N° DUE','Nave','ETD','Lugar'];
  const f=['CHY-2026-00001','NAVE 5','2026-12-18 10:00:00','','PE - CALLAO','','TERMINAL UNO','','CARGA'];
  const z=[f[0],f[1],'2026-12-19 11:00:00','TERMINAL UNO'];
  const a=leerVUCE([ac,f,f,f.with(0,'CLL-2026-00002')],[zc,z,z.with(0,'PAI-2026-00003').with(2,'2026-12-18 09:00:00')],ahora);
  assert.equal(a.length,2);assert.equal(a[0].puerto,'Chancay');assert.equal(a[0].etb,null);assert.equal(a[0].etd,'2026-12-19T11:00:00-05:00');assert.equal(a[1].etd,null);
  assert.throws(()=>leerVUCE([ac,f],[zc,z.with(1,'OTRA NAVE')],ahora));
  assert.equal(validarFuente({registros:[...a,...a]},ahora).registros.length,2);
  assert.throws(()=>validarFuente({registros:[],publicacion:'2026-12-17'},ahora,{publicacion:'2026-12-18'}));
});
test('VUCE acepta el informe completo del período solicitado y rechaza mezclas de consultas',()=>{
  const cab=['Nro. DUE','Nave','ETA'];
  const f=['PAI-2026-00012','NAVE 1','2026-12-19 02:00:00'];
  const g=['CLL-2026-00015','NAVE 2','2026-12-25 00:00:00'];
  const hoja=[['PROGRAMACIÓN DE ARRIBO Y ZARPE'],['Del 18/12/2026 al 25/12/2026'],['ARRIBO'],cab,f,g];
  const leer=(h,tipo='ETA')=>tablaInforme(h,tipo,'2026-12-18','2026-12-25');
  assert.deepEqual(leer(hoja),[cab,f,g]);
  assert.throws(()=>leer(hoja,'ETD'));
  assert.throws(()=>leer(hoja.with(1,['Del 17/12/2026 al 24/12/2026'])));
  assert.throws(()=>leer([...hoja,f]));
  assert.throws(()=>leer(hoja.with(-1,g.with(2,'2026-12-26 00:00:00'))));
});

test('Una lectura parcial no reemplaza la consulta completa reciente ni prolonga su vigencia',()=>{
  const previa={generado:'2026-12-18T05:20:00-05:00',registros:[{due:'PAI-2026-00001'}]};
  const parcial={generado:'2026-12-18T11:20:00-05:00',registros:[{due:'CLL-2026-00010'}],parcial:'Solo zarpes'};
  const respaldo=conservarNacional(parcial,previa,ahora);
  assert.deepEqual(respaldo,{...previa,respaldo:true});
  assert.deepEqual(conservarNacional(parcial,respaldo,ahora+6*3600000),respaldo);
  assert.equal(conservarNacional(parcial,respaldo,ahora+9*3600000),parcial);
  assert.equal(conservarNacional(parcial,undefined,ahora),parcial);
  assert.equal(conservarNacional({...parcial,parcial:null},respaldo,ahora).generado,parcial.generado);
});
