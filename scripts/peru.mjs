// Horarios locales de Perú. Solo se publican campos operativos de las fuentes públicas.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sinAcentos } from './tz.mjs';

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
  let s;
  try { s=horaPE(valor); } catch { return null; }
  return s && s<=etb && Date.parse(etb)-Date.parse(s)<14*DIA ? s : null;
}
export function leerDP(filas, ahora=Date.now()) {
  const encabezado='LINE|PHASE|VESSEL NAME|I/B VYG|O/B VYG|SERVICE|MANIFEST|ETB|DRY CUTOFF|REEFER CUTOFF|ATA|ETD|ATD|DISCHARGE COMPLETED';
  const inicio=filas.findIndex(r=>r.map(clave).join('|')===encabezado);
  if (inicio<0) throw Error('Cambió el programa de DP World Callao');
  const registros=[];
  for (const f of filas.slice(inicio+1)) {
    if (f.length!==14 || !/^(20INBOUND|30ARRIVED|40WORKING|50COMPLETE)$/.test(clave(f[1])) || !vacio(f[12])) continue;
    // Algunos viajes todavía carecen de una fecha válida de zarpe.
    let etb,etd;
    try { etb=horaPE(f[7]); etd=horaPE(f[11]); } catch { continue; }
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

// Cada DUE corresponde a una escala. No emparejar por el solo nombre de la nave.
export function leerVUCE(arribos,zarpes,ahora=Date.now()) {
  const escalas=new Map(), hoy=lima(ahora).slice(0,10);
  for (const [filas,tipo] of [[arribos,'ETA'],[zarpes,'ETD']]) {
    const [cab,...datos]=filas;
    const columnas=cab?.map(clave);
    if (!columnas || !columnas[0]?.endsWith('DUE') || columnas[1]!=='NAVE' || columnas[2]!==tipo)
      throw Error('VUCE cambió las columnas de '+tipo);
    const lugar=columnas.indexOf('LUGAR'), atraque=columnas.indexOf('ETB'), clase=columnas.indexOf('TIPO NAVE');
    for (const f of datos) {
      const due=clave(f[0]), m=due.match(/^([A-Z]{3})-20\d\d-\d{3,7}$/);
      if (!m || !Object.hasOwn(puertos,m[1]) || f.length!==columnas.length) continue;
      const nave=campo(f[1]), fecha=fechaVUCE(f[2]);
      if (!fecha || Date.parse(fecha)<ahora-14*DIA || Date.parse(fecha)>ahora+31*DIA) continue;
      const n=escalas.get(due)||{due,puerto:puertos[m[1]],nave,terminal:'Sin terminal informado',eta:null,etb:null,etd:null};
      if (clave(n.nave)!==clave(nave)) throw Error('Dos nombres para un mismo DUE');
      const llave=tipo.toLowerCase();
      if(n[llave] && n[llave]!==fecha) throw Error('Fechas incompatibles para la misma escala');
      n[llave]=fecha;
      if (lugar>=0 && !vacio(f[lugar]) && (tipo==='ETA'||n.terminal==='Sin terminal informado')) n.terminal=campo(f[lugar],145);
      if (clase>=0 && !vacio(f[clase])) n.tipo=campo(f[clase],65);
      if (atraque>=0 && !vacio(f[atraque])) n.etb=fechaVUCE(f[atraque]);
      escalas.set(due,n);
    }
  }
  const registros=[...escalas.values()].filter(n=>{
    if (n.etd && Date.parse(n.etd)<=ahora) return false;
    if (n.etd && (n.etb||n.eta) && n.etd<=(n.etb||n.eta)) return false;
    if (n.etb && Math.abs(ahora-Date.parse(n.etb))>31*DIA) return false;
    return n.etd || (n.etb||n.eta)?.slice(0,10)>=hoy;
  });
  if(!registros.length) throw Error('Sin movimientos nacionales vigentes');
  return registros;
}

async function elegirDia(p,campo,iso,base) {
  const [y,m,d]=iso.split('-').map(Number);
  await campo.click();
  const cal=p.locator('mat-calendar:visible').first();
  await cal.waitFor();
  if(iso.slice(0,7)!==base.slice(0,7)) await cal.locator('button.mat-calendar-next-button').click();
  const boton=cal.locator('button.mat-calendar-body-cell').filter({hasText:new RegExp('^\\s*'+d+'\\s*$')}).first();
  const etiqueta=clave(await boton.getAttribute('aria-label'));
  if(etiqueta!==d+' DE '+meses[m-1]+' DE '+y) throw Error('No coincide la fecha de VUCE');
  await boton.click();
  await cal.waitFor({state:'hidden'});
  if(await campo.inputValue()!==DOS(d)+'/'+DOS(m)+'/'+y) throw Error('Fecha de consulta no seleccionada');
}

// Las tablas auxiliares para móviles repiten los datos. Leer solo las filas de
// la tabla principal y cotejar la cantidad final con el total de la interfaz.
async function paginaVUCE(p,tipo,primera,tamano=25) {
  try { await p.waitForFunction(({tipo,primera,tamano})=>{
    const t=document.querySelector('table');
    const c=document.body.innerText.match(/(\d+) al (\d+) de (\d+) resultados/i);
    if(!c||Number(c[1])!==primera||Number(c[2])!==Math.min(primera+tamano-1,Number(c[3]))||Number(c[3])<1)return false;
    return t?.rows[0]?.cells[2]?.innerText.trim()===tipo && t.rows.length===Number(c[2])-primera+2 &&
      t.rows[1]?.cells[0]?.innerText.includes('-20');
  },{tipo,primera,tamano},{timeout:32000}); }
  catch {
    const vista=await p.locator('table').first().evaluate(t=>[t.rows[0]?.cells[2]?.innerText,t.rows.length-1]);
    const cantidad=(await p.locator('body').innerText()).match(/(\d+) al (\d+) de (\d+) resultados/i)?.[0];
    throw Error('Se esperaba '+tipo+' desde el registro '+primera+' en grupos de '+tamano+'. Lectura '+vista.join(' ')+' · '+(cantidad||'sin total'));
  }
  const r=await filas(p.locator('table').first());
  const m=(await p.locator('body').innerText()).match(/(\d+) al (\d+) de (\d+) resultados/i);
  return {filas:r.slice(1),cab:r[0],total:Number(m[3])};
}
// La descarga nativa de VUCE evita mezclar páginas que cambian durante la
// consulta. Leemos celdas de texto, sin abrir Excel ni ejecutar contenido.
const lectorXLSX=String.raw`
import sys, io, json, zipfile, xml.etree.ElementTree as ET
z=zipfile.ZipFile(io.BytesIO(sys.stdin.buffer.read()))
def xml(name):
    file=z.getinfo(name)
    if file.file_size>12000000: raise ValueError('Tamaño de hoja inesperado')
    b=z.read(file)
    if b'<!' in b: raise ValueError('Formato de XML inesperado')
    return ET.fromstring(b)
shared=[''.join(x.itertext()) for x in xml('xl/sharedStrings.xml').findall('{*}si')]
rows=[]
for row in xml('xl/worksheets/sheet1.xml').findall('.//{*}row'):
    cells=['']*16
    for c in row.findall('{*}c'):
        col=c.get('r','')[:1]
        if not col or col<'A' or col>'P' or c.find('{*}f') is not None: continue
        v=c.findtext('{*}v') or ''
        if c.get('t')=='s' and v: v=shared[int(v)]
        cells[ord(col)-65]=v.strip()
    if any(cells): rows.append(cells)
print(json.dumps(rows,ensure_ascii=False))
`;
export function tablaInforme(hoja,tipo,desde,hasta) {
  const dia=s=>s.split('-').reverse().join('/');
  if(!hoja.slice(0,5).some(r=>r.some(v=>limpio(v)==='Del '+dia(desde)+' al '+dia(hasta))))
    throw Error('Período del informe de VUCE distinto al solicitado');
  const cab=hoja.findIndex(r=>clave(r[0]).endsWith('DUE')&&clave(r[1])==='NAVE'&&clave(r[2])===tipo);
  if(cab<0 || cab>8)throw Error('El archivo de VUCE no corresponde a '+tipo);
  const datos=hoja.slice(cab+1).filter(r=>/^[A-Z]{3}-20\d\d-\d+/.test(r[0]));
  if(datos.length<2||datos.length>1400 || new Set(datos.map(f=>f[0])).size!==datos.length)
    throw Error('Informe sin registros únicos');
  if(datos.some(r=>r[2].slice(0,10)<desde||r[2].slice(0,10)>hasta))throw Error('Informe fuera del período');
  return [hoja[cab],...datos];
}
async function exportarVUCE(p,tipo,desde,hasta) {
  const boton=p.locator('button').filter({hasText:/Exportar/}).first();
  await boton.click({timeout:6000});
  const dialogo=p.getByRole('dialog').last();
  try {
    await dialogo.locator('input[value="xlsx"]').check({timeout:5500});
    const [archivo]=await Promise.all([
      p.waitForEvent('download',{timeout:28000}),
      dialogo.locator('button').filter({hasText:/Descargar/i}).first().click({timeout:5000})
    ]);
    if(!archivo.suggestedFilename().endsWith('.xlsx'))throw Error('No se recibió una hoja de cálculo');
    const ruta=await archivo.path();
    if(!ruta || fs.statSync(ruta).size>5000000) throw Error('Tamaño de archivo inesperado');
    const hoja=JSON.parse(execFileSync('python3',['-c',lectorXLSX],{
      input:fs.readFileSync(ruta),encoding:'utf8',timeout:10000,maxBuffer:3000000,stdio:['pipe','pipe','pipe']
    }));
    return tablaInforme(hoja,tipo,desde,hasta);
  } finally {
    if(await dialogo.isVisible())await dialogo.locator('button').filter({hasText:/close/i}).first().click({timeout:4000}).catch(()=>{});
  }
}

async function movimientos(p,tipo,desde,hasta) {
  const tam=p.locator('select').filter({hasText:'100'}).first();
  const cantidad=Number(await tam.inputValue());
  let pg=await paginaVUCE(p,tipo,1,cantidad);
  console.log('Inicio de la consulta nacional',tipo,pg.total,'movimientos');
  // Todos los zarpes suelen caber en una sola página. En ese caso el
  // conteo y las filas se obtienen juntos, sin otra descarga ni paginación.
  let usarInforme=tipo==='ETA'||pg.total>100;
  if(!usarInforme && cantidad!==100 && pg.total>cantidad) {
    const inicial=pg;
    try {
      await tam.selectOption({label:'100'});
      pg=await paginaVUCE(p,tipo,1,100);
      if(pg.total!==inicial.total)usarInforme=true;
    } catch { usarInforme=true; }
  }
  if(usarInforme)try {
    const excel=await exportarVUCE(p,tipo,desde,hasta);
    if(excel.length-1!==pg.total)throw Error('La tabla y la descarga no coinciden en cantidad');
    console.log('VUCE',tipo,pg.total,'filas del informe confirmadas');
    return excel;
  } catch(e) {
    console.warn('Comprobando la tabla de VUCE',tipo,e.message.split('\n')[0].slice(0,120));
  }
  if(pg.filas.length<pg.total && pg.filas.length<100) {
    await tam.selectOption({label:'100'});
    pg=await paginaVUCE(p,tipo,1,100);
  }
  const salida=[...pg.filas], total=pg.total;
  if(total>1400) throw Error('Volumen inesperado en VUCE');
  while(salida.length<total) {
    const siguiente=p.getByText('chevron_right',{exact:true}).first();
    const boton=siguiente.locator('..');
    await boton.click({timeout:7000});
    const next=await paginaVUCE(p,tipo,salida.length+1,100);
    if(next.total!==total || !next.filas.length || next.filas[0][0]===pg.filas[0][0]) throw Error('Cambió la paginación de VUCE');
    salida.push(...next.filas);
    pg=next;
  }
  if(salida.length!==total || new Set(salida.map(f=>f[0])).size!==total) throw Error('Cantidad o duplicados en VUCE');
  console.log('VUCE',tipo,total,JSON.stringify([...new Set(salida.map(r=>r[0].slice(0,3)))]));
  return [pg.cab,...salida];
}
async function filtrarNacional(p,tipo,desde,hasta) {
  const filtros=p.locator('button').filter({hasText:/Filtros/i}).first();
  const todos=p.locator('select').filter({hasText:'TODOS LOS PUERTOS'}).first();
  const op=p.locator('select').filter({hasText:'SELECCIONE'}).first();
  const actual=p.locator('table').first();
  if (tipo==='ETD'){
    await p.locator('button').filter({hasText:/ZARPE/i}).first().click();
    await actual.locator('tr').first().filter({hasText:'ETD'}).waitFor();
  }
  await p.waitForLoadState('networkidle',{timeout:5000}).catch(()=>{});
  await actual.locator('tr').nth(1).waitFor({state:'attached',timeout:8500}).catch(()=>{});
  const panelAbierto=()=>todos.evaluate(e=>e.getBoundingClientRect().left<innerWidth-30);
  if(!await panelAbierto())await filtros.click();
  // Al iniciar o cambiar de pestaña la lista puede seguir cargándose y
  // restablecer Callao después de elegir el alcance nacional.
  await todos.locator('option').nth(2).waitFor({state:'attached',timeout:12000});
  if (await op.locator('option').count()>1) {
    if(clave(await op.locator('option').nth(1).textContent())!=='PROGRAMACION DE ARRIBO Y ZARPE') throw Error('Tipo de operación no reconocido');
    await op.selectOption({index:1});
  }
  const check=p.locator('input[type=checkbox]').first();
  if(await check.isChecked()) await check.uncheck();
  const fechas=p.getByPlaceholder('dd/mm/aaaa');
  for (const [i,iso] of [desde,hasta].entries()) {
    if (await fechas.nth(i).inputValue()!==iso.split('-').reverse().join('/')) await elegirDia(p,fechas.nth(i),iso,desde);
  }
  await todos.selectOption({index:1});
  await todos.selectOption({index:0});
  if(clave(await todos.locator('option:checked').innerText())!=='TODOS LOS PUERTOS') throw Error('No se activó la consulta nacional');
  await p.locator('button').filter({hasText:/^Filtrar$/i}).first().click();
  await p.waitForLoadState('networkidle',{timeout:7500}).catch(()=>{});
  if(await panelAbierto())await p.locator('button').filter({hasText:/^\s*close\s*$/i}).first().click({timeout:5000});
}

async function vuce(p) {
  const ahora=Date.now(),desde=lima(ahora).slice(0,10),hasta=lima(ahora+7*DIA).slice(0,10);
  const partes={};
  for (let intento=0;intento<3;intento++){
    try { await abrir(p,URLS.vuce); }
    catch(e) { console.warn('VUCE',e.message.split('\n')[0]); continue; }
    for (const tipo of ['ETA','ETD']) {
      if(partes[tipo]) continue;
      try {
        await filtrarNacional(p,tipo,desde,hasta);
        const listado=await movimientos(p,tipo,desde,hasta);
        if (listado.length<3 || new Set(listado.slice(1).map(f=>f[0].split('-')[0])).size<2) throw Error('La selección no abarca varios puertos');
        if(!listado.slice(1).some(f=>f[2].slice(0,10)>desde))throw Error('Sin confirmación del intervalo de siete días');
        partes[tipo]=listado;
      }catch(e){console.warn('VUCE',tipo,e.message.slice(0,360));}
    }
    if(partes.ETA&&partes.ETD)break;
  }
  if(!partes.ETA&&!partes.ETD)throw Error('No se recuperaron los movimientos nacionales');
  const registros=leerVUCE(partes.ETA||[['N° DUE','Nave','ETA']],partes.ETD||[['N° DUE','Nave','ETD']]);
  return {desde,hasta,parcial:!partes.ETA?'Solo zarpes':!partes.ETD?'Solo arribos':null,registros};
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

// No sustituir una captura nacional completa por otra que solo contiene
// una dirección. El respaldo mantiene su hora original, sin renovarla.
export function conservarNacional(serie,previa,ahora) {
  const edad=ahora-Date.parse(previa?.generado);
  if(serie.parcial && previa?.registros?.length && !previa.parcial && edad>=0 && edad<14*HORA)
    return {...previa,respaldo:true};
  return serie;
}

async function main() {
  const {chromium}=await import('playwright-core');
  const anterior=fs.existsSync(ARCHIVO)?JSON.parse(fs.readFileSync(ARCHIVO,'utf8')).fuentes:{};
  const fuentes={},browser=await chromium.launch({channel:'chrome',chromiumSandbox:true});
  const responsables={vuce,dp,par,sal,ilo};
  let validas=0;
  async function leer([id,lector]){
    const page=await browser.newPage({timezoneId:'America/Lima',locale:'es-PE',acceptDownloads:id==='vuce'});
    page.setDefaultTimeout(18000);
    try {
      const serie=validarFuente(await lector(page),Date.now(),anterior[id]);
      fuentes[id]=id==='vuce'?conservarNacional(serie,anterior[id],Date.now()):serie;
      if(fuentes[id].respaldo){
        console.warn('::warning::VUCE entregó una consulta parcial. Se mantiene la consulta completa de '+fuentes[id].generado);
        return;
      }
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
