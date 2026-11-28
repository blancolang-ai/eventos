# Slot Cóbreces - Eventos · Simulador de nieve para rallies de Scalextric
PWA (HTML/CSS/JS sin frameworks) que lee el Excel del rally (el mismo de WRS-Live), saca un **parte meteorológico** por etapa y, al pulsar «Comienzo etapa X», anuncia las **nevadas** (harina) de esa etapa con su intensidad: **baja, media o alta**.
En vivo: https://blancolang-ai.github.io/eventos/ · Versión anterior (2.0.0, congelada): https://blancolang-ai.github.io/eventos/v2/

Versión: 3.1.2 (versionado semántico; hasta la v13 se usaba un número entero).

## Cómo funciona
- **Cargar Excel** (.xlsx). Se lee en el navegador, sin librerías: un lector zip propio (`xlsx.js`) con `DecompressionStream('deflate-raw')` y, si no existe, un inflate propio. Se usa la pestaña anterior a «Plantilla», igual que WRS-Live. Se muestra «Pestaña: X · Rally: Y» y se puede elegir otra. **Solo se guardan el nombre del rally, las etapas, las secciones y los tramos.** Nunca se leen ni guardan los pilotos, los dorsales ni los tiempos. La estructura queda fija al cargar.
- **Etapa = día** (viernes, sábado, domingo…), según la fecha del Excel. Agrupa sus secciones y tramos. Un rally de un solo día tiene 1 etapa.
- **Parte**: un % de probabilidad de nieve por etapa, en múltiplos de 10 (10–90). Se puede volver a sortear hasta pulsar «Publicado». Después queda fijo, y para cambiarlo hay que empezar un «Nuevo rally» (con confirmación). No se puede empezar una etapa hasta haber publicado el parte. Se puede copiar o compartir. Todo es determinista: semilla del rally + número de etapa, así que recargar o pulsar dos veces da lo mismo.
- **Modelo**, en `modelo.js` (cuatro sorteos independientes por etapa; si el parte es 0 %, no nieva nunca):
  - **Comienzo:** nieva al empezar con probabilidad = % del parte × `START_SNOW_FACTOR` (0.5): un 20 % en el parte son un 10 % al comienzo; un 50 %, un 25 %; un 90 %, un 45 %; 0 % → nunca. Es independiente de las nevadas de durante la etapa. Si nieva, la intensidad (baja, media o alta) es 1/3 cada una.
  - **Durante la etapa:** con probabilidad p (el % del parte) hay nieve durante la etapa, independiente de si empezó nevando. Si la hay, el número de nevadas depende de la banda (estas no se ponen en t=0: el comienzo es el sorteo anterior):

    | Banda | Probabilidad | Nº de nevadas durante la etapa |
    |---|---|---|
    | baja | p < 40 | 1 (80 %), 2 (20 %) |
    | media | 40–59 | 1 / 2 / 3 (20 / 60 / 20 %) |
    | alta | ≥ 60 | 2 / 3 / 4 (25 / 50 / 25 %) |

    Se reparten de forma uniforme a lo largo de toda la etapa, también en los primeros minutos y al final (solo se evita exactamente t=0, que es el sorteo del comienzo). Entre dos nevadas de durante la etapa hay una separación mínima `MIN_SEP` (≈ 3 min en una etapa de 2 h); no se apartan de la nevada del comienzo, así que quien abre los tramos no está a salvo aunque ya nieve al empezar.
  - Cada nevada de durante la etapa tiene su propia intensidad, también 1/3 cada una, independiente del número de nevadas. Por eso una etapa que empieza seca puede acabar con una nevada alta.
