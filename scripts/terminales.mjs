// Respaldo operativo por terminal. Nunca sustituye el PDF ni la grilla de EPV.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isoChile, nowChile, sinAcentos, anioCercano } from './tz.mjs';

const TPV = 'https://tosweb.tpvsa.com/portal/publico/planificacion';
const TPS = 'https://www.tps.cl/planificacion-de-faenas';
const MSC = 'https://deadline.mscchile.cl/Stacking_esp.html';
const CRUCEROS = 'https://www.puertovalparaiso.cl/itinerario-de-cruceros';
const EN_PUERTO = 'https://www.puertovalparaiso.cl/epv/site/edic/base/port/planificacion_naviera.html';
const ARCHIVO = 'data/terminales.json';
const HORA = 3600000;
const DIA = 24 * HORA;

export function fecha(texto) {
  const m = String(texto).trim().match(/^(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})\s+(\d{1,2})[:.](\d{2})$/);
  if (!m) throw Error('Formato de fecha desconocido');
  const [, d, mes, a, h, min] = m;
  const y = a.length === 2 ? 2000 + +a : +a;
  if (+mes < 1 || +mes > 12 || +d < 1 || +d > new Date(Date.UTC(y, +mes, 0)).getUTCDate() || +h > 23 || +min > 59)
    throw Error('Fecha u hora inválida');
  return isoChile(y, +mes, +d, +h, +min);
}

function nombre(s) {
  if (!s || s.length > 90 || !/[a-z0-9]/i.test(s) || /[<>@]/.test(s)) throw Error('Identificación de nave inválida');
  return s;
}
export function leerTPV({ encabezado, filas }, ahora = Date.now(), anterior = null) {
  const pub = encabezado.match(/Publicada el\s+(\d{2}\/\d{2}\/\d{4})\s+a las\s+(\d\d?:\d\d)/i);
  const rango = encabezado.match(/(\d{2}\/\d{2}\/\d{4})\s*[–—-]\s*(\d{2}\/\d{2}\/\d{4})/);
  if (!pub || !rango || !filas.length) throw Error('Falta publicación, período o tabla de TPV');
  const publicacion = fecha(pub[1] + ' ' + pub[2]);
  const desde = fecha(rango[1] + ' 00:00'), hasta = fecha(rango[2] + ' 23:59');
  const edad = ahora - Date.parse(publicacion);
  if (edad < -900000 || edad >= 72 * HORA || Date.parse(publicacion) < Date.parse(anterior?.publicacion))
    throw Error('Publicación futura, antigua o anterior a la disponible');
  if (Date.parse(desde) > ahora || Date.parse(hasta) < ahora || Date.parse(hasta) - Date.parse(desde) > 11 * 24 * HORA)
    throw Error('Período de TPV fuera de vigencia');
  // La tabla completa incluye otras semanas. Conservar las escalas del período destacado.
  const registros = [];
  for (const [sitio, nave, horarios] of filas) {
    const s = sitio.match(/^Sitio ([678])$/i);
    const partes = horarios.split(/\s*·\s*/);
    if (!s || partes.length !== 3) throw Error('Sitio u horarios TPV no reconocidos');
    const [eta, etb, etd] = partes.map(x => /^[-–—]$/.test(x) ? null : fecha(x));
    if (!etb || !etd || Date.parse(etd) < Date.parse(etb)) throw Error('Atraque o zarpe TPV sin confirmar');
    if (Date.parse(etd) < Date.parse(desde) || Date.parse(etb) > Date.parse(hasta)) continue;
    registros.push({ nave: nombre(nave), sitio: s[1], eta, etb, etd });
  }
  if (!registros.length) throw Error('Sin registros TPV comprobables en el período');
  return { publicacion, desde, hasta, registros };
}

