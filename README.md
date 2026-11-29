# Slot Cóbreces - Eventos · Simulador de nieve para rallies de Scalextric
PWA (HTML/CSS/JS sin frameworks) para crear un rally de 3 etapas (viernes, sábado y domingo), sacar un **parte meteorológico** por etapa y, al pulsar «Comienzo etapa X», anunciar las **nevadas** (harina) de esa etapa, en qué **tramos** (A, B y/o C) y con qué intensidad por tramo: **baja, media o alta**.
En vivo: https://blancolang-ai.github.io/eventos/ · Versión anterior (2.0.0, congelada): https://blancolang-ai.github.io/eventos/v2/

Versión: 3.4.4 (versionado semántico; hasta la v13 se usaba un número entero).

## Cómo funciona
- **Crear rally (3.4.0)**: solo el nombre (opcional; por defecto «Rally», máx. 60 caracteres). Ya no se carga ningún Excel (se quitó el botón, la elección de pestaña, el lector zip/inflate `xlsx.js` y su prueba contra `parser.js` de WRS-Live). Estructura fija: **3 etapas** (Viernes, Sábado, Domingo), cada una con **2 secciones** y en cada sección los tramos **A, B y C** (la nieve solo cae en A, B y C). Los rallies creados antes con Excel (guardados en el aparato o en el servidor) siguen abriendo con su estructura.
- **Etapa** = viernes, sábado o domingo; agrupa sus 2 secciones (mitades de la duración) y sus tramos. Los rallies antiguos del Excel pueden tener otro nº de etapas.
- **Parte**: un % de probabilidad de nieve por etapa, en múltiplos de 10 (10–90). Se puede volver a sortear hasta pulsar «Publicado». Después queda fijo, y para cambiarlo hay que empezar un «Nuevo rally» (con confirmación). No se puede empezar una etapa hasta haber publicado el parte. «Compartir parte» (un solo botón) abre el menú de compartir del móvil o, si no existe, copia el texto y avisa «Parte copiado». Todo es determinista: semilla del rally + número de etapa, así que recargar o pulsar dos veces da lo mismo.
- **Modelo**, en `modelo.js` (cuatro sorteos independientes por etapa; si el parte es 0 %, no nieva nunca):
  - **Comienzo:** nieva al empezar con probabilidad = % del parte × `START_SNOW_FACTOR` (0.5): un 20 % en el parte son un 10 % al comienzo; un 50 %, un 25 %; un 90 %, un 45 %; 0 % → nunca. Es independiente de las nevadas de durante la etapa. Si nieva, cae en la primera sección, con tramos e intensidades como se explica abajo (3.3).
  - **Durante la etapa:** con probabilidad p (el % del parte) hay nieve durante la etapa, independiente de si empezó nevando. Si la hay, el número de nevadas depende de la banda (estas no se ponen en t=0: el comienzo es el sorteo anterior):

    | Banda | Probabilidad | Nº de nevadas durante la etapa |
    |---|---|---|
    | baja | p < 40 | 1 (80 %), 2 (20 %) |
    | media | 40–59 | 1 / 2 / 3 (20 / 60 / 20 %) |
    | alta | ≥ 60 | 2 / 3 / 4 (25 / 50 / 25 %) |

    Se reparten de forma uniforme a lo largo de toda la etapa, también en los primeros minutos y al final (solo se evita exactamente t=0, que es el sorteo del comienzo). **3.3.2**: entre dos nevadas de durante la etapa hay siempre **al menos 15 min** (`MIN_SEP`, en ms; el primer aviso cae como pronto al segundo 1). Si las nevadas sorteadas no caben en la duración con 15 min entre ellas, se colocan solo las que caben, de forma determinista (menos de 15 min: 1; de 16 a 30: 2; de 31 a 45: 3; de 46 min o más: hasta 4), sin romper nunca los 15 min; el comienzo no cuenta ni reserva hueco, y las nevadas no se apartan de él, así que quien abre los tramos no está a salvo aunque ya nieve al empezar.
  - **Tramos afectados (3.3).** No cambia *si* ni *cuándo* nieva (modelo anterior por %), solo *dónde*. Las secciones de una etapa se corren una tras otra, así que la nevada cae en la sección que se está corriendo: la primera mitad de la duración es la primera sección, la segunda mitad la segunda (con N secciones, N tramos iguales de la duración); la nieve del comienzo cae en la primera. Solo nieva en los tramos **A, B y C** (posiciones, no nombres); con la estructura fija de 3.4.0 cada sección tiene los 3. En un rally antiguo del Excel, si la sección tiene menos de 3 tramos, solo los que haya. Cada nevada afecta a **1, 2 o 3 tramos** (1/3 cada nº; con menos tramos disponibles, uniforme entre los posibles), el subconjunto concreto es uniforme (sin tramo central ni preferido) y **cada tramo afectado saca su propia intensidad** baja/media/alta (1/3, independiente). Todo es determinista con semilla + etapa + nº de nevada (flujo propio `mix(mix(semilla, 16·etapa+7), nº)`), igual en todos los dispositivos. La intensidad de la nevada para el color de la tarjeta y el sonido es la máxima de sus tramos.
  - **Aviso (3.3.1)**: a la izquierda, la parte azul (la hora; desde 3.4.4 sin icono grande) como siempre; a la derecha, **una línea por tramo afectado** con su letra y copos según la intensidad: baja ❄, media ❄❄, alta ❄❄❄ (p. ej. «A ❄❄» y debajo «C ❄»). Sin texto «Nieve tramos… Media» (los lectores de pantalla siguen oyendo «intensidad media»). En la tarjeta grande, la lista de últimas nevadas y el historial se ve igual. En la notificación/push (texto plano) va compacto, en orden A, B, C: «A ❄❄ · C ❄», tras el prefijo de siempre; en el comienzo, «❄ Comienzo etapa X · A ❄❄ · C ❄». Los avisos de versiones anteriores se siguen leyendo.