- **Comienzo etapa X**: el botón es manual. Pide la duración (2 h por defecto, editable). Si nieva al comienzo, se muestra en grande «NIEVA · intensidad X» y el crono se queda en 0:00 hasta pulsar «Nieve completada · Arrancar etapa»; las nevadas de durante la etapa se cuentan desde ese momento (también en los demás móviles y en los avisos). Si no nieva al comienzo, el crono arranca solo. El reloj va por marcas de tiempo: la pausa lo congela, y al volver a la app se ponen al día los avisos pendientes. Al comenzar la etapa suena un timbre corto de dos notas (tanto si nieva como si no); la alarma fuerte queda solo para las nevadas de durante la etapa. Solo se anuncia cuando empieza a nevar. Al terminar una etapa se pasa a la siguiente.
- **Pantalla de etapa**: arriba, siempre visible, están el crono, el nombre de la etapa y una tarjeta grande con la última nevada (color según la intensidad, p. ej. «Nevada alta · hace 3 min»), y debajo un listado corto de las de esa etapa. Pausa y Finalizar etapa están siempre visibles junto al crono (solo el organizador). El parte y los tramos van plegados. Al caer una nevada, la vista vuelve arriba.
- Estado en localStorage (`eventos.rally.v3`, validado al cargar). La 2.0 usa `eventos.race.v1`, así que las dos versiones no se pisan.

## Varios móviles y avisos push
El servidor está en `server/`: un Cloudflare Worker con un Durable Object por rally, alarmas y Web Push (RFC 8291 + VAPID con WebCrypto, sin dependencias). La app usa el servidor indicado en `<meta name="push-api">`; si está vacío, todo funciona en local.

**Endpoints**

| Método y ruta | Uso |
|---|---|
| `GET /vapid` | Clave pública VAPID |
| `POST /rally` | Crear rally. 3.0: `{v:3, rally, parte, publicado, sub?, etapa?}`; 2.0: `{durationMs, cfg, events}` |
| `GET /rally/:código` | En 3.0 devuelve el parte, la etapa en marcha y las etapas hechas |
| `POST /rally/:código/{join,leave}` | Unirse a un rally o dejarlo |
| `POST /rally/:código/{pause,resume,finish}` | Pausar, reanudar o finalizar (solo el creador) |
| `POST /rally/:código/{parte,etapa,arrancar,fin-etapa}` | Solo 3.x y solo el creador, con su token. `arrancar` (3.1) pone en marcha el crono después de la nieve del comienzo |

- El servidor guarda únicamente la estructura pública (`nombre`, `etapas`, `secciones`, `tramos {id, nombre, ps}`).
- Un rally 3.0 se borra al finalizar o 7 días después de la última actividad. Uno 2.0 se borra a las 24 h, como antes.
- Como máximo, 10 dispositivos con avisos por rally.
- Un móvil 2.0 no puede unirse a un código 3.0: recibe «No existe». Un móvil 3.0 con un código 2.0 recibe el aviso de abrir la versión 2.0.

Claves VAPID: `node server/gen-vapid.mjs` crea `server/.dev.vars`, que git ignora. La clave privada solo va como secreto de Cloudflare (`wrangler secret put VAPID_PRIVATE`), nunca al repositorio.

## Copia de la 2.0.0 en `v2/`
`v2/` es una copia estática del tag `v2.0.0`.
- Tiene su propio service worker (ámbito `/eventos/v2/`, caché `eventos2-v2.0.0`) y su propio nombre de app («Eventos 2»).
- El service worker de la raíz (`eventos-v3.1.2`) no intercepta nada bajo `v2/` y solo borra cachés `eventos-*`.

## Desarrollo
- Pruebas: `npm i && npx playwright install chromium webkit && npx playwright test`.
  - Proyectos: Chromium Pixel 7, WebKit iPhone 13 y WebKit escritorio.
  - Usa un servidor propio en el puerto 4317 y `wrangler dev` en el 8795.
- Las pruebas usan solo Excel sintéticos, generados en `tests/fixtures/`.
  - `tests/xlsx.spec.js` compara el lector de estructura con el `parser.js` de WRS-Live (copia en `tests/fixtures/wrs-parser.js`).
  - `tests/modelo.spec.js` hace Monte Carlo con semilla.
- Contra la web publicada: `EVENTOS_URL=https://blancolang-ai.github.io/eventos/ npx playwright test`.
- Pruebas del servidor: `cd server && npm i && npm test` (Node ≥ 22).
- Desplegar: `./deploy.sh [patch|minor|major]`.