const limpio = s => sinAcentos(s).toUpperCase().replace(/\s+/g, ' ').trim();
export function leerTPS(tablas, ahora = Date.now()) {
  const registros = [], viajes = new Map();
  for (const { titulo, columnas, filas } of tablas) {
    const t = limpio(titulo);
    const tipo = /CIERRE DE INSCRIPCION/.test(t) ? 'Cierre' : /CARGA SECA/.test(t) ? 'Seca'
      : /REEFER/.test(t) ? 'Reefer' : /FRUTEROS/.test(t) ? 'Fruteros' : null;
    if (!tipo) continue;
    const cab = columnas.map(limpio).join('|');
    if (tipo === 'Cierre' ? cab !== 'NAVE|ROTACION|FECHA HORA CIERRE' : !/^NAVE\|ROT\.?\|FECHA INICIO\|FECHA TERMINO$/.test(cab))
      throw Error('Cambiaron las columnas de TPS');
    for (const [nave, rotacion, a, b] of filas) {
      if (!rotacion && !a) continue; // fila de tabla vacía
      if (!/^\d{2}-\d{3,6}$/.test(rotacion)) throw Error('Rotación TPS inválida');
      const inicio = tipo === 'Cierre' ? null : fecha(a);
      const fin = fecha(tipo === 'Cierre' ? a : b);
      if (inicio && Date.parse(inicio) > Date.parse(fin)) throw Error('Recepción TPS con fechas invertidas');
      // Un stacking cerrado aún identifica el terminal del viaje. No es una hora de atraque.
      const par = limpio(nombre(nave)).match(/^(.+?)\s+V\.\s*([A-Z0-9-]+)$/);
      if (par && inicio && Math.abs(Date.parse(fin) - ahora) < 10 * DIA)
        viajes.set(par[1] + '|' + par[2], { nave: par[1], viaje: par[2], rotacion });
      if (Date.parse(fin) <= ahora || Date.parse(fin) > ahora + 31 * 24 * HORA) continue;
      registros.push({ tipo, nave: nombre(nave), rotacion, inicio, fin });
    }
  }
  if (!registros.length) throw Error('Sin plazos TPS vigentes que se puedan verificar');
  registros.sort((a, b) => Date.parse(a.fin) - Date.parse(b.fin));
  return { registros, viajes: [...viajes.values()] };
}

// MSC publica ETB y ETD por día, sin año ni hora. Usar la fecha de modificación
// del informe, el día de la semana y el cruce de diciembre para fechar cada escala.
const diaChile = ms => new Intl.DateTimeFormat('sv-SE', {timeZone:'America/Santiago'}).format(new Date(ms));
function diaMSC(valor, base) {
  const m = limpio(valor).match(/^(DOMINGO|LUNES|MARTES|MIERCOLES|JUEVES|VIERNES|SABADO) (\d\d?)\/(\d\d?)$/);
  if (!m) throw Error('Día de MSC no reconocido');
  const [y,mes] = base.split('-').map(Number);
  const anio = anioCercano(+m[3], y, mes);
  const iso = fecha(m[2] + '/' + m[3] + '/' + anio + ' 12:00').slice(0,10);
  const dias = ['DOMINGO','LUNES','MARTES','MIERCOLES','JUEVES','VIERNES','SABADO'];
  if (dias[new Date(iso).getUTCDay()] !== m[1]) throw Error('El día de la semana de MSC no coincide');
  return iso;
}

export function leerMSC(filas, modificado, tps, ahora = Date.now()) {
  const sello = Date.parse(modificado);
  if (!Number.isFinite(sello) || sello > ahora + 900000 || ahora - sello > 7 * DIA)
    throw Error('Informe MSC sin fecha de modificación válida y reciente');
  if (!tps?.viajes?.length || !(Math.abs(ahora - Date.parse(tps.generado)) < 30 * HORA))
    throw Error('No hay viajes recientes de TPS para verificar el terminal');
  const registros = new Map(), base = diaChile(sello);
  let reconocidas = 0;
  for (const [cab, cuerpo] of filas) {
    const [n, v, puerto] = cab.split(/\n+/).map(limpio);
    if (puerto !== 'VALPARAISO, CHILE') continue;
    const fechas = limpio(cuerpo).match(/DATE ETB \(VESSEL ON PORT\) ([A-Z]+ \d\d?\/\d\d?) DATE ETD \(VESSEL DEPARTURE\) ([A-Z]+ \d\d?\/\d\d?)/);
    if (!fechas) continue;
    reconocidas++;
    // La mención de Valparaíso por sí sola no identifica el terminal.
    const viaje = tps.viajes.find(x => x.nave === n && x.viaje === v);
    if (!viaje) continue;
    const etb = diaMSC(fechas[1], base), etd = diaMSC(fechas[2], base);
    if (etd < etb || Date.parse(etd)-Date.parse(etb)>14*DIA) throw Error('Plazo de MSC incoherente');
    if (etd < diaChile(ahora) || etb > diaChile(ahora + 21 * DIA)) continue;
    const clave = n+'|'+v;
    const previa = registros.get(clave);
    if (previa && (previa.etb !== etb || previa.etd !== etd)) throw Error('Fechas distintas para el mismo viaje MSC');
    registros.set(clave, { ...viaje, etb, etd });
  }
  if (!reconocidas) throw Error('No se reconocieron filas de Valparaíso con ETB y ETD en MSC');
  return { modificado: new Date(sello).toISOString(), registros: [...registros.values()] };
}