- **Comienzo etapa X**: el botón es manual. Pide la duración (2 h por defecto, editable). Si nieva al comienzo, se muestra en grande el aviso de nieve (p. ej. una línea «A ❄❄») y el crono se queda en 0:00 hasta pulsar «Nieve completada · Arrancar etapa»; las nevadas de durante la etapa se cuentan desde ese momento (también en los demás móviles y en los avisos). Si no nieva al comienzo, el crono arranca solo. El reloj va por marcas de tiempo: la pausa lo congela, y al volver a la app se ponen al día los avisos pendientes. Al comenzar la etapa suena un timbre corto de dos notas (tanto si nieva como si no); la alarma fuerte queda solo para las nevadas de durante la etapa. Solo se anuncia cuando empieza a nevar. Al terminar una etapa se pasa a la siguiente.
- **Varios dispositivos (3.2)**: con el código, cualquiera puede empezar etapa, arrancar, pausar, finalizar y publicar o repetir el parte (si no está publicado); el estado se sincroniza por consulta periódica y por push, y al unirse se descarga el rally entero y se guarda en el dispositivo.
- **Pantalla de etapa**: arriba, siempre visible, están el crono, el nombre de la etapa y una tarjeta grande con la última nevada (color según la intensidad, p. ej. «A ❄❄» y «C ❄» en dos líneas, «hace 3 min»), y debajo un listado corto de las de esa etapa. Pausa y Finalizar etapa están siempre visibles junto al crono (en cualquier dispositivo del rally). El parte (un recuadro compacto por etapa con su %, y «Otro parte», «Marcar como publicado» y «Compartir parte») está siempre visible justo debajo, sin desplegables. Al caer una nevada, la vista vuelve arriba.
- Estado en localStorage (`eventos.rally.v3`, validado al cargar). La 2.0 usa `eventos.race.v1`, así que las dos versiones no se pisan.

## Varios móviles y avisos push
El servidor está en `server/`: un Cloudflare Worker con un Durable Object por rally, alarmas y Web Push (RFC 8291 + VAPID con WebCrypto, sin dependencias). La app usa el servidor indicado en `<meta name="push-api">`; si está vacío, todo funciona en local.

**Endpoints**

| Método y ruta | Uso |
|---|---|
| `GET /vapid` | Clave pública VAPID |
| `POST /rally` | Crear rally. 3.0: `{v:3, rally, parte, publicado, sub?, etapa?}`; 2.0: `{durationMs, cfg, events}` |
| `GET /rally/:código` | En 3.x devuelve la estructura, el parte, la semilla, la etapa en marcha y las etapas hechas (es lo que descarga un dispositivo al unirse) |
| `POST /rally/:código/{join,leave}` | Unirse a un rally o dejarlo |
| `POST /rally/:código/{pause,resume}` | Pausar o reanudar. 2.0: solo el creador (token). 3.2: cualquier dispositivo con el código |
| `POST /rally/:código/finish` | Borrar el rally del servidor: solo con el token del creador (lo usaban 3.0–3.1; 3.2 ya no lo llama) |
| `POST /rally/:código/{parte,etapa,arrancar,fin-etapa}` | Solo 3.x. **3.2: el código es la credencial** (el token es opcional y se acepta por compatibilidad). Las acciones se serializan en el Durable Object y son idempotentes: dos dispositivos a la vez no duplican la etapa ni el crono (vale la primera). `etapa` solo se acepta si la actual terminó y si el parte coincide con el publicado; `parte` lleva también la `seed` para que todos calculen el mismo plan. `arrancar` (3.1) pone en marcha el crono después de la nieve del comienzo |

