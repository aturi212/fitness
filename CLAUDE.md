# ONIX / fitness — notas para Claude

App de entrenamiento y nutrición. PWA de un solo fichero (`index.html`) servida
por GitHub Pages en https://aturi212.github.io/fitness/, con Supabase detrás
(proyecto `Fitness`, ref `rffzgrpoffosqfkqutqq`, región eu-central-1).

## Estructura

- `index.html` — la app entera (HTML + CSS + JS en un fichero).
- `sw.js` — service worker. **Subir `CACHE` (`onix-vNN`) en cada cambio de
  `index.html`**, o el móvil sigue sirviendo el shell viejo.
- `manifest.webmanifest`, `icon-*` — PWA.
- `data/` — catálogo de ejercicios.
- `borrar-cuenta.html` — web pública para borrar la cuenta sin la app (la piden
  las tiendas).
- `supabase/functions/` — edge functions (`chat`, `nutrition`, `delete-account`, `suscripcion`).

- `movil/` — la app de iPhone (Capacitor 8). Ver abajo.

## App de iPhone (`movil/`)

Es la misma `index.html` dentro de una app: `movil/preparar.mjs` la copia a
`www/`, mete dentro Supabase y la letra (nada de código desde internet, lo
prohíbe Apple) y quita el service worker. Si un cambio de `index.html` rompe uno
de sus reemplazos, falla a propósito.

- `movil/nativo.js`: lo que solo hay en la app (vibración: `nativoVibra(nombre)`, aviso de fin de
  descanso, compartir archivos, vídeos). `index.html` lo llama con
  `window.nativoX?.()`, que en la web no existe.
- **Entreno en la pantalla bloqueada** (iOS 17+): `movil/ios/App/Widgets/`.
  `Entreno.swift` (datos, lógica y botones; va en la app y en la extensión),
  `EntrenoVista.swift` (dibujo, tope de 160 puntos). `index.html` manda la foto
  entera en cada guardado de borrador (`fotoEntreno`) y se trae lo pulsado fuera
  (`traerEntreno`); `toques` dice quién va por delante. `clearDraft()` la quita.
  Al acabar el descanso iOS puede tardar un par de minutos en cambiar la tarjeta
  sola (no deja programarlo): por eso «Empezar serie» vale antes y después.
- **Apple Salud** (`SaludPlugin.swift`, `syncSalud()` en `index.html`): se lee al
  abrir la app y al volver a ella; guarda allí los entrenos. A la cuenta solo
  suben peso, pasos y horas de sueño (`daily_metrics`); el detalle de las noches
  y lo demás se queda en el móvil. Un peso puesto a mano manda sobre Salud. Un tipo de
  dato nuevo va en `pedir` y en `SALUD_FILAS`, y hay que volver a pedir permiso
  (`SALUD_KEY`, ahora `'2'`).
- **Correr y andar** (`salidas`/`salida` en `SaludPlugin.swift`, `traerSalidas` en `index.html`): lo que graba el reloj
  (correr y andar, calle y cinta) entra solo al abrir. Una carrera se sube como un entreno con una serie (metros,
  segundos, pulso medio) y cierra el plan si ese día tocaba; un paseo se queda en el móvil y no cuenta. El recorrido y
  el pulso se leen de Salud al abrir la salida: ni se guardan ni se suben. Diseño y reglas: proyecto, `app/correr/v2`.
- **Antes de salir** (`appAntesDeCorrer`, `pasosCarrera` en `index.html`; `RelojPlugin.swift`): un entreno solo de correr se
  abre aquí y se manda a la app Entreno del reloj (WorkoutKit, iOS 17). Los pasos salen de `sets`, `repsTarget`, `restSec`
  y `notes`. `vigilar`/`cambio` avisan si llega una salida con la app abierta.
- **Entrar con Apple o Google** (`CuentaPlugin.swift`, `pintarSocial` en `index.html`): los botones solo salen si el
  proveedor está encendido en Supabase (y, para Google, con `GOOGLE_CLIENTE` puesto). Antes de encenderlos: confirmación
  de correo activada, «manual linking» activado, y los secrets `APPLE_TEAM_ID`, `APPLE_SIGNIN_KEY_ID` y `APPLE_SIGNIN_P8`
  con `delete-account` desplegada (retira el permiso de Apple al borrar la cuenta).
- **Puntuación de sueño**: es nuestra (`puntosSueno`); Apple no deja leer la suya.
- **Tu progreso** (pestaña Entreno): plan, rutinas, calendario y las secciones de `SECCIONES`. El orden va en
  `profiles.stats_order`, con un guion delante de lo oculto (`-pasos`).
- **Hablarle al Coach** (`VozPlugin.swift`, bloque «Hablarle al Coach» de `index.html`): reconocimiento de voz del
  iPhone, en el móvil si el español está descargado y, si no, por Apple. Sin coste y sin guardar audio. En la web
  usa el del navegador. `vozSuma` junta las frases cuando iOS empieza de cero tras una pausa.