export function leerCruceros(filas, ahora = Date.now()) {
  const [cab, ...datos] = filas;
  if (!cab || !/NAVE\|ESLORA\|AGENCIA\|TERMINAL\|FECHA DE ATRAQUE\|FECHA DE ZARPE\|OBSERVACION/.test(cab.map(limpio).join('|')) || !datos.length)
    throw Error('Cambió el itinerario de cruceros de EPV');
  const registros = [];
  for (const [, n, , , terminal, entrada, salida, estado] of datos) {
    if (limpio(terminal || '') !== 'TPS' || limpio(estado || '') !== 'ACEPTADA') continue;
    const etb = fecha(entrada), etd = fecha(salida);
    if (Date.parse(etd) <= Date.parse(etb)) throw Error('Fechas de crucero invertidas');
    if (Date.parse(etd) > ahora && Date.parse(etb) <= ahora + 21*DIA)
      registros.push({ nave: nombre(n), etb, etd });
  }
  return { registros };
}

// Esta tabla de EPV informa el sitio y el arribo, que no equivale al atraque.
// No asignar números a partir de una fecha, de la naviera o del orden de las filas.
export function leerSitios(filas, ahora = Date.now()) {
  const [cab, ...datos] = filas;
  if (cab?.map(limpio).join('|') !== 'NOMBRE NAVE|SITIO|FECHA ESTIMADA ARRIBO|FECHA ESTIMADA ZARPE|TRG|ESLORA|TERMINAL|AGENCIA|FECHA ASIGNACION')
    throw Error('No se reconoce la tabla Naves en Puerto de EPV');
  const registros = [];
  for (const [n, lugar, llegada, salida, , , terminal, , publicada] of datos) {
    const sitio = limpio(lugar || '').match(/^(?:SITIO )?([1-5])$/);
    if (!sitio || !/^(?:TERMINAL 1(?: \(TPS\))?|TPS)$/.test(limpio(terminal || ''))) continue;
    if (!llegada || !salida || !publicada) continue;
    const eta = fecha(llegada), etd = fecha(salida), asignacion = fecha(publicada);
    const edad = ahora-Date.parse(asignacion);
    if (edad < -900000 || edad >= 7*DIA || Date.parse(etd)<=ahora || Date.parse(etd)<=Date.parse(eta)
        || Date.parse(eta)<ahora-14*DIA || Date.parse(etd)>ahora+14*DIA) continue;
    registros.push({nave:nombre(n),sitio:sitio[1],eta,etd,asignacion});
  }
  return { registros };
}

const YANG = 'https://www.yangming.com/en/ebusiness/schedule/port_schedule';
const esTPS = t => limpio(t) === 'TERMINAL PACIFICO SUR VALPARAISO';
function fechaYang(texto) {
  const m = texto.match(/^(\d{4})\/(\d{2})\/(\d{2}) (\d{2}:\d{2})$/);
  if (!m) throw Error('Fecha de Yang Ming desconocida');
  return fecha(m[3]+'/'+m[2]+'/'+m[1]+' '+m[4]);
}

// En la búsqueda por puerto hay ETA y ETD. Solo la ficha de cada nave publica ETB.
export function leerYang(escala, filas, ahora = Date.now()) {
  const [cab, sub, ...datos] = filas;
  if (cab?.map(limpio).join('|') !== 'PORT|TERMINAL|ARRIVAL|BERTH|DEPARTURE' ||
      sub?.map(limpio).join('|') !== 'DATE|STATUS|DATE|STATUS|DATE|STATUS')
    throw Error('Cambió el itinerario de Yang Ming');
  const [nave,,,, llegada,, salida,,, terminal] = escala;
  if (!esTPS(terminal)) return null;
  const filasTPS = datos.filter(([p,t,a,, , ,z]) => limpio(p) === 'VALPARAISO' && esTPS(t) && a === llegada && z === salida);
  if (filasTPS.length !== 1) return null;
  const [,,a,,b,estado,z,estadoZ] = filasTPS[0];
  if (![estado,estadoZ].every(s => /^(Planned|Estimated|Actual)$/i.test(s)) || !b || /^Actual$/i.test(estadoZ)) return null;
  const eta = fechaYang(a), etb = fechaYang(b), etd = fechaYang(z);
  if (eta > etb || etb >= etd || Date.parse(etd) <= ahora || Date.parse(etb) < ahora - 14*DIA ||
      Date.parse(etb) > ahora + 21*DIA || Date.parse(etd)-Date.parse(eta) > 14*DIA) return null;
  return {nave:nombre(nave), eta, etb, etd, atracada: /^Actual$/i.test(estado)};
}

