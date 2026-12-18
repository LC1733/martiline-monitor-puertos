# Martiline Monitor Puertos

Panel de Martiline con programación de naves en **Chile y Perú**. La vista de Chile incluye STI San Antonio, Puerto Valparaíso (TPS / TPV) y el pronóstico de oleaje y viento.

**Ver el panel:** https://lc1733.github.io/martiline-monitor-puertos/

Accesos directos: `#san-antonio` · `#valparaiso` · `#condicion`

## Cómo se actualiza

| Fuente | Frecuencia | Cómo |
|---|---|---|
| STI San Antonio | Diario 14:40 y 16:40 (hora de verano de Chile) | Automático (GitHub Actions lee la página pública de STI) |
| Puerto Valparaíso | Diario a las 12:15 y 16:15 de Chile continental | GitHub Actions descarga y valida el PDF oficial de EPV |
| TPV y TPS | Si falla la revisión de EPV en la rama principal | Chrome lee las tablas públicas de ambos terminales |
| Perú | 05:20, 11:20, 17:20 y 23:20 de Lima | GitHub Actions consulta la VUCE y los terminales disponibles |
| Condición de puertos | Cada 3 horas | Automático (pronóstico Open-Meteo) |

## Perú

[Monitor de Perú](https://lc1733.github.io/martiline-monitor-puertos/peru.html) · [Historial de GitHub Actions](https://github.com/LC1733/martiline-monitor-puertos/actions/workflows/peru.yml)

La página **Perú** usa la hora de Lima (UTC−5). Permite filtrar por puerto, período, atraque, muelle, zarpe y cierre de carga. El buscador admite nave, terminal, viaje y número de DUE (Documento Único de Escala). Cada fila enlaza la fuente y muestra la hora en que se consultó. Los totales reflejan los filtros aplicados. Los puertos sin resultados verificados pueden tener operaciones fuera de la cobertura.

| Fuente | Alcance de la lectura |
|---|---|
| [VUCE](https://landing.vuce.gob.pe/cp2-public/ext-due/) | Arribos y zarpes de los puertos con código reconocido, desde hoy hasta siete días después. Comprueba el período y el total del Excel oficial, con la tabla pública como alternativa. Combina arribos y zarpes por DUE y nombre de nave. |
| [DP World Callao](https://naves.dpworldcallao.com.pe/programacion/) | Atraque y zarpe estimados, viajes, estado de faena y cierres de carga seca y refrigerada. |
| [Puerto de Paracas](https://www.pdparacas.com.pe/programacion-de-naves/) | Naves anunciadas y en puerto en Pisco, con amarradero cuando figura en la tabla. |
| [Salaverry Terminal Internacional](https://www.sti.com.pe/junta-del-dia) | Última junta válida. Distingue atraque real (ATB), previsto (ETB) y llegada anunciada (ETA). Omite horarios ambiguos como AM y PM sin hora. |
| [ENAPU](https://www.enapu.com.pe/consultaenlinea/Home) | Naves anunciadas y programadas en el terminal de Ilo. |

Para una misma nave se da prioridad al terminal cuando hay una única coincidencia de puerto, terminal, nombre y horarios próximos. Los datos nacionales completan los campos que faltan. Los registros dudosos quedan separados. Los anuncios sin hora de zarpe se retiran al terminar el día de su último horario conocido. Verificar los cierres con el terminal y la apertura del puerto en [DICAPI](https://www.dicapi.mil.pe/estado-de-puertos).

El flujo independiente de Perú está programado a las 05:20, 11:20, 17:20 y 23:20 de Lima. La hora efectiva depende de GitHub Actions. Solo actualiza `data/peru.json` y comprueba la copia pública. El panel vuelve a consultar los datos cada diez minutos mientras la pestaña está visible. Ante fallos individuales se conserva la hora original de la última captura válida y se advierte sobre la cobertura. Si la VUCE entrega únicamente arribos o únicamente zarpes, el monitor conserva la consulta nacional completa anterior durante un máximo de 14 horas desde su captura. Si todas las fuentes fallan se conserva el archivo anterior. El panel excluye lecturas de 26 horas o más y juntas de Salaverry que superan el período de vigencia de dos días calendario.

Las pruebas de lectura se ejecutan con `node --test tests/peru.test.mjs`. La captura usa Node.js 22, Chrome, Playwright Core, Python 3 para los informes XLSX y pdftotext para la junta de Salaverry. No requiere credenciales de los terminales ni publica los documentos de origen.

## Vigilancia automática de Chile (alertas)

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
4. Si falla una captura, mantiene los últimos datos y el vigilante revisa la alerta. El panel excluye las naves de una planificación vencida de los indicadores y la vista activa. **Ver todo** permite consultar el histórico.

El panel consulta los datos de Valparaíso al abrirlo y cada 10 minutos mientras la pestaña esté visible. Si EPV cambia la dirección de descarga, revisar `scripts/descargar-epv.sh` y los enlaces del panel.

### Respaldo automático por terminal

Cuando la lectura de EPV en `main` termina con error, [Respaldo Valparaíso por terminal](https://github.com/LC1733/martiline-monitor-puertos/actions/workflows/terminales.yml) consulta las siguientes fuentes públicas. También se puede ejecutar desde **Run workflow** en `main`. Cada fuente conserva su propia fecha de captura en `data/terminales.json`.

- [TPV](https://tosweb.tpvsa.com/portal/publico/planificacion) publica los horarios estimados de arribo, atraque y zarpe en los sitios 6 a 8. El panel indica cuándo se publicó la planificación.
- [TPS](https://www.tps.cl/planificacion-de-faenas) publica cierres de inscripción y ventanas de recepción de carga. El panel indica cuándo se consultó la página. Los plazos de carga no permiten deducir los atraques de los sitios 1 a 5. Verificar cortes especiales y restricciones en el terminal.
- [EPV · Naves en puerto](https://www.puertovalparaiso.cl/epv/site/edic/base/port/planificacion_naviera.html) es la fuente del respaldo para el **número de sitio**. Solo se admiten asignaciones explícitas del 1 al 5 en TPS, con fecha reciente y zarpe pendiente. El arribo estimado se muestra por separado. Si la tabla no carga o está vacía, el monitor no puede determinar la ocupación de esos sitios.
- [MSC Chile](https://deadline.mscchile.cl/Stacking_esp.html) publica los días estimados de atraque y zarpe en Valparaíso. Se requiere coincidencia de nave y viaje con las listas de recepción de TPS. La fecha sin hora se mantiene durante todo el día del zarpe en Chile. No confirma que la nave continúe atracada.
- [Yang Ming](https://www.yangming.com/en/ebusiness/schedule/port_schedule) permite buscar Valparaíso (CLVAP). Para cada escala en TPS, se revisa la ficha de la nave y se comprueba puerto, terminal, llegada y salida. La hora de atraque procede de la columna **Berth**.
- [EPV · Cruceros](https://www.puertovalparaiso.cl/itinerario-de-cruceros) permite identificar las escalas aceptadas en TPS y sus horas de atraque y zarpe.

El [panel de Valparaíso](https://lc1733.github.io/martiline-monitor-puertos/#valparaiso) muestra este respaldo solo si falta una planificación vigente de EPV. La alerta general continúa activa y las tablas quedan fuera de los indicadores. La vista inicial incluye siete días. **Ver todo** incluye también las escalas posteriores disponibles, hasta 21 días para TPS. La cobertura de navieras es parcial.

Si una fuente falla, se conserva su captura con la fecha original, salvo las asignaciones de sitio, que se retiran si no se pueden verificar. Se ocultan las capturas de 30 horas o más, las publicaciones de TPV de 72 horas o más, los zarpes y plazos ya transcurridos. Al recuperar una planificación de EPV vigente, el panel vuelve a mostrar la grilla general.

### Carga de respaldo

Si la descarga desde GitHub falla y se dispone de un PDF vigente, se puede subir el archivo oficial con el nombre `planificacion.pdf` a [valparaiso/](https://github.com/LC1733/martiline-monitor-puertos/upload/main/valparaiso). El flujo validará esa copia sin volver a descargarla. Para evitar exponer información privada en este repositorio público, subir únicamente la planificación pública de EPV.

### Respaldo opcional desde una red con acceso a EPV

Si EPV responde en una oficina pero falla desde GitHub, `scripts/respaldo-epv.mjs` puede enviar el PDF oficial a la misma validación de Actions. El flujo principal funciona de manera independiente. El repositorio no instala ninguna tarea en los equipos.

1. En una copia de este proyecto, con Node.js 22 y curl disponibles, ejecutar `npm install --ignore-scripts`.
2. Probar con `node scripts/respaldo-epv.mjs`. Esta prueba descarga en una carpeta temporal y verifica el documento sin publicarlo.
3. Si el PDF es vigente y el equipo ya tiene GitHub CLI con una sesión autorizada para este repositorio, `node scripts/respaldo-epv.mjs --publicar` compara las fechas y envía únicamente un PDF oficial con cambios. No se deben guardar contraseñas ni tokens en el proyecto. El panel solo se actualiza si Actions valida la copia.
4. Si se decide activar este respaldo en Windows, el Programador de tareas puede ejecutar `node.exe` con los argumentos `"C:\ruta\del\proyecto\scripts\respaldo-epv.mjs" --publicar` desde la cuenta que ya tiene acceso. Usar la ruta real del equipo y horas posteriores a los intentos de GitHub, por ejemplo 12:30 y 16:30 en Chile.

### Comprobación local

Con Node.js 22 y las dependencias de `package.json` instaladas, ejecutar `node --test`. Las pruebas usan el PDF guardado y una carpeta temporal. La validación de una captura real usa siempre la hora actual.

## Notas

- Datos obtenidos de información pública de cada terminal; los horarios pueden cambiar sin aviso. Confirmar con la naviera o el terminal antes de comprometer plazos con clientes.
- La condición oficial de puerto la determina la Capitanía de Puerto (Autoridad Marítima). Los niveles de oleaje y viento son referenciales.
- No se capturan los nombres ni teléfonos de superintendentes que publica STI.
- Open-Meteo es gratuito solo para uso no comercial. Para uso comercial, contratar una clave y guardarla como secreto `OPEN_METEO_KEY` en *Settings → Secrets and variables → Actions*.