- El servidor guarda únicamente la estructura pública (`nombre`, `etapas`, `secciones`, `tramos {id, nombre, ps}`).
- Un rally 3.x se borra 7 días después de la última actividad (o con `finish` + token de 3.0–3.1). En 3.2, «Nuevo rally» solo quita el rally de ese dispositivo. Uno 2.0 se borra a las 24 h, como antes.
- Como máximo, 10 dispositivos con avisos por rally.
- Un móvil 2.0 no puede unirse a un código 3.0: recibe «No existe». Un móvil 3.0 con un código 2.0 recibe el aviso de abrir la versión 2.0.

Claves VAPID: `node server/gen-vapid.mjs` crea `server/.dev.vars`, que git ignora. La clave privada solo va como secreto de Cloudflare (`wrangler secret put VAPID_PRIVATE`), nunca al repositorio.

## Copia de la 2.0.0 en `v2/`
`v2/` es una copia estática del tag `v2.0.0`.
- Tiene su propio service worker (ámbito `/eventos/v2/`, caché `eventos2-v2.0.0`) y su propio nombre de app («Eventos 2»).
- El service worker de la raíz (`eventos-v3.3.2`) no intercepta nada bajo `v2/` y solo borra cachés `eventos-*`.

## Desarrollo
- Pruebas: `npm i && npx playwright install chromium webkit && npx playwright test`.
  - Proyectos: Chromium Pixel 7, WebKit iPhone 13 y WebKit escritorio.
  - Usa un servidor propio en el puerto 4317 y `wrangler dev` en el 8795.
- Las pruebas usan solo datos sintéticos (nombres inventados); en 3.4.0 se quitaron las pruebas y fixtures del Excel.
  - `tests/modelo.spec.js` hace Monte Carlo con semilla.
- Contra la web publicada: `EVENTOS_URL=https://blancolang-ai.github.io/eventos/ npx playwright test`.
- Pruebas del servidor: `cd server && npm i && npm test` (Node ≥ 22).
- Desplegar: `./deploy.sh [patch|minor|major]`.

- **3.3.1, historial**: al finalizar la etapa solo entran en el historial las nevadas que ya habían caído según el crono (antes se colaban las del plan que aún no habían ocurrido). El Worker filtra y conserva los tramos de cada nevada (compatible con clientes 3.x anteriores).
- **3.3.2, separación de 15 min**: la separación mínima entre nevadas de durante la etapa sube de ≈ 3 min (2,5 % de la duración) a 15 min fijos. El motor recibe la duración (`M.etapa(semilla, n, %, secciones, durMs)`; por defecto 2 h). Solo cambia el cliente: el Worker no se toca.
- **3.4.0, sin Excel**: crear rally = nombre + «Crear rally»; 3 etapas fijas (Viernes, Sábado, Domingo) × 2 secciones × tramos A, B, C. El modelo de nieve no cambia (mismos resultados que 3.3.2 con la misma semilla). Compatibilidad: los rallies guardados de versiones 3.0–3.3 (con su estructura del Excel) se abren igual, también los del servidor; el Worker no cambia (acepta tramos sin nombre).
- **3.4.1, pantalla del rally**: el código del rally y «Compartir rally» van en una sola línea compacta (caben en 390 px). Los avisos de pantalla bloqueada (notificaciones, «Mantener pantalla encendida», interruptor de avisos) pasan al final de la pantalla, debajo del historial y de «Nuevo rally». Solo cambia el cliente: el Worker no se toca.
- **3.4.2, sin desplegable de etapas/tramos**: se quita el bloque «Parte y tramos» con la descripción de etapas, secciones y tramos (la estructura es fija). El parte sale fuera, siempre visible y compacto: un recuadro por etapa con su % (y «en curso» / «terminada»), y debajo los botones. Solo cambia el cliente; el Worker no se toca.
- **3.4.3, aviso**: en la tarjeta grande (y en la lista de últimas nevadas) las líneas por tramo van alineadas a la izquierda, con las letras en columna y los copos detrás. En el historial cada nevada ocupa una sola línea («A ❄❄ · C ❄»), con salto natural si no cabe en pantallas estrechas. La parte azul de la izquierda no cambia. Solo cambia el cliente.
- **3.4.4, sin símbolo grande de copo**: se quita el icono grande decorativo de la tarjeta de aviso y de cada entrada del historial (los copos pequeños de intensidad junto a cada letra se mantienen, y la hora de la izquierda también). Cada aviso del historial va en **una sola línea** incluso con 3 tramos de intensidad alta (hora y tramos en la misma fila, letra algo menor y menos separación en 360/375/390 px; la elipsis solo actúa como último recurso en pantallas muy estrechas). Solo cambia el cliente.