- **Widgets de inicio** (`Inicio.swift`, dibujo y datos; `ComidaWidget.swift`, los tres): comida, entreno de hoy y
  general. La hora del entreno sale de `plan.goals.horas` (se pone en Mi plan › Semana). `appFotoWidgets()` manda el día y lo que toca los siete siguientes; se guarda en el llavero que comparten
  la app y la extensión (`keychain-access-groups`), sin App Group. Los pasos los lee el widget de Salud. Abren
  `io.github.aturi212.fitness://comida` o `://hoy`, y el botón va por `EntrenarIntent`: todo acaba en `appAbrir`.
- **Fin del descanso** (`AvisoDescanso`, en `Entreno.swift`): sin texto y con un sonido mudo, para que solo vibre.
- Compila en GitHub (`.github/workflows/iphone.yml`): cada cambio se abre en un
  iPhone simulado; a TestFlight solo sube si el commit lleva `[testflight]`.
- El identificador `io.github.aturi212.fitness` no se puede cambiar ya. No lleva
  la marca a propósito. El nombre visible está en `Info.plist` y en App Store
  Connect («ONIX pruebas»).
- Un cambio en la web no llega a la app de iPhone hasta subir otra compilación.
- `movil/www/` y `node_modules/` no se guardan en el repo.

## Edge functions: la regla

**Las edge functions se despliegan SIEMPRE desde el repo, nunca a mano.**

El código vivo de `chat` y `nutrition` está en `supabase/functions/<nombre>/index.ts`
(`chat` además importa `chat/coach.ts`: herramientas, prompt fijo y lectura del
stream; y las dos, `_shared/ai_usage.ts` y `_shared/permiso_ia.ts`).
Nada de editar la función en el panel de Supabase ni de desplegar un fichero
suelto: se cambia aquí, se commitea, y se despliega desde esta copia. Si alguien
toca la función por el panel, el repo deja de ser la verdad y el siguiente
despliegue desde el repo se lleva ese cambio por delante.

Antes de tocar una función, comprobar que la versión desplegada coincide con lo
que hay en el repo; si no coincide, bajar primero lo desplegado y commitearlo.

Desplegar:

```
supabase functions deploy chat --project-ref rffzgrpoffosqfkqutqq
supabase functions deploy nutrition --project-ref rffzgrpoffosqfkqutqq
supabase functions deploy delete-account --no-verify-jwt --project-ref rffzgrpoffosqfkqutqq
```

Sin la CLI (desde el conector de Supabase), se despliega un `index.ts` de una línea que importa la función desde GitHub
con el commit fijado, y así es exactamente lo del repo: `import 'https://raw.githubusercontent.com/aturi212/fitness/<sha
completo>/supabase/functions/<nombre>/index.ts';`. Lo desplegado dice entonces de qué commit sale. `chat` y `nutrition` están así desde
el 2-ene-2027 (commit 7f91c00). Para volver atrás, el mismo import con el commit anterior.

Las tres van con `verify_jwt = false`: validan el JWT del usuario ellas mismas
con `getUser()` y devuelven 401 si no hay sesión.

## Secretos

Nada de claves en el código: todo entra por `Deno.env.get(...)`. El repo es
público, así que esto no es una preferencia de estilo.

| Secret | Para qué | Valor esperado |
|---|---|---|
| `ANTHROPIC_API_KEY` | las dos funciones | la clave de la cuenta |
| `CHAT_MODEL` | modelo del Coach (`chat`) | `claude-sonnet-4-6` (ver abajo) |
| `CHAT_EFFORT` | esfuerzo del Coach (opcional) | sin poner: `medium` en Sonnet 5.x |
| `NUTRITION_MODEL` | modelo de análisis de comida (`nutrition`) | `claude-sonnet-5-5` (desde el 14-nov-2026, tras el A/B del registro v3) |
| `AI_EXEMPT_USERS` | usuarios sin topes de IA (las dos funciones) | ids separados por comas; ponerlo **antes** de desplegar |
| `AI_LIMITS` | topes de IA sin desplegar (las dos funciones) | sin poner: valen los de `_shared/planes.ts` (lo de cada plan) y `_shared/ai_usage.ts` (contra abuso). JSON con solo lo que cambie: `{"globalPerDay":5000,"planes":{"free":{"coach":8}}}` |
| `AI_CONSENT_REQUIRED` | exigir el permiso de IA del usuario (las dos funciones) | sin poner; `1` solo cuando `LEGAL` esté relleno y publicado |

El repo es público: ni nombres ni identificadores de usuarios en código,
comentarios o commits.

Ojo con los *defaults* del código: si `CHAT_MODEL` no existe, `chat` cae en
`claude-sonnet-5-5`. El secret tiene que estar puesto de verdad, no darse por
hecho: `ai_usage.model` dice con qué modelo se ha hecho cada llamada.