async function capturarYang(page) {
  const r = await page.goto(YANG, {waitUntil:'domcontentloaded',timeout:30000});
  if (!r?.ok() || new URL(page.url()).origin !== new URL(YANG).origin) throw Error('Yang Ming no disponible');
  await page.waitForLoadState('networkidle',{timeout:11000}).catch(()=>{});
  const puerto = page.getByRole('combobox').first();
  await puerto.click();
  await puerto.pressSequentially('Valp',{delay:140});
  await page.getByText(/^VALPARA[IÍ]SO \(CLVAP\)$/i).first().click();
  await page.getByRole('button',{name:'Search',exact:true}).last().click();
  const tabla = page.locator('table').filter({hasText:/CY Cut-off/i}).first();
  await tabla.locator('tbody tr a').first().waitFor();
  const escalas = await tabla.evaluate(t=>Array.from(t.rows,r=>({
    fila:Array.from(r.cells,c=>c.innerText.trim()), href:r.querySelector('a')?.getAttribute('href')
  })));
  if (escalas[0].fila.map(limpio).join('|') !== 'VESSEL NAME|COMN VOYAGE|VOYAGE|SERVICE LOOP|ARRIVAL|DEPARTURE|CY CUT-OFF|TERMINAL')
    throw Error('Cambiaron las columnas de búsqueda por puerto de Yang Ming');
  const llamadas = escalas.filter(e=>e.fila.length === 10 && esTPS(e.fila[9]));
  if (llamadas.length > 6) throw Error('Revisar volumen del itinerario de Yang Ming');
  const registros = [];
  for (const {fila,href} of llamadas) {
    if (!/^\/en\/ebusiness\/schedule\/vessel_schedule\?vessel=[A-Z0-9]{2,10}$/.test(href))
      throw Error('Enlace de nave no reconocido');
    const url = new URL(href,YANG).href;
    const codigo = new URL(url).searchParams.get('vessel');
    try {
      const respuesta = await page.goto(url,{waitUntil:'domcontentloaded',timeout:25000});
      if (!respuesta?.ok() || new URL(page.url()).origin !== new URL(YANG).origin) throw Error('Ficha de nave no disponible');
      // La naviera divide los tramos del viaje en varias tablas.
      await page.locator('table tr').filter({hasText:/VALPARA[IÍ]SO/i}).first().waitFor({timeout:22000});
      const fichas = await page.locator('table:visible').filter({hasText:/Berth/i}).evaluateAll(ts=>
        ts.map(t=>Array.from(t.rows,r=>Array.from(r.cells,c=>c.innerText.trim()))));
      const datos = fichas.map(f=>leerYang(fila,f)).filter(Boolean);
      if (datos.length === 1) registros.push({...datos[0],codigo});
      else console.warn('Yang Ming',codigo,'sin coincidencia única en',fichas.length,'tramos');
    } catch (e) {
      console.warn('::warning::No se pudo verificar la escala de Yang Ming '+codigo);
      console.warn(e.message.slice(0,220));
    }
  }
  if (llamadas.length && !registros.length) throw Error('No se corroboraron los atraques de Yang Ming');
  return {registros};
}

async function capturarMSC(page, datos) {
  const r = await visitar(page, MSC);
  const filas = await page.locator('table').first().evaluate(t => Array.from(t.rows, fila =>
    Array.from(fila.cells, c => c.innerText.trim())).filter(f => f.length === 2));
  return leerMSC(filas, r.headers()['last-modified'], datos.tps);
}

async function capturarCruceros(page) {
  await visitar(page, CRUCEROS);
  const tabla = page.locator('table').filter({hasText:/Fecha de Atraque/i}).first();
  return leerCruceros(await tabla.evaluate(t => Array.from(t.rows, r => Array.from(r.cells, c => c.innerText.trim()))));
}

