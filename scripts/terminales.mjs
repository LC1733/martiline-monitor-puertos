// Respaldo operativo por terminal. Nunca sustituye el PDF ni la grilla de EPV.
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { isoChile, nowChile, sinAcentos } from './tz.mjs';

const TPV = 'https://tosweb.tpvsa.com/portal/publico/planificacion';
const TPS = 'https://www.tps.cl/planificacion-de-faenas';
const ARCHIVO = 'data/terminales.json';
const HORA = 3600000;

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
  const registros = [];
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
      if (Date.parse(fin) <= ahora || Date.parse(fin) > ahora + 31 * 24 * HORA) continue;
      registros.push({ tipo, nave: nombre(nave), rotacion, inicio, fin });
    }
  }
  if (!registros.length) throw Error('Sin plazos TPS vigentes que se puedan verificar');
  registros.sort((a, b) => Date.parse(a.fin) - Date.parse(b.fin));
  return { registros };
}

async function visitar(page, url) {
  const r = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 35000 });
  if (!r?.ok() || new URL(page.url()).origin !== new URL(url).origin) throw Error('Página no disponible o redirigida');
  await page.locator('table tbody tr').first().waitFor();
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
    for (const [id, capturar] of [['tpv', capturarTPV], ['tps', capturarTPS]]) {
      const page = await browser.newPage({ timezoneId: 'America/Santiago', locale: 'es-CL', acceptDownloads: false });
      page.setDefaultTimeout(20000);
      try {
        const serie = await capturar(page, datos[id]);
        datos[id] = { generado: nowChile(), ...serie };
        guardadas++;
        console.log(id.toUpperCase(), serie.publicacion || datos[id].generado, serie.registros.length, 'registros validados');
      } catch (e) {
        console.warn('::warning::No se renovó ' + id.toUpperCase() + '. Se mantiene la captura anterior con su fecha.');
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
