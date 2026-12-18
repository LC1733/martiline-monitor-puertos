// Horarios locales de Perú. Solo se publican campos operativos de las fuentes públicas.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sinAcentos, anioCercano, MESES } from './tz.mjs';

const DIA = 86400000, HORA = 3600000;
const ARCHIVO = 'data/peru.json';
const DOS = n => String(n).padStart(2,'0');
const limpio = s => String(s ?? '').replace(/\s+/g,' ').trim();
const clave = s => sinAcentos(limpio(s)).toUpperCase();
const lima = ms => new Date(ms-5*HORA).toISOString().slice(0,19)+'-05:00';
const vacio = s => /^(-+|—|N\/?A|TBC|TBD)?$/i.test(limpio(s));
function campo(v, max=85) {
  const t=limpio(v);
  if (!t || t.length>max || /[<>@]/.test(t) || !/[a-z0-9]/i.test(t)) throw Error('Campo operativo inválido');
  return t;
}
function fecha(y,m,d,h,min,sec=0) {
  if (!(y>=2020 && y<=2100 && m>=1 && m<=12 && d>=1 && d<=new Date(Date.UTC(y,m,0)).getUTCDate() &&
        h>=0 && h<=23 && min>=0 && min<=59 && sec>=0 && sec<=59)) throw Error('Fecha fuera de rango');
  return y+'-'+DOS(m)+'-'+DOS(d)+'T'+DOS(h)+':'+DOS(min)+':'+DOS(sec)+'-05:00';
}
export function horaPE(s) {
  if (vacio(s)) return null;
  const r = limpio(s).match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2}) (\d{1,2}):(\d{2})(?::(\d{2}))?$/);
  if (!r) throw Error('Hora no reconocida');
  return fecha(r[3].length===2 ? 2000+Number(r[3]) : +r[3],+r[2],+r[1],+r[4],+r[5],+(r[6]||0));
}
function vigente(etb,etd,ahora) {
  const a=Date.parse(etb), z=Date.parse(etd);
  return a>=ahora-14*DIA && a<=ahora+30*DIA && z>a && z-a<=21*DIA && z>ahora;
}
function corte(valor,etb) {
  const s=horaPE(valor);
  return s && s<=etb && Date.parse(etb)-Date.parse(s)<14*DIA ? s : null;
}
export function leerDP(filas, ahora=Date.now()) {
  const encabezado='LINE|PHASE|VESSEL NAME|I/B VYG|O/B VYG|SERVICE|MANIFEST|ETB|DRY CUTOFF|REEFER CUTOFF|ATA|ETD|ATD|DISCHARGE COMPLETED';
  const inicio=filas.findIndex(r=>r.map(clave).join('|')===encabezado);
  if (inicio<0) throw Error('Cambió el programa de DP World Callao');
  const registros=[];
  for (const f of filas.slice(inicio+1)) {
    if (f.length!==14 || !/^(20INBOUND|30ARRIVED|40WORKING|50COMPLETE)$/.test(clave(f[1])) || !vacio(f[12])) continue;
    const etb=horaPE(f[7]), etd=horaPE(f[11]);
    if (!vigente(etb,etd,ahora)) continue;
    registros.push({puerto:'Callao',terminal:'DP World',nave:campo(f[2]),viaje:limpio(f[4]),entrada:limpio(f[3]),
      linea:limpio(f[0]),servicio:limpio(f[5]),etb,etd,seca:corte(f[8],etb),reefer:corte(f[9],etb),
      faena:clave(f[1])==='40WORKING'});
  }
  if (!registros.length) throw Error('DP World sin escalas vigentes verificables');
  return registros;
}

export function leerParacas(filas,enPuerto=false,ahora=Date.now()) {
  const cab='AVANCE|NAVE|MFTO|VIAJE|MUELLE|ESLORA|ETA|ETB|ETC|ETD|OPERACION|AG. MARITIMO';
  if (filas[0]?.map(clave).join('|')!==cab) throw Error('Cambió la tabla de Paracas');
  const datos=[];
  const hora=s=>horaPE(limpio(s).replace(' - ',' '));
  for (const f of filas.slice(1)) {
    if (f.length!==12) continue;
    const eta=hora(f[6]),etb=hora(f[7]),etd=hora(f[9]);
    if (!vigente(etb||eta,etd,ahora)) continue;
    const sitios=limpio(f[4]);
    const viaje=[...new Set(limpio(f[3]).split(/\s*\/\s*/).filter(t=>!vacio(t)&&t!=='XX'))].join(' / ');
    datos.push({puerto:'Pisco',terminal:'Paracas',nave:campo(f[1]),viaje,eta,etb,etd,
      sitio:vacio(sitios)?null:campo(sitios,25),operacion:limpio(f[10]),enPuerto});
  }
  return datos;
}

