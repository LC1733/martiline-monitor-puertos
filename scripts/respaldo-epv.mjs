// Opcional para un equipo con acceso a EPV. Sin --publicar solo prueba la descarga y lectura.
// Usa GitHub CLI para enviar exclusivamente el PDF oficial y conserva la validación en Actions.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { procesar, validar } from './valparaiso.mjs';

const repo = 'LC1733/martiline-monitor-puertos';
const contenido = 'repos/' + repo + '/contents/';
const pdf = contenido + 'valparaiso/planificacion.pdf';

function api(ruta, cuerpo) {
  const args = ['api', '--hostname', 'github.com', ruta];
  if (cuerpo) args.push('--method', 'PUT', '--input', '-');
  return JSON.parse(execFileSync('gh', args, {
    input: cuerpo ? JSON.stringify(cuerpo) : undefined, encoding: 'utf8', maxBuffer: 20 * 1024 * 1024,
    env: { ...process.env, GH_PROMPT_DISABLED: '1' },
  }));
}

export async function revisar(archivo, { publicar = false, github = api, ahora = Date.now() } = {}) {
  const nuevo = await procesar(archivo);
  validar(nuevo, null, ahora);
  if (!publicar) return 'EPV · ' + nuevo.publicacion + ' · ' + nuevo.naves.length + ' registros. Prueba sin escritura.';
  const copia = github(pdf + '?ref=main');
  const datos = github(contenido + 'data/valparaiso.json?ref=main');
  const anterior = JSON.parse(Buffer.from(datos.content, 'base64').toString('utf8'));
  validar(nuevo, anterior, ahora);
  if (nuevo.publicacion_fecha === anterior.publicacion_fecha &&
      isDeepStrictEqual(nuevo.ventana, anterior.ventana) && isDeepStrictEqual(nuevo.naves, anterior.naves)) {
    return 'La planificación de GitHub ya coincide con EPV.';
  }
  const archivoBase64 = readFileSync(archivo, 'base64');
  if (copia.content?.replace(/\s/g, '') === archivoBase64) {
    throw new Error('La copia ya llegó a GitHub. Revisar la lectura en Actions.');
  }
  const res = github(pdf, {
    branch: 'main', sha: copia.sha, message: 'Recibir planificación pública de EPV del ' + nuevo.publicacion,
    content: archivoBase64,
  });
  return 'PDF enviado para validación en GitHub Actions · ' + res.commit.html_url;
}

async function main() {
  if (process.argv.length > 3 || (process.argv[2] && process.argv[2] !== '--publicar')) {
    throw new Error('Uso: node scripts/respaldo-epv.mjs [--publicar]');
  }
  const dir = mkdtempSync(join(tmpdir(), 'epv-'));
  try {
    const archivo = join(dir, 'epv.pdf');
    execFileSync(process.platform === 'win32' ? 'curl.exe' : 'curl', [
      '--disable', '--silent', '--show-error', '--fail', '--proto', '=https', '--connect-timeout', '15',
      '--max-time', '45', '--max-filesize', '10485760', '--retry', '2', '--retry-delay', '6',
      '--output', archivo, 'https://pln.puertovalparaiso.cl/pln/pdf',
    ], { stdio: 'inherit' });
    console.log(await revisar(archivo, { publicar: process.argv[2] === '--publicar' }));
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
}