**Por qué sigue en 4.6 (31-oct-2026).** A/B con el código de `chat` tal cual
(3 conversaciones, 5 mensajes, todas con herramientas, caché caliente):
4.6 = 0,0137 $/mensaje; 5.5 `medium` = 0,0171 $ (+24 %); 5.5 `low` = 0,0154 $.
El ahorro venía de la caché de la conversación, que ya está activa en 4.6
(octubre real: 0,0287 $/mensaje con un 81 % de entrada desde caché). 5.5 cobra
menos por token, pero su tokenizador cuenta ~30 % más y escribe más largo, así
que no abarata. Es más rápido (~40 %) y más minucioso con los datos. Volver a
probar si cambian los precios o si hace falta su calidad.

Sonnet 5.5 piensa siempre (no se puede apagar con `disabled`) y devuelve los
bloques de razonamiento vacíos pero firmados: se reenvían tal cual dentro del
bucle de herramientas. No editar mensajes ya enviados en ese bucle (invalida
caché y razonamiento): el punto de caché de la conversación es el automático
(`cache_control` en la raíz de la petición, ver `coach.ts`).

```
supabase secrets set CHAT_MODEL=claude-sonnet-5-5 --project-ref rffzgrpoffosqfkqutqq
supabase secrets list --project-ref rffzgrpoffosqfkqutqq
```

## Cosas que ya mordieron

- **Guardado de entrenos**: va por un *outbox* en `localStorage` con reintentos.
  Mientras quede algo sin subir se ve la barra de «sin sincronizar». No
  sustituirlo por un insert directo: se perdían entrenos sin red.
- **Macros dobles**: `goals.nutrition` puede venir como `{ training, rest }` o
  plano (formato antiguo). El formato plano tiene que seguir funcionando.
- **«Cómo se hace»**: el botón de un ejercicio abre el chat del Coach con vídeo y explicación (`comoSeHace` en
  `index.html`, `chat/ejercicio.ts` en la función). Se busca una vez y se recuerda en `exercise_answers` (solo la
  toca la función) y en el móvil (`fitness_como_v1`). Modelo: `EXERCISE_MODEL` (sin poner: `claude-sonnet-5-5`).
- **Fichas técnicas**: tabla `exercise_guides` (una por ejercicio, `guide` jsonb). La app ya no las enseña: las leen
  el Coach (`get_exercise_guide`) y «Cómo se hace».
- **Tablas nuevas con datos de usuario**: `user_id` con `on delete cascade` a
  `auth.users` (si no, el borrado de cuenta falla o deja restos) y una línea en
  `EXP_TABLAS` de `index.html` (si no, no salen en «Descargar mis datos»).
- **Planes** (`_shared/planes.ts`, migración `20270102_planes_de_pago`): Gratis es una muestra única (10 comidas y 5 mensajes con IA); los de pago, al mes, de renovación a renovación (`plan_desde`, `plan_hasta`). Solo el servidor cambia el plan: `suscripcion`, con un recibo firmado por Apple (de la app o del aviso de Apple). Productos: `io.github.aturi212.fitness.light`, `.normal`, `.unlimited`. Sin desplegar; la compra en la app (StoreKit) y su pantalla se hacen después de enviar la v1, para no mandarle a Apple funciones escondidas. Firmas en `tests/suscripcion.test.mjs` (necesita `X509=`).
- **Sin IA se puede todo lo básico**: rutinas (`editarRutina`), comida (`comidaAMano`) e ingredientes de una receta. Es la parte gratis: no meter IA por medio.
- **Abrir el registro**: lo decide `registro_abierto()` en la base de datos (migración `20270102`); la app pregunta y esconde el código.
- **Textos legales y ayuda**: se escriben en `legal/*.txt`; `node legal/generar.mjs` saca las páginas con los datos de `legal/datos.json` (no existe aún: son los del titular y salen publicados).
- **Texto en `innerHTML`**: todo lo que venga de la base de datos pasa por `escG` (script principal) o `escHtml` (módulo).
  La `Content-Security-Policy` de la cabecera lista con quién habla la app: un servicio nuevo se añade ahí.
- **El primer pintado corre antes que el resto del script**: lo que use tiene que ser `function`, no `const` (con `escG` se paró la app entera en las versiones 30 a 32).
- **Invitaciones**: el código se consume al **confirmar el correo**, no al
  crear la cuenta. Un alta que no llega a confirmarse no gasta el código.
- **Permisos** (tabla `consents`, un registro: manda la última fila de cada
  tipo). La pantalla está apagada mientras `LEGAL`, en `index.html`, no tenga
  responsable, política y términos. Al rellenarlo: publicar, y después poner
  `AI_CONSENT_REQUIRED=1`. Toda llamada nueva a la IA pasa por `permisoIA()` en
  la app y por `faltaPermisoIA()` en la función. Si cambia una finalidad o un
  proveedor, subir `PERMISOS_V`.
- **Foto de perfil**: bucket privado; `avatar_url` guarda la ruta, no una
  dirección. Se pinta con `cloudAvatar()`.