// En la junta de Salaverry el día y la hora figuran como DD/HHMM. La fecha
// de edición permite resolver fin de mes. AM/PM, sin hora, queda fuera.
const meses = ['ENERO','FEBRERO','MARZO','ABRIL','MAYO','JUNIO','JULIO','AGOSTO','SEPTIEMBRE','OCTUBRE','NOVIEMBRE','DICIEMBRE'];
function momento(valor,base) {
  const m=valor.match(/^(\d{1,2})\/(\d\d)(\d\d)$/);
  if (!m) return null;
  const d=new Date(Date.parse(base));
  const posibles=[];
  for (const dif of [-1,0,1]) {
    const mes=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+dif,1));
    if (+m[1] > new Date(Date.UTC(mes.getUTCFullYear(),mes.getUTCMonth()+1,0)).getUTCDate()) continue;
    const s=fecha(mes.getUTCFullYear(),mes.getUTCMonth()+1,+m[1],+m[2],+m[3]);
    if (Math.abs(Date.parse(s)-d.getTime())<14*DIA) posibles.push(s);
  }
  return posibles.length===1 ? posibles[0] : null;
}
export function leerSTI(texto,ahora=Date.now()) {
  const cab=clave(texto.slice(0,1800));
  const f=cab.match(/(\d\d?) DE ([A-Z]+) DEL? (20\d\d)/);
  if(!f || !cab.includes('SALAVERRY PORT - LINE UP') || !cab.includes('ETA ACTUAL BERTH ATB ETD VESSEL'))
    throw Error('No se reconoce la junta de Salaverry');
  const dia=fecha(+f[3],meses.indexOf(f[2])+1,+f[1],0,0);
  if (Date.parse(dia)>ahora || ahora-Date.parse(dia)>=48*HORA) throw Error('Junta de Salaverry fuera de fecha');
  const registros=[];
  let situacion='';
  for(const l of texto.split('\n').map(limpio)){
    const titulo=l.match(/^Vessels (Berthed|Anchored|Announced)/i);
    if (titulo) { situacion=clave(titulo[1]); continue; }
    const fila=l.match(/^(\d\d?\/\d{4}) ([12]-[AB]) (\d\d?\/\d{4}) (\d\d?\/\d{4}) (.{2,60}?) (?:\d+[.,]\d+|TBC) /);
    if (fila && situacion) {
      const [eta,etb,etd]=[fila[1],fila[3],fila[4]].map(x=>momento(x,dia));
      if (vigente(etb,etd,ahora))
        registros.push({puerto:'Salaverry',terminal:'STI',nave:campo(fila[5]),sitio:fila[2],eta,etb,etd,atb:situacion==='BERTHED'});
    } else if (situacion==='ANNOUNCED') {
      const anuncio=l.match(/^(\d\d?\/\d{4}) ([A-Z][A-Z0-9 .'-]{1,58}?) (?:TBC|\d+[.,]\d+) \d+[.,]\d+ /i);
      if(!anuncio) continue;
      const eta=momento(anuncio[1],dia);
      if(Date.parse(eta)>=ahora)
        registros.push({puerto:'Salaverry',terminal:'STI',nave:campo(anuncio[2]),eta,etb:null,etd:null});
    }
  }
  if (!registros.length) throw Error('Sin filas vigentes en la junta de Salaverry');
  return {publicacion:dia.slice(0,10),registros};
}

const URLS={
  ilo:'https://www.enapu.com.pe/consultaenlinea/Home',
  vuce:'https://landing.vuce.gob.pe/cp2-public/ext-due/',
  dp:'https://naves.dpworldcallao.com.pe/programacion/',
  par:'https://portal.pdparacas.com.pe:8083/programacion.php',
  sal:'https://www.sti.com.pe/junta-del-dia'
};
async function abrir(p,url) {
  const r=await p.goto(url,{waitUntil:'domcontentloaded',timeout:35000});
  if (!r?.ok() || new URL(p.url()).origin!==new URL(url).origin) throw Error('Fuente no disponible ('+r?.status()+')');
}
async function filas(tabla) {
  return tabla.evaluate(t=>Array.from(t.rows,tr=>Array.from(tr.cells,c=>c.innerText.trim())));
}
async function sal(p) {
  await abrir(p,URLS.sal);
  const url=await p.getByText(/Descargar junta/i).first().evaluate(a=>a.closest('a')?.href);
  const link=new URL(url);
  if (link.origin!==new URL(URLS.sal).origin || !/^\/sites\/default\/files\/\d{4}\/junta\/.*\.pdf$/i.test(link.pathname))
    throw Error('Enlace de la junta no reconocido');
  const contenido=await p.evaluate(async enlace=>{
    const r=await fetch(enlace,{redirect:'error',signal:AbortSignal.timeout(24000)});
    if(!r.ok || Number(r.headers.get('content-length'))>8000000) return null;
    const bytes=new Uint8Array(await r.arrayBuffer());
    if(bytes.length>8000000) return null;
    let b='';
    for(let i=0;i<bytes.length;i+=8192) b+=String.fromCharCode(...bytes.subarray(i,i+8192));
    return btoa(b);
  },url);
  const buf=Buffer.from(contenido||'','base64');
  if(buf.subarray(0,5).toString()!=='%PDF-' || !buf.subarray(-1024).includes('%%EOF')) throw Error('Junta incompleta');
  return leerSTI(execFileSync('pdftotext',['-layout','-','-'],{input:buf,encoding:'utf8',timeout:10000,maxBuffer:2000000}));
}

async function paginada(p,selector) {
  const tabla=p.locator('table:visible').filter({hasText:selector}).first();
  await tabla.locator('tbody tr td').first().waitFor();
  const filasTodas=[];
  for(let i=0;i<24;i++) {
    const [enc,...datos]=await filas(tabla);
    if(!i) filasTodas.push(enc);
    filasTodas.push(...datos);
    const siguiente=p.locator('.paginate_button.next:visible, .dt-paging-button.next:visible, li.next:visible').first();
    if(!await siguiente.count()){
      const texto=await p.locator('body').innerText();
      const m=texto.match(/Showing [\d,]+ to ([\d,]+) of ([\d,]+) entries/i);
      if(m&&m[1]!==m[2]) throw Error('Faltan páginas por consultar');
      return filasTodas;
    }
    if(await siguiente.evaluate(e=>e.classList.contains('disabled')||e.getAttribute('aria-disabled')==='true'||e.disabled)) return filasTodas;
    const primera=tabla.locator('tbody tr').first();
    const previo=await primera.innerText();
    await siguiente.click();
    if(previo===await primera.innerText()) throw Error('No avanzó la paginación');
  }
  throw Error('Cantidad de páginas inesperada');
}
async function par(p) {
  await abrir(p,URLS.par);
  const anunciadas=leerParacas(await paginada(p,/Avance/i));
  await p.getByText('En Puerto',{exact:true}).first().click();
  await p.waitForLoadState('networkidle',{timeout:7500}).catch(()=>{});
  const enPuerto=leerParacas(await paginada(p,/Avance/i),true);
  const registros=[...enPuerto,...anunciadas.filter(n=>!enPuerto.some(e=>e.nave===n.nave&&e.viaje===n.viaje))];
  if(!registros.length) throw Error('Sin escalas de Paracas verificables');
  return {registros};
}
async function dp(p) {
  await abrir(p,URLS.dp);
  // La tabla de DP World tiene dos cabeceras (filtros y nombres de columna).
  const tabla=p.locator('table').filter({hasText:/VESSEL NAME/i}).first();
  const selector=p.locator('select:visible').filter({hasText:'100'}).first();
  if(await selector.count()) {
    const valores=await selector.locator('option').evaluateAll(ops=>ops.map(o=>o.value));
    if(valores.includes('-1')) await selector.selectOption('-1');
    else if(valores.includes('100')) await selector.selectOption('100');
  }
  await tabla.locator('tbody tr').first().waitFor();
  return {registros:leerDP(await paginada(p,/VESSEL NAME/i))};
}
export function leerIlo(programadas,anunciadas,ahora=Date.now()) {
  const cab=tabla=>tabla[0]?.map(clave).join('|');
  if (!/^N.*MANIFIESTO\|AMARRADERO\|ETB .*\|NAVE\|ETD /.test(cab(programadas)) ||
      !/^ETA .*\|NAVE\|ESLORA/.test(cab(anunciadas))) throw Error('Cambió la tabla de ENAPU');
  const registros=[];
  for (const f of programadas.slice(1)) {
    if (f.length<5) continue;
    const etb=horaPE(f[2]), etd=horaPE(f[4]);
    if (vigente(etb,etd,ahora)) registros.push({puerto:'Ilo',terminal:'ENAPU',nave:campo(f[3]),sitio:vacio(f[1])?null:campo(f[1],22),etb,etd});
  }
  for (const f of anunciadas.slice(1)) {
    if (f.length<3) continue;
    const eta=horaPE(f[0]);
    if (Date.parse(eta)>=ahora && Date.parse(eta)<=ahora+30*DIA && !registros.some(n=>clave(n.nave)===clave(f[1])))
      registros.push({puerto:'Ilo',terminal:'ENAPU',nave:campo(f[1]),eta,etb:null,etd:null});
  }
  return registros;
}
async function ilo(p) {
  await abrir(p,URLS.ilo);
  await p.locator('select').first().selectOption({label:'TP Ilo'});
  await p.getByText(/TERMINAL:.*ILO/i).first().waitFor();
  const listados=[];
  for (const estado of ['Programadas','Anunciadas']) {
    await abrir(p,new URL('/consultaenlinea/Naves/'+estado,URLS.ilo).href);
    await p.getByText(/TERMINAL:.*ILO/i).first().waitFor();
    const tabla=p.locator('table:visible').filter({hasText:/Nave/i}).first();
    await tabla.locator('tbody tr').first().waitFor();
    listados.push(await filas(tabla));
  }
  return {registros:leerIlo(...listados)};
}

// El prefijo del DUE identifica el puerto peruano. La columna de procedencia
// identifica el puerto anterior, no el de la escala.
const puertos={
  CLL:'Callao',CHY:'Chancay',PAI:'Paita',PIO:'Pisco',MRI:'Matarani',ILQ:'Ilo',SVY:'Salaverry',
  CHM:'Chimbote',HCO:'Huacho',HUY:'Huarmey',PUB:'Bayóvar',EEN:'Eten',SNX:'San Nicolás',
  SUP:'Supe',TYL:'Talara',CON:'Conchán',IQT:'Iquitos',PCL:'Pucallpa',YMS:'Yurimaguas',PUN:'Puno'
};
function fechaVUCE(s) {
  if (vacio(s)) return null;
  const r=limpio(s).match(/^(20\d\d)-(\d\d)-(\d\d) (\d\d):(\d\d)(?::(\d\d))?$/);
  if(!r) throw Error('Formato de hora de VUCE desconocido');
  return fecha(+r[1],+r[2],+r[3],+r[4],+r[5],+(r[6]||0));
}

export function validarFuente(serie,ahora,anterior=null) {
  const {registros,publicacion}=serie;
  if (!Array.isArray(registros)||registros.length>2500) throw Error('Cantidad de escalas inesperada');
  if (publicacion && anterior?.publicacion && publicacion<anterior.publicacion) throw Error('Publicación anterior al respaldo');
  const unicas=new Map();
  for(const n of registros) {
    campo(n.nave); campo(n.puerto); campo(n.terminal,145);
    if (!n.etb && !n.eta && !n.etd) throw Error('Sin fecha para la escala');
    for(const k of ['eta','etb','etd','seca','reefer']) {
      if (n[k] && (!String(n[k]).endsWith('-05:00') || !Number.isFinite(Date.parse(n[k]))))
        throw Error('Hora local inválida');
    }
    // Diferentes recaladas de una misma nave pueden tener viajes y horarios distintos.
    const key=JSON.stringify([n.puerto,n.terminal,n.nave,n.due,n.viaje,n.etb,n.eta,n.etd]);
    unicas.set(key,n);
  }
  return {...serie,generado:lima(ahora),registros:[...unicas.values()].sort((a,b)=>
    (a.etb||a.eta||a.etd).localeCompare(b.etb||b.eta||b.etd))};
}

async function main() {
  const {chromium}=await import('playwright-core');
  const anterior=fs.existsSync(ARCHIVO)?JSON.parse(fs.readFileSync(ARCHIVO,'utf8')).fuentes:{};
  const fuentes={},browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
  const responsables={dp,par,sal,ilo};
  let validas=0;
  async function leer([id,lector]){
    const page=await browser.newPage({timezoneId:'America/Lima',locale:'es-PE',acceptDownloads:false});
    page.setDefaultTimeout(18000);
    try {
      const serie=validarFuente(await lector(page),Date.now(),anterior[id]);
      fuentes[id]=serie;
      if (serie.registros.length) validas++;
      console.log(id,serie.generado,serie.registros.length,'escalas verificadas');
    }catch(e) {
      console.warn('::warning::No se actualizó '+id);
      console.warn(e.message.split('\n')[0].slice(0,145));
      const previa=anterior[id];
      const edad=Date.now()-Date.parse(previa?.generado);
      fuentes[id]=edad>=0 && edad<26*HORA?{...previa,respaldo:true}:{generado:null,registros:[],respaldo:true};
    }finally{ await page.close(); }
  }
  try {
    await Promise.all(Object.entries(responsables).map(leer));
  } finally { await browser.close(); }
  if(!validas) throw Error('No se obtuvo ninguna escala verificable. Se conserva la última captura.');
  const d={generado:lima(Date.now()),fuentes:Object.fromEntries(Object.keys(responsables).map(k=>[k,fuentes[k]]))};
  fs.mkdirSync('data',{recursive:true});
  fs.writeFileSync(ARCHIVO,JSON.stringify(d)+'\n');
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error(e.message);process.exitCode=1;});