async function capturarSitios(page) {
  await visitar(page, EN_PUERTO);
  const boton = page.getByText(/^Naves en Puerto$/i).first();
  if (await boton.isVisible()) await boton.click();
  const tabla = page.locator('table').filter({ hasText:/Fecha Asignaci[oó]n/i }).first();
  await tabla.locator('tr').nth(1).waitFor({state:'visible', timeout:10000}).catch(()=>{});
  // Solo interpretar registros que el puerto muestra al público.
  return leerSitios(await tabla.evaluate(t => Array.from(t.rows)
    .filter((r,i) => i === 0 || r.getClientRects().length)
    .map(r => Array.from(r.cells, c => c.textContent.trim()))));
}

async function visitar(page, url) {
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
  if (!r?.ok() || new URL(page.url()).origin !== new URL(url).origin) throw Error('Página no disponible o redirigida');
  await page.locator(url === TPV || url === TPS ? 'table tbody tr' : 'table tr').first().waitFor();
  return r;
}

async function capturarTPV(page, anterior) {
  await visitar(page, TPV);
  const encabezado = (await page.locator('body').innerText()).slice(0, 300);
  const tabla = page.locator('table').filter({ hasText: /ETA\s*\/\s*ETB\s*\/\s*ETD/i });
  // Seleccionar únicamente sitio, nave y horarios. No almacenar nombres del personal.
  const filas = await tabla.locator('tbody tr').evaluateAll(rows =>
    rows.map(r => [0, 1, 4].map(i => r.cells[i]?.innerText.trim() || '')));
  return leerTPV({ encabezado, filas }, Date.now(), anterior);
}

async function tablasTPS(page) {
  // Mostrar 100 filas por tabla para evitar tomar solo las primeras diez.
  for (const selector of await page.locator('.dataTables_length select:visible, .dt-length select:visible').all())
    if (await selector.locator('option[value="100"]').count()) await selector.selectOption('100');
  if (await page.locator('.paginate_button.next:not(.disabled):visible, .dt-paging-button.next:not(.disabled):visible').count())
    throw Error('TPS tiene páginas pendientes de leer');
  return page.locator('table:visible').evaluateAll(tables => tables.map(table => {
    const titulo = table.ownerDocument.evaluate('preceding::h4[1]', table, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue;
    const valores = r => Array.from(r.cells, c => c.innerText.trim());
    return { titulo: titulo?.innerText || '', columnas: valores(table.rows[0]), filas: Array.from(table.tBodies[0].rows, valores) };
  }));
}

async function capturarTPS(page) {
  await visitar(page, TPS);
  const cierres = await tablasTPS(page);
  const cerrar = page.getByRole('button', { name: 'Close', exact: true });
  if (await cerrar.isVisible()) await cerrar.click();
  await page.getByRole('button', { name: /Recepción stacking de embarque/i }).click();
  await page.locator('table[id^="STACKING"] tbody tr').first().waitFor();
  const recepcion = await tablasTPS(page);
  if (!cierres.length || !recepcion.length) throw Error('Faltan tablas de TPS');
  return leerTPS([...cierres, ...recepcion]);
}

async function main() {
  const { chromium } = await import('playwright-core');
  const datos = fs.existsSync(ARCHIVO) ? JSON.parse(fs.readFileSync(ARCHIVO, 'utf8')) : {};
  const browser = await chromium.launch({ channel: 'chrome', chromiumSandbox: true });
  let guardadas = 0;
  try {
    for (const [id, capturar] of [['tpv', capturarTPV], ['tps', capturarTPS], ['msc', capturarMSC], ['cruceros', capturarCruceros], ['sitios', capturarSitios], ['yang', capturarYang]]) {
      const page = await browser.newPage({ timezoneId: 'America/Santiago', locale: 'es-CL', acceptDownloads: false });
      page.setDefaultTimeout(20000);
      try {
        const serie = await capturar(page, id === 'tpv' ? datos.tpv : datos);
        datos[id] = { generado: nowChile(), ...serie };
        if (id === 'tpv' || id === 'tps' || serie.registros.length) guardadas++;
        console.log(id.toUpperCase(), serie.publicacion || datos[id].generado, serie.registros.length, 'registros validados');
      } catch (e) {
        if (id === 'sitios') delete datos.sitios;
        console.warn('::warning::No se renovó ' + id.toUpperCase());
        console.warn(e.message.slice(0, 220));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); }
  if (!guardadas) throw Error('Ningún terminal produjo información válida');
  fs.writeFileSync(ARCHIVO, JSON.stringify(datos, null, 2) + '\n');
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
}
