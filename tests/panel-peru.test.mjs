import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const html=fs.readFileSync(new URL('../peru.html',import.meta.url),'utf8');
const script=html.split('<script>')[1].split('</script>')[0];
const motor=vm.createContext({});
vm.runInContext(script.slice(0,script.indexOf('function render()')),motor);
const hora='2026-12-18T11:00:00-05:00', ahora=Date.parse(hora);
const a={puerto:'Callao',nave:'NAVE PRUEBA',terminal:'DP WORLD',eta:'2026-12-18T10:00:00-05:00',etd:'2026-12-19T03:00:00-05:00',due:'CLL-2026-00001'};
const d={puerto:'Callao',nave:'NAVE PRUEBA',terminal:'DP World',viaje:'123S',etb:'2026-12-18T11:00:00-05:00',etd:'2026-12-19T04:00:00-05:00'};
const serie=(...registros)=>({generado:hora,registros});
function tabla(v,t,ms=ahora) {return motor.escalas({fuentes:{vuce:v,dp:t}},ms);}
test('El terminal prevalece y VUCE completa la misma escala sin duplicar la nave',()=>{
  const r=tabla(serie(a),serie(d));
  assert.equal(r.length,1);assert.equal(r[0].due,a.due);assert.equal(r[0].etd,d.etd);assert.equal(r[0].eta,a.eta);
  assert.equal(tabla(serie({...a,terminal:'APM TERMINALS'}),serie(d)).length,2);
  assert.equal(tabla(serie(a,{...a,due:'CLL-2026-00002'}),serie(d)).length,3);
  assert.equal(tabla(serie({...a,etd:'2026-12-21T03:00:00-05:00'}),serie(d)).length,2);
});
test('El panel retira zarpes pasados y capturas vencidas incluso cuando la fuente está caída',()=>{
  assert.equal(tabla(serie(a),serie(d),Date.parse(d.etd)).length,0);
  assert.equal(tabla({...serie({...a,etd:'2026-12-27T03:00:00-05:00'}),respaldo:true},serie(),ahora+26*3600000).length,0);
  assert.equal(tabla(serie({...a,etd:null}),serie(),Date.parse('2026-12-19T05:00:00Z')).length,0);
  assert.equal(motor.vigente({...serie(a),publicacion:'2026-12-16'},ahora),false);
});

test('El panel avisa si un mismo terminal y la VUCE publican horas muy distintas',()=>{
  const r=tabla(serie({...a,etd:'2026-12-20T14:43:00-05:00'}),serie(d));
  assert.equal(r.length,2);
  assert.match(r[0].diferencia,/VUCE · 20\/12 14:43/);
  assert.match(r[1].diferencia,/DP World · 19\/12 04:00/);
  assert.equal(tabla(serie({...a,eta:'2026-12-18T15:00:00-05:00'}),serie(d)).length,2);
  assert.equal(tabla(serie({...a,terminal:'Otro puerto'}),serie(d))[0].diferencia,undefined);
});

test('El arribo nacional complementa el atraque solo si es previo, cercano e inequívoco',()=>{
  const eta={...a,etd:null};
  assert.equal(tabla(serie(eta),serie(d)).length,1);
  const antes={...eta,eta:'2026-12-17T10:30:00-05:00',etd:null};
  const t={...d,etb:'2026-12-20T15:00:00-05:00',etd:'2026-12-21T17:00:00-05:00'};
  assert.equal(tabla(serie(eta),serie(t)).length,2);
  assert.equal(tabla(serie(eta,{...eta,due:'CLL-2026-00020'}),serie(d)).length,3);
  const posterior=tabla(serie({...eta,eta:'2026-12-18T12:30:00-05:00'}),serie(d));
  assert.equal(posterior.length,2);
  assert.match(posterior[0].diferencia,/Arribo según VUCE/);
  assert.equal(tabla(serie(antes),serie(d)).length,1);
});

test('El encabezado de Perú conserva la búsqueda única y los filtros rápidos de Chile',()=>{
  const cabecera=html.match(/<header class="top">([\s\S]+?)<\/header>/)?.[1];
  assert.ok(cabecera);
  assert.equal(html.match(/type="search"/g)?.length,1);
  for(const elemento of ['id="buscar"','Todos los puertos','id="lista-puertos"','Activas y próximas 7 días','Ver todo','Solo con IMO']){
    assert.ok(cabecera.includes(elemento),elemento);
  }
  assert.match(cabecera,/aria-current="page">Perú/);
  assert.equal(motor.coincideBusqueda({...a,sitio:'1-A'},'sitio 1-a'),true);
  assert.equal(motor.coincideBusqueda({...a,sitio:'1-A'},'muelle 1-a'),true);
  assert.equal(motor.coincideBusqueda(a,'cll-2026-00001'),true);
  assert.equal(motor.coincideBusqueda(d,'123s'),true);
  assert.equal(motor.coincideBusqueda(a,'no existe'),false);
});
test('El filtro IMO distingue datos ausentes, cero unidades y carga peligrosa declarada',()=>{
  assert.equal(motor.cargaIMO({imo:9450001}),null);
  assert.equal(motor.cargaIMO({descarga:{imo:null},embarque:{imo:''}}),null);
  assert.equal(motor.cargaIMO({descarga:{imo:0}}),0);
  assert.equal(motor.cargaIMO({descarga:{imo:2},embarque:{imo:3}}),5);
});
