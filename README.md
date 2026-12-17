# Martiline Monitor Puertos

Panel interno de Martiline con la programación de naves de **STI San Antonio** y **Puerto Valparaíso (TPS / TPV)**, y la **condición de oleaje y viento** frente a ambos puertos.

**Ver el panel:** https://lc1733.github.io/martiline-monitor-puertos/

Accesos directos: `#san-antonio` · `#valparaiso` · `#condicion`

## Cómo se actualiza

| Fuente | Frecuencia | Cómo |
|---|---|---|
| STI San Antonio | Diario 14:40 y 16:40 (hora de verano de Chile) | Automático (GitHub Actions lee la página pública de STI) |
| Puerto Valparaíso | Diario a las 12:15 y 16:15 de Chile continental | GitHub Actions descarga y valida el PDF oficial de EPV |
| Condición de puertos | Cada 3 horas | Automático (pronóstico Open-Meteo) |

## Vigilancia automática (alertas)

El workflow **Vigilancia de salud** (`scripts/salud.mjs`) corre cada hora y apenas termina cualquier captura. Revisa:

- que cada fuente esté al día (condición cada 3 h, STI diario, PDF de Valparaíso vigente);
- que los datos tengan contenido (puertos, horas de pronóstico, naves);
- que ningún workflow esté fallando o desactivado por GitHub;
- que el panel publicado responda.

Si algo deja de funcionar, por la causa que sea, abre el issue **"⚠️ Monitor de Puertos — alerta de funcionamiento"** mencionando a @LC1733 (llega por correo). Solo vuelve a notificar si cambia el tipo de problema, y **cierra el issue solo** cuando todo se normaliza. La consulta a Open-Meteo reintenta 3 veces antes de dar por fallida una ejecución.

## Planificación automática de Valparaíso

[Lectura PDF Valparaíso](https://github.com/LC1733/martiline-monitor-puertos/actions/workflows/valparaiso.yml) consulta el [PDF oficial](https://pln.puertovalparaiso.cl/pln/pdf) enlazado en [Puerto Valparaíso](https://www.puertovalparaiso.cl/planificacion_naviera). Usa la zona horaria `America/Santiago` y admite ejecución inmediata con **Run workflow** en `main`. El inicio efectivo puede variar según la disponibilidad de GitHub.

1. Descarga un archivo temporal. Ante una demora de conexión reintenta hasta dos veces.
2. Revisa el PDF, los ocho sitios, las fechas y los registros. Descarta las publicaciones futuras, vencidas o anteriores a la guardada.
3. Publica juntos el PDF y `data/valparaiso.json` cuando cambia la planificación. Una respuesta idéntica conserva las fechas originales.
4. Si falla una captura, mantiene los últimos datos y el vigilante revisa la alerta. El panel excluye las naves de una planificación vencida de los indicadores y la vista activa. En **Valparaíso** se ofrece también la tabla de EPV desde el navegador si el puerto está disponible. **Ver todo** permite consultar el histórico.

El panel consulta los datos de Valparaíso al abrirlo y cada 10 minutos mientras la pestaña esté visible. Si EPV cambia la dirección de descarga, revisar `scripts/descargar-epv.sh` y los enlaces del panel.

### Carga de respaldo

Si la descarga desde GitHub falla y se dispone de un PDF vigente, se puede subir el archivo oficial con el nombre `planificacion.pdf` a [valparaiso/](https://github.com/LC1733/martiline-monitor-puertos/upload/main/valparaiso). El flujo validará esa copia sin volver a descargarla. Para evitar exponer información privada en este repositorio público, subir únicamente la planificación pública de EPV.

### Comprobación local

Con Node.js 22 y las dependencias de `package.json` instaladas, ejecutar `node --test tests/valparaiso.test.mjs`. Las pruebas usan el PDF guardado y una carpeta temporal. La validación de una captura real usa siempre la hora actual.

## Notas

- Datos obtenidos de información pública de cada terminal; los horarios pueden cambiar sin aviso. Confirmar con la naviera o el terminal antes de comprometer plazos con clientes.
- La condición oficial de puerto la determina la Capitanía de Puerto (Autoridad Marítima). Los niveles de oleaje y viento son referenciales.
- No se capturan los nombres ni teléfonos de superintendentes que publica STI.
- Open-Meteo es gratuito solo para uso no comercial. Para uso comercial, contratar una clave y guardarla como secreto `OPEN_METEO_KEY` en *Settings → Secrets and variables → Actions*.
