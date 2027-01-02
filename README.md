# Inventario Bar

Gestión de inventario para servicio de bar en eventos.
Frontend estático (Render Static Site, PWA) + backend en Google Apps Script + Google Sheets como base de datos.

```
docs/          sitio estático (Render publica esta carpeta)
render.yaml    configuración del Static Site en Render
  config.js    ← ÚNICO archivo de configuración del frontend
apps-script/   código del backend (se copia al editor de Apps Script)
  Config.gs    ← configuración del backend (mismo CLIENT_ID)
```

## Estado

| Etapa | Contenido | Estado |
|---|---|---|
| 1 | Hojas, Apps Script, login con Google y roles | ✅ |
| 2 | Productos y depósito | ✅ |
| 3 | Eventos, bares, personal, asignación inicial | ✅ |
| 4 | Solicitudes de reposición | ✅ |
| 5 | Cierre de bar, cálculos y consultas | ✅ |
| 6 | Catálogo y precios: cajas, costos, paquetes, sin inventario, precios por evento/bar, zonas | ✅ |
| 7 | Cierre ampliado: merma, cortesías y cuentas, botella/trago, cierre de caja completo | ✅ |
| 8 | Jornadas (día/noche) dentro del evento | ✅ |
| 9 | Generador de informes (Google Sheets / Excel) | ✅ |
| 10 | Entrar con código de bar, transferencias entre bares, regalías con motivo obligatorio | ✅ |

Decisiones: el admin general (dueño) gestiona el personal; el admin de evento asigna el inventario a sus bares, aprueba solicitudes y hace cierres; las botellas abiertas del depósito se pueden reasignar; no hay turnos; los tragos vendidos se redondean hacia abajo.


## ✅ Puesta en marcha rápida (con modo demo)

1. **Hoja + Apps Script**
   - En la hoja *Inventario Bar – Datos*: **Extensiones → Apps Script**.
   - Ejecute `python generar-codigo-gs.py` y pegue `para-pegar/Codigo.gs` **completo** en `Código.gs`, reemplazando todo. Guarde.
   - En **⚙ Configuración del proyecto**, active *Mostrar "appsscript.json"* y reemplace su contenido por el de `apps-script/appsscript.json` (zona horaria `America/Panama`).
2. **Ejecutar, en este orden** (en el editor: elegir la función → ▶ Ejecutar → aceptar permisos):
   - `setup`: crea o actualiza las hojas y lo deja a usted como administrador general.
   - `prepararDemo`: carga productos, depósito y "Evento de Prueba" con Bar 1, Bar 2 y Bar 3 (cada uno con su código), crea los usuarios demo y activa el modo demo.
   - `autorizarInformes`: da permiso de Google Drive para los informes.
3. **Publicar**: *Implementar → Administrar implementaciones → ✏️ → Versión: Nueva versión → Implementar*. La URL `/exec` no cambia.
4. **Render + Google**: la URL del sitio en Render (por ejemplo `https://inventario-bar.onrender.com`) debe estar en *Google Auth Platform → Clientes → Orígenes autorizados*, y la app **publicada** en *Público*.
5. **Entrar** al sitio con su cuenta de Google. Arriba aparece la barra amarilla **MODO DEMO · Ver como**.

## 🔑 Entrar con el código del bar

No hace falta un correo por bar. En *Eventos → (evento)*, cada bar muestra su **código**. De entrada es el nombre del bar: `BAR 1`, `BAR 2`, `BAR 3` (da igual escribir `bar1` o `Bar 1`). Quien atiende abre el sitio, escribe **su nombre** y el código, y entra solo a ese bar.

- ⚠️ `BAR 1` es fácil de adivinar: cualquiera con el enlace podría entrar a ese bar. Está bien para probar; antes de un evento real use *Cambiar* y deje el campo vacío para generar uno al azar.
- Dos eventos en curso no pueden tener el mismo código: si ya hay un `BAR 1`, el bar del segundo evento recibe uno al azar. Al finalizar el primero, el código queda libre.
- El código lo ven el administrador general y los administradores de ese evento; cambiarlo o quitarlo es solo del general. Al cambiarlo, quien había entrado con el anterior sale de inmediato.
- Todo queda registrado con el nombre escrito y el bar: `María (Bar 1)`. Ese nombre no está verificado como el de una cuenta de Google.
- La sesión dura 16 horas y deja de servir cuando el evento se finaliza.
- Los correos por bar siguen funcionando igual, para cuando los quiera usar.

## 📋 Inventario inicial de cada jornada

En la tarjeta *Jornada actual* del evento, botón *Poner inventario inicial* (al abrir una jornada nueva se llega directo). Antes de entregar producto a los bares: la pantalla muestra lo que la app dice que hay, usted escribe lo que **realmente hay** y toca *Arrancar con este inventario*. La diferencia se registra sola como ajuste con motivo.

- Lo ponen el administrador general y el administrador del evento (solo en sus eventos). Se puede corregir mientras no se haya entregado nada a los bares en esa jornada; después se usa *Depósito → Ajustar*.
- La misma pantalla muestra luego con cuánto arrancó, cuánto entró, cuánto se consumió y cuánto queda. El informe *Inventario general del depósito* usa el mismo punto de partida.
- Es opcional: sin conteo, se toma lo que había en el depósito al abrir la jornada.
- En *Ver todas las jornadas*, el enlace *Inventario* muestra el de cada jornada anterior.

- **+ Agregar producto** (admin general, o el del evento sin costos): crea productos nuevos desde el mismo conteo, uno tras otro, con la cantidad que hay.
- **Empezar en 0:** pone en 0 las casillas del conteo; nada cambia hasta tocar *Arrancar*.
- **Poner todo en 0** (admin general, en Depósito o en esta pantalla): vacía el depósito y, si se marca, también los bares abiertos. No borra productos ni historial, y las jornadas en curso vuelven a pedir su inventario inicial (salvo las que ya tienen un bar cerrado o producto en los bares).

## 🔔 Notificaciones en el teléfono

Saltan aunque la app esté cerrada: al administrador del evento cuando un bar pide o confirma que recibió, y al bar cuando su pedido va en camino o se rechaza.

- **Activar:** cada persona, en cada equipo, toca *Activar notificaciones* y acepta el permiso. *Probar* manda una de prueba.
- **iPhone (iOS 16.4 o más):** primero *Compartir → Agregar a inicio* y abrir la app desde ese ícono.
- No hay nada que configurar: el servidor crea su clave solo y la guarda en las propiedades del script. El servicio de notificaciones del navegador (Google, Apple, Mozilla o Microsoft) solo recibe un toque vacío; el texto lo pide el teléfono directamente al Web App.
- Al salir de la app, ese equipo deja de recibir. Los que entraron con código dejan de recibir a las 16 horas o si el código cambia.

## 🔁 Transferencias entre bares

En la pantalla del bar, *Transferir entre bares*: **Pedir** (al bar se le acabó algo) o **Enviar**. El otro bar confirma y en ese momento el producto pasa de uno a otro; el depósito no cambia. También puede confirmar el admin del evento desde su panel. Si usted mismo lleva el producto, en su panel toque **Enviar a otro bar** en la tarjeta del bar que lo entrega: al bar de destino le aparece en su inicio y solo toca *Ya lo recibí*.

- Solo unidades y botellas cerradas, y nunca más de lo que el bar recibió menos sus regalías. La app no sabe lo vendido hasta el cierre.
- Con una transferencia sin confirmar no se puede cerrar ninguno de los dos bares, cambiar de jornada ni finalizar el evento.

## 🎁 Regalías

En la pantalla del bar, *Dar regalía*: producto, cantidad y **motivo obligatorio**. El admin del evento las ve en vivo y entran solas al cierre como cortesía. Si hubo un error se anulan (también con motivo) y quedan en el historial. Las cortesías que agrega el admin en el cierre también exigen motivo.

## 💥 Mermas

En la pantalla del bar, *Reportar merma*: producto, cantidad y **qué pasó** (obligatorio). El admin del evento las ve en vivo. En el cierre se suman solas como merma; el campo *Otra merma* es solo para lo que el bar no reportó. Se corrigen anulándolas, con motivo, mientras el bar esté abierto. Se guardan en la hoja `Regalias` con `tipo = MERMA`; la columna se crea sola, no hace falta correr `setup`.

## 🎭 Modo demo ("Ver como")

Sirve para probar y mostrar todo el flujo **sin tener todavía los correos del personal**. Con su propia cuenta (administrador general) elige en la barra amarilla:

| Ver como | Qué ve |
|---|---|
| Su cuenta (administrador general) | Todo: productos, depósito, eventos, precios, informes |
| **Admin de evento (demo)** | Panel del evento, solo consulta: solicitudes, bares, mermas, regalías, cierres y ventas en vivo |
| **Cajera 1 / 2 / 3 (demo)** | Pantalla de celular del Bar 1 / 2 / 3: pedir, transferir, regalías, mis solicitudes, lo entregado |

Ejemplo de prueba completa:
1. Como *Cajera 1* → *Pedir suministros*.
2. Como administrador general, en el panel del evento → ajuste la cantidad si no tiene todo → *Aprobar y enviar*.
3. De nuevo como *Cajera 1* → la ve *En camino* → *Ya lo recibí*.
4. Como la cajera → *Cerrar mi bar*, o como administrador general → *Cerrar bar* (conteo, cortesías y caja).
5. Con su cuenta → *Informes*.

Seguridad:
- Solo el administrador general puede usarlo, y solo con usuarios ficticios **@demo.local**: Google nunca deja entrar con esos correos de verdad.
- Lo que se hace queda registrado a nombre del usuario demo, y la *Bitácora* anota quién lo operó.

**Para empezar a operar de verdad:**
1. *Administración → Modo demo → Desactivar*, o el menú *Inventario → Desactivar modo demo*.
2. En cada evento, asigne los correos reales (Gmail o correo de empresa con Google) como admin de evento o cajera.
3. Puede borrar o finalizar el "Evento de Prueba".

---

## Instalación (una sola vez)

### 1. Hoja de cálculo y backend

1. Cree una hoja nueva en Google Sheets, por ejemplo **"Inventario Bar"**.
2. Abra **Extensiones → Apps Script**.
3. Pegue el backend en `Código.gs`. La forma más simple es un solo archivo:
   - Ejecute `python generar-codigo-gs.py` en la carpeta del proyecto. Genera `para-pegar/Codigo.gs` con todo `apps-script/*.gs` junto.
   - Copie ese archivo completo en `Código.gs`, reemplazando lo que tenga.
   - Alternativa: crear en el editor un archivo por cada `.gs` de `apps-script/`, con el mismo nombre. El orden no importa.
4. **Configuración del proyecto** (engranaje) → active *Mostrar el archivo de manifiesto "appsscript.json"* y reemplace su contenido por el de `apps-script/appsscript.json`.

### 2. ID de cliente de Google (login)

1. Abra <https://console.cloud.google.com/> y cree un proyecto (por ejemplo, "Inventario Bar").
2. **APIs y servicios → Pantalla de consentimiento de OAuth**: tipo *Externo*, nombre de la app y su correo. No hace falta agregar permisos (solo se usa `email` y `profile`). Al terminar, **publique la app** (*Publicar aplicación*). Si la deja en *Prueba*, solo podrán entrar los correos que agregue como usuarios de prueba.
3. **Credenciales → Crear credenciales → ID de cliente de OAuth**:
   - Tipo: **Aplicación web**.
   - **Orígenes de JavaScript autorizados**:
     - la URL del sitio en Render, por ejemplo `https://inventario-bar.onrender.com` (sin barra final ni ruta)
     - `http://localhost` y `http://localhost:8080` (para probar en su computadora)
   - No hace falta "URI de redireccionamiento".
4. Copie el **ID de cliente** (termina en `.apps.googleusercontent.com`) y péguelo en:
   - `apps-script/Config.gs` → `CLIENT_ID` (en el editor de Apps Script)
   - `docs/config.js` → `CLIENT_ID`

### 3. Crear las hojas y los datos de prueba

1. En el editor de Apps Script, seleccione la función **`setup`** y pulse **Ejecutar**. Acepte los permisos que pide Google: es su propio script.
   Se crean todas las hojas y usted queda como **administrador general** en la hoja `Admins`.
2. Ejecute **`prepararDemo`** (carga los datos de prueba y activa el modo demo, ver arriba). Si prefiere probar con cuentas Google reales, cambie antes `SEED_CAJERA_1` y `SEED_CAJERA_2` en `Setup.gs` y ejecute **`seedDatosPrueba`**.
3. Los datos de prueba son: 6 productos con cajas y costos y un cóctel sin inventario, el stock inicial, una botella de ron abierta a la mitad, y "Evento de Prueba" con Bar 1 y Bar 2. También incluyen las cajeras demo, usted como admin del evento y una asignación inicial a cada bar.

Al recargar la hoja aparece el menú **Inventario**, con las mismas funciones y con *Recalcular depósito (auditoría)*.

### 4. Publicar el Web App

1. **Implementar → Nueva implementación → Tipo: Aplicación web**.
   - Ejecutar como: **Yo**
   - Quién tiene acceso: **Cualquier usuario**. Hace falta para que el sitio pueda llamarlo; la seguridad la da la validación del token de Google en cada petición.
2. Copie la **URL de la aplicación web** (termina en `/exec`) y péguela en `docs/config.js` → `WEBAPP_URL`.
3. Para comprobarlo, abra esa URL en el navegador. Debe responder `{"ok":true,"servicio":"Inventario Bar API"}`.

> **Al cambiar el código del backend:** *Implementar → Administrar implementaciones → ✏️ → Versión: Nueva versión → Implementar*. Así se mantiene la misma URL. Si crea una implementación nueva, la URL cambia.

### 5. Publicar el sitio en Render (Static Site)

El sitio se publica en **Render** como *Static Site*, tomando la carpeta `docs/` del repositorio de GitHub. No necesita compilación.

1. En <https://dashboard.render.com> entre a **New → Blueprint** y elija el repositorio `inventario-bar`. Render lee `render.yaml` y crea el Static Site solo.
   - O a mano: **New → Static Site** → repositorio `inventario-bar` → *Branch* `main` → *Build Command* vacío → *Publish Directory* `docs`.
2. Render le da una URL del tipo `https://inventario-bar.onrender.com`. Puede ser otra si ese nombre ya está tomado; también admite dominio propio.
3. Agregue **esa URL exacta** (sin barra final) en los *Orígenes de JavaScript autorizados* del ID de cliente (paso 2).
4. Cada `push` a `main` vuelve a publicar el sitio automáticamente.

> GitHub Pages está desactivado a propósito, para que exista una sola dirección. Si algún día se quiere usar, se activa en *Settings → Pages → `main` / `/docs`*.

### Probar en su computadora

```powershell
python -m http.server 8080 -d docs
```

Abra <http://localhost:8080>. El origen `http://localhost:8080` debe estar autorizado en el ID de cliente (paso 2).

---

## Cómo probar la Etapa 1

| Entrar con… | Debe ver |
|---|---|
| Su cuenta (dueño) | Selector con *Administración general* y *Evento de Prueba (admin de evento)* |
| Cajera 1 | Directo a **Bar 1 – Evento de Prueba** |
| Cajera 2 | Directo a **Bar 2 – Evento de Prueba** |
| Cualquier otra cuenta | Pantalla **Sin acceso** |

Otras pruebas:
- **Quitar acceso en vivo:** en la hoja `Asignaciones`, ponga `activo = FALSE` para la cajera 1 y use el menú **Inventario → Aplicar cambios hechos a mano…**. En menos de 15 s la cajera pasa a "Sin acceso". Desde la etapa 3 esto se hará desde la app y avisará solo.
- El punto verde **En vivo** en la barra superior indica que el polling funciona. Se pone rojo si se corta la conexión.
- Instale la app en el celular: Chrome → menú → *Instalar app* / Safari → Compartir → *Agregar a inicio*.

---

## Hojas (base de datos)

| Hoja | Para qué |
|---|---|
| Config | Parámetros (nombre de la empresa, zona horaria, moneda) |
| Admins | Correos de los administradores generales |
| Usuarios | Nombre de cada persona que inició sesión (para "quién hizo qué") |
| Productos | Catálogo; tipo `UNIDAD` o `BOTELLA` |
| Deposito | Saldo actual por producto. **Derivado**: solo lo escribe el sistema |
| BotellasAbiertas | Cada botella abierta con su fracción y ubicación |
| Eventos / Bares | Eventos y sus bares |
| Asignaciones | Quién es admin de evento o cajera de qué bar |
| Movimientos | Libro de todo movimiento de inventario (con usuario y fecha) |
| Solicitudes / SolicitudDetalle | Pedidos de reposición de las cajeras |
| Cierres / CierreDetalle | Cierre de cada bar, con foto de los precios usados |
| Bitacora | Acciones que no mueven stock (cambios de personal, reaperturas…) |

**Movimientos:** `cantidad`, `cerradas` y `fraccion` indican el efecto sobre el **depósito** (+ entra, − sale). Para las botellas, `cantidad` está en botellas equivalentes (por ejemplo, 1.5).
Las hojas de inventario están protegidas para que nadie las edite a mano. `Recalcular depósito` reconstruye los saldos desde `Movimientos` para auditar.

## API

`POST WEBAPP_URL` con `Content-Type: text/plain` y cuerpo:

```json
{ "action": "auth.me", "token": "<ID token de Google>", "data": {} }
```

Respuesta: `{ "ok": true, "data": … }` o `{ "ok": false, "error": "mensaje", "code": "AUTH|NO_ACCESS|FORBIDDEN|BUSY|STOCK|VALIDATION|…" }`.

| Acción | Etapa | Descripción |
|---|---|---|
| `auth.me` | 1 | Perfil, roles y eventos/bares visibles |
| `poll` | 1 | Versiones para el "tiempo real" |
| `productos.list` | 2 | Catálogo. `{incluirInactivos}` solo para el admin general |
| `productos.save` | 2 | Crear o editar (`id` para editar). Si `tragos_por_botella` viene vacío, se calcula hacia abajo |
| `productos.toggle` | 2 | `{id, activo}` |
| `deposito.stock` | 2 | Stock por producto: cerradas/unidades, botellas abiertas con su fracción, total. Admin general y admins de evento |
| `deposito.entrada` | 2 | `{tipo: 'ENTRADA'\|'INICIAL', nota, items:[{producto_id, cantidad}]}`. Todo o nada |
| `deposito.reiniciar` | 11 | Admin general. `{previo: true}` dice qué se afecta; `{vaciar_bares, motivo?}` deja todo el depósito en 0 con ajustes registrados |
| `deposito.ajuste` | 2 | `modo`: `cantidad` (entero ±), `abierta_nueva`, `abierta_editar`, `abierta_baja`. Motivo obligatorio |
| `movimientos.list` | 2 | Historial (más reciente primero), con filtros `producto_id`, `tipo`, `evento_id`, `bar_id`, `desde`, `hasta`, `limite` |
| `eventos.list` | 3 | Eventos con conteo de bares, admins y cajeras. `{incluirFinalizados}` |
| `eventos.get` | 3 | Evento + bares con sus cajeras + admins del evento. Admin general o admin de ese evento (solo lectura) |
| `eventos.save` | 3 | Crear (`n_bares` crea "Bar 1…N") o editar `{id, nombre, tipo_actividad, fecha, lugar}` |
| `eventos.estado` | 3 | `PLANIFICADO`/`ACTIVO`/`FINALIZADO`. No finaliza si hay bares abiertos con inventario |
| `bares.cantidad` | 12 | Admin general o del evento: `{evento_id, total}` crea las cajas que falten (Bar N) con su código. No quita |
| `bares.save` / `bares.delete` | 3 | Agregar o renombrar (admin general); eliminar solo si nunca se usó (admin general o del evento) |
| `asignaciones.add` / `asignaciones.remove` | 3 | Personal del evento: `rol` `ADMIN_EVENTO` o `CAJERA` (con `bar_id`). El acceso cambia en el siguiente ciclo de polling |
| `admins.list` / `admins.add` / `admins.remove` | 3 | Administradores generales (no puede quitarse a sí mismo) |
| `inventario.asignar` | 3 | `{bar_id, modo: 'asignar'\|'retirar', items:[{producto_id, cantidad}], abiertas:[botella_id], nota}`. Admin general o del evento. Todo o nada |
| `inventario.bar` | 3 | Lo entregado al bar por producto (inicial, reposición, retiro, total, abiertas) + historial de entregas |
| `solicitudes.crear` | 4 | Cajera del bar: `{bar_id, items:[{producto_id, cantidad}], nota}` |
| `solicitudes.listar` | 4 | `{bar_id}` (cajera o admin) o `{evento_id}` (admin del evento). Pendientes (todas, más antiguas primero) + atendidas recientes. Los admins reciben además el stock del depósito |
| `solicitudes.resumen` | 4 | Pendientes por evento (para los avisos del inicio) |
| `solicitudes.despachar` | 4 | Admin del evento: `{id, items:[{producto_id, cantidad}], abiertas:[botella_id], nota}`. Puede despachar distinto de lo pedido; se registra como `REPOSICION` |
| `solicitudes.recibir` | 10 | Cajera del bar (o admin del evento): `{id, nota?}`. EN_CAMINO → RECIBIDA; no mueve inventario |
| `solicitudes.rechazar` | 4 | `{id, motivo}` |
| `solicitudes.cancelar` | 4 | La cajera anula su propia solicitud mientras está pendiente |
| `cierres.preview` | 5–7 | Admin del evento: `{bar_id, conteo:{producto_id:{cerradas, fracciones, merma, botellas_completas, vendidos}}, consumos:[{tipo, persona, producto_id, cantidad, medida}], caja:{fondo, efectivo \| efectivo_desglose, tarjeta, yappy, movil_pago, gastos:[{concepto, monto}]}}`. Calcula sin guardar |
| `cierres.confirmar` | 5 | Igual + `observaciones`. Guarda el cierre, devuelve al depósito y bloquea el bar. No se permite con solicitudes pendientes |
| `cierres.reabrir` | 5 | Solo admin general: `{bar_id, motivo}`. Anula el cierre y revierte lo devuelto (si todavía está en el depósito) |
| `cierres.get` | 5 | Cierre vigente con detalle + versiones anteriores anuladas |
| `reportes.ventas` | 5 | `{evento_id?, desde?, hasta?}` → totales, `porEvento`, `porBar`, `porProducto` (solo cierres vigentes) |
| `precios.get` | 6 | Solo admin general: `{evento_id, bar_id?}` → por producto, el precio heredado y el propio de ese nivel |
| `precios.corregir` | 6 | Solo admin general: recalcula el dinero de los cierres vigentes del evento con los precios actuales. Sin `aplicar` muestra qué cambiaría; para guardar `{evento_id, aplicar:true, producto_ids, motivo}`. No toca cantidades ni depósito; queda en Bitacora. Pantalla: evento → *Precios* → *Corregir cierres ya hechos* |
| `precios.save` | 6 | `{evento_id, bar_id?, items:[{producto_id, precio_unidad, unidades_por_venta, precio_trago, precio_botella}]}`. Vacío = hereda |
| `jornadas.list` | 8 | Admin del evento: `{evento_id}` → jornadas (la actual marcada) |
| `jornadas.save` | 8 | Admin general: renombrar o cambiar fecha/turno `{id, nombre, fecha, turno}` |
| `jornadas.avanzar` | 8 | Admin del evento: cierra la jornada actual y abre la siguiente `{evento_id, fecha, turno, nombre?}`. Exige bares cerrados y sin solicitudes pendientes |
| `informes.generar` | 9 | Solo admin general: `{evento_id, jornada_id?, incluir:['RESUMEN','BARES','CONSOLIDADO','DEPOSITO','CUENTAS','CAJAS','RENTABILIDAD','DINERO']}` → crea un Google Sheets en Drive y devuelve `url` y enlace `xlsx` |
| `informes.list` | 9 | Informes generados (por evento) |
| `codigo.entrar` | 10 | **Sin sesión**: `{codigo, nombre}` → `{token}` de cajera de ese bar |
| `bares.codigo` | 10 | Solo admin general: `{bar_id, quitar?}` genera, cambia o quita el código |
| `transferencias.crear` | 10 | `{bar_id, otro_bar_id, modo: ENVIAR\|PEDIR, items:[{producto_id, cantidad}], nota}` |
| `transferencias.listar` | 10 | `{bar_id}` o `{evento_id}` (jornada actual) |
| `transferencias.confirmar` / `.rechazar` / `.cancelar` | 10 | `{id, motivo?}`. Confirma o rechaza el otro bar (o el admin); cancela quien la inició |
| `regalias.crear` | 10 | `{bar_id, producto_id, cantidad, medida, motivo, persona?}` |
| `mermas.crear` | 13 | `{bar_id, producto_id, cantidad, medida, motivo}`. Se listan y anulan con `regalias.listar` / `regalias.anular` |
| `regalias.listar` / `regalias.anular` | 10 | `{bar_id}` o `{evento_id}` · `{id, motivo}` |
| `inicial.get` | 10 | Admin general o del evento: `{evento_id, jornada_id?}` → productos para contar y balance de la jornada (la actual si no se indica) |
| `inicial.confirmar` | 10 | Admin general o del evento: `{evento_id, jornada_id?, nota?, items:[{producto_id, sistema, cantidad}]}` |
| `avisos.clave` / `avisos.activar` / `avisos.probar` | 10 | Cualquier sesión: clave pública, registrar este equipo `{endpoint}` y mandarle una prueba |
| `avisos.leer` / `avisos.quitar` | 10 | Sin sesión, con el `{endpoint}` secreto del navegador: recoger el texto de sus avisos o darlo de baja |
| `demo.info` / `demo.activar` | demo | Solo admin general (con su cuenta): estado del modo demo y usuarios demo · activar o desactivar |

## Cómo probar la Etapa 2

- **Productos:** cree uno por botella (por ejemplo, 750 ml, 25.4 oz, 1.5 oz por trago). Debe calcular **16 tragos**; si lo cambia a 17 a mano, muestra la diferencia y permite volver al cálculo.
- **Depósito → Registrar entrada:** varias líneas. Si una está mal, no se guarda ninguna.
- **Ajustar:** sume o reste cerradas (no permite quedar en negativo). En productos por botella, use *Agregar botella abierta* con ¼ ½ ¾ o un decimal.
- **Tocar una botella abierta** (el círculo con ½) permite corregir lo que le queda o darla de baja.
- **Historial:** todo movimiento muestra quién lo hizo y el motivo.
- **Auditoría:** si alguien edita a mano la hoja `Deposito`, el menú *Inventario → Recalcular depósito* lo detecta y lo corrige desde `Movimientos`.
- Un admin de evento (que no sea admin general) ve el depósito **solo en consulta**, desde el panel de su evento.
## Cómo probar la Etapa 3

Todo esto lo hace el **admin general** desde *Administración → Eventos y bares*.

- **Crear un evento** con N bares. Se crean como "Bar 1…N" y luego se pueden renombrar, agregar o eliminar (eliminar solo si no recibieron inventario).
- **Personal:** en cada evento, agregue admins del evento y cajeras por bar escribiendo el correo. La misma persona puede ser cajera de un bar en un evento y de otro bar en otro evento. Al quitarla, deja de ver ese bar en menos de 15 s.
- **Asignar inventario** (botón en cada bar):
  - Escriba cantidades. Si supera lo disponible, el campo se marca en rojo y no deja enviar; el servidor vuelve a validarlo.
  - Para productos por botella, toque las **botellas abiertas** del depósito (½, ¼…) para incluirlas.
  - Al confirmar sale del depósito y queda como entregado al bar.
- **Retirar (corrección):** devuelve al depósito lo asignado por error, antes del cierre. Pide motivo y no deja retirar más de lo entregado.
- **Lo entregado:** la cajera lo ve desde su celular; el admin de evento lo ve por bar desde su panel.
- **Estado del evento:** *Finalizado* oculta el evento a su personal. No se permite si quedan bares abiertos con inventario (los cierres llegan en la Etapa 5).
- **Administradores:** *Administración → Administradores* para dar o quitar acceso total.

## Cómo probar la Etapa 4

> **Actualización:** después de pegar `Solicitudes.gs` y el `Db.gs` nuevo, ejecute otra vez **`setup()`** (o el menú *Inventario → Configurar hojas*). Agrega la columna `nota_despacho` a `Solicitudes` sin borrar datos.

- **Cajera (celular):** *Pedir suministros* → botones − / + por producto (o escribir la cantidad) → *Enviar solicitud* → confirmar, con nota opcional.
  - El pedido a medio armar se guarda en el teléfono por si se cierra la app.
  - En *Mis solicitudes* ve el estado. Cuando la despachan o rechazan recibe un aviso (con sonido y vibración si lo activó), sin recargar.
  - Puede cancelar una solicitud mientras siga pendiente.
  - Lo aprobado le aparece *En camino*, con la cantidad que le mandan si es menos de lo pedido. Al llegar toca *Ya lo recibí* (con nota si algo no llegó bien) y el administrador recibe el aviso.
  - El inventario sale del depósito al aprobar. Un bar no se puede cerrar con envíos sin confirmar.
- **Admin de evento:** en su panel, *Solicitudes pendientes* se actualiza sola cada 10–15 s.
  - Cuando llega una nueva: aviso, tarjeta resaltada, contador en la pestaña del navegador `(2) Inventario Bar` y sonido si activó 🔔.
  - Cada línea muestra lo pedido y el stock del depósito; la cantidad a despachar se puede cambiar (en rojo si supera el stock).
  - En productos por botella puede incluir botellas abiertas del depósito.
  - *Despachar* descuenta del depósito y suma a "Lo entregado" del bar. *Rechazar* pide un motivo que ve la cajera.
- **Dos admins a la vez:** si ambos despachan la misma solicitud, el segundo recibe "ya fue despachada por …" y no se descuenta dos veces.
- **Admin general:** en el inicio, cada evento tiene el botón *Solicitudes* con el número de pendientes.

## Cómo probar la Etapa 5

> **Actualización:** después de pegar `Cierres.gs` y los `Db.gs`, `Eventos.gs` y `Main.gs` nuevos, ejecute otra vez **`setup()`**. Agrega la columna `cierre_consumo_id` a `BotellasAbiertas`.

**Administrador del evento: solo consulta.** Ve su evento en vivo (pedidos, bares, transferencias, regalías, mermas, cierres, ventas, depósito sin costos), pero no cambia nada ni ve los códigos de los bares. El servidor rechaza cualquier cambio suyo; todo lo que este documento dice que hace el "admin del evento" lo hace el administrador general. Se controla con `ADMIN_EVENTO_SOLO_CONSULTA` en `apps-script/Config.gs` (`false` le devuelve el manejo; hay que publicar una versión nueva). Si la misma persona es además cajera de un bar, en ese bar sigue trabajando normal.

**Cierre (el propio bar o el admin general):** pantalla del bar → *Cerrar mi bar*, o panel del evento → *Cerrar bar*. Cada bar cierra solo el suyo y ve solo la jornada actual, sin costos. Reabrir sigue siendo del admin general.
- Por producto se cuenta lo **devuelto**:
  - Por unidad: cantidad devuelta.
  - Por botella: cerradas devueltas y *+ Botella abierta* por cada abierta, con ¼ ½ ¾, *Vacía* o un decimal.
- La pantalla calcula al instante lo vendido y la venta por producto. Marca en rojo lo imposible, por ejemplo devolver más de lo entregado.
- *Dinero reportado en caja* es opcional y muestra la diferencia (faltante o sobrante).
- *Revisar y cerrar* pide al servidor el cálculo oficial y muestra la tabla final. *Confirmar cierre* entonces:
  - Guarda el cierre con una copia de los precios usados.
  - Devuelve al depósito las cerradas y las abiertas como botellas parciales.
  - Bloquea el bar: la cajera ya no puede pedir y no se le puede asignar más.
  - Registra quién cerró y cuándo: *"Brian cerró Bar 1 – Evento X – 29/11 23:40"*.
- No deja cerrar mientras el bar tenga solicitudes pendientes.
- El conteo a medio hacer se guarda en el dispositivo por si se recarga la página.
- *Imprimir* genera una hoja limpia del cierre para cotejar.

**Fórmulas** (las mismas en pantalla y en el servidor):
- Por unidad: vendido = entregado − devuelto; venta = vendido × precio.
- Por botella: botellas vendidas = entregado − (cerradas + Σ fracciones); tragos = ⌊botellas vendidas × tragos por botella⌋ (**hacia abajo**); venta = tragos × precio por trago.
- Ejemplo: 1 medio galón (24 tragos, $5) y devuelven 0.5 → 12 tragos → **$60**.
- "Entregado" = asignación inicial + reposiciones − retiros, incluidas las botellas abiertas entregadas (por su fracción).

**Reapertura (solo admin general):** *Ver cierre → Reabrir bar*, con motivo obligatorio.
- El cierre queda *anulado* (se conserva en el historial) y lo devuelto sale otra vez del depósito con movimientos *Reverso*.
- Si algo de lo devuelto ya se usó (por ejemplo, la botella abierta se asignó a otro bar), no deja reabrir y explica por qué.
- Al volver a cerrar se crea la **versión 2** del cierre.

**Consultas:**
- *Reportes de venta*: por evento, por bar y por producto, con filtros de evento y fechas, y *Exportar CSV*. El admin de evento ve solo sus eventos.
- *Movimientos* (admin general): todo el libro de inventario con filtros y CSV.
- *Depósito*: inventario real actual, incluidas las botellas abiertas que volvieron de los cierres.

**Para el módulo de reportes futuro:**
- `Cierres` y `CierreDetalle` guardan, por bar y producto, lo entregado (inicial y reposición), lo devuelto (cerradas y fracciones), lo vendido, los tragos, el precio aplicado y el monto. Solo cuentan los cierres `VIGENTE`.
- `Movimientos` tiene cada operación con evento, bar, referencia (solicitud, cierre…), usuario y fecha.

## Cómo probar la Etapa 6

> **Actualización:**
> 1. Ejecute `python generar-codigo-gs.py` y pegue `para-pegar/Codigo.gs` completo en `Código.gs`.
> 2. Cambie la zona horaria del manifiesto `appsscript.json` a `"America/Panama"`.
> 3. Ejecute **`setup()`**: agrega las columnas nuevas y la hoja `PreciosEvento` sin borrar datos.
> 4. Publique una **nueva versión** de la implementación.

- **Zona horaria:** ahora es la de **Panamá** (antes estaba la de Puerto Rico, una hora adelantada).
- **Productos:**
  - *Unidades por caja* (empaque), *costo por caja* e *impuesto %*. La app calcula el costo unitario con impuesto y el margen.
  - Por unidad: *"Se vende de a"* para paquetes (3 sodas por $10, 6 cervezas por $20).
  - Por botella: *precio de la botella completa* (servicio de botella), además del precio por trago.
  - Nuevo tipo **"Sin inventario"** (cóctel preparado u otros): no entra al depósito ni a los pedidos.
- **Costos:** los ve **solo el admin general**: en productos, en el valor del depósito al costo, en el cierre y en el reporte (costo y utilidad).
- **Depósito:** muestra cajas (*"5 cajas + 3 sueltas"*) y el valor al costo. Las entradas se cargan en **cajas + unidades sueltas**; el *costo por caja* es opcional y, si se pone, actualiza el costo del producto y queda guardado en el movimiento.
- **Precios por evento** (*Eventos → evento → Precios*):
  - Precios para todo el evento o **solo para un bar** (por ejemplo, afuera más barato).
  - Un campo vacío hereda (en gris): bar → evento → precio base.
  - El cierre usa estos precios y guarda el precio aplicado.
- **Paquetes en el cierre:** paquetes vendidos = ⌊vendido ÷ tamaño⌋ (**hacia abajo**). Las unidades que no completan un paquete se informan como *"sueltas sin cobrar"*.
- **Zonas:** al editar un bar se le puede poner zona (Arriba, Lounge, Afuera…). El reporte tiene la pestaña **Por zona**.
- **Cajas y unidades en todo:** el depósito, los historiales, lo entregado a cada bar, los pedidos, las transferencias, el inventario inicial y el cierre muestran las dos (*"5 cajas = 120 unid."*). Al asignar, retirar, enviar, transferir, contar, ajustar y **anotar lo devuelto en el cierre** se puede escribir en cajas, en unidades o en ambas. Se guarda siempre en unidades; las cajas se calculan con las *unidades por caja* del producto. En *Pedir*, la cajera tiene un campo de cajas y otro de unidades, y ve el total que la app entiende.

## Cómo probar la Etapa 7

> **Actualización:**
> 1. Ejecute `python generar-codigo-gs.py` y pegue `para-pegar/Codigo.gs` en `Código.gs`.
> 2. Ejecute **`setup()`**: agrega columnas a `Cierres` y `CierreDetalle`, y crea la hoja `CierreConsumos`.
> 3. Publique una **nueva versión**.

La pantalla **Cerrar bar** ahora tiene 4 partes:

1. **Conteo:**
   - Devueltas y botellas abiertas, como antes.
   - **Merma** (rotura o derrame): en unidades enteras, o en botellas (puede ser 0.5).
   - **Botellas completas vendidas:** servicio de botella, aparece si el producto tiene precio de botella.
2. **Vendidos sin inventario:** cantidad de cócteles u otros productos "sin inventario".
3. **Cortesías, consumo de personal y cuentas por cobrar:**
   - Cada línea lleva a quién (DJ, artista, Gabriel, Hotel…), el producto y la cantidad. En licores, se elige tragos o botellas.
   - Las **cuentas por cobrar** son venta **a crédito**. Las cortesías y el consumo del personal **no son venta**, pero quedan valorizados.
4. **Cierre de caja:**
   - Fondo de cambio.
   - Efectivo contado, con el botón *Contar billetes y monedas* que suma solo.
   - Tarjeta (cierre de terminal), Yappy y Móvil Pago.
   - **Pagos hechos con dinero de la caja** (viáticos, bartenders).

**Fórmulas:**
- Consumido = entregado − devuelto.
- Vendido = consumido − merma − cortesías/personal/cuentas.
- Botellas: completas × precio de botella + ⌊resto × tragos⌋ × precio por trago.
- Reportado en caja = (efectivo − fondo) + tarjeta + Yappy + Móvil Pago + pagos hechos con la caja.
- Diferencia = reportado − venta de contado.

**Reportes:** la pestaña **Cuentas y regalías** agrupa por persona o cuenta (con su detalle y valor). Los totales muestran contado y crédito, cortesías, personal, merma, tarjeta y Yappy.

## Cómo probar la Etapa 8

> **Actualización:**
> 1. Ejecute `python generar-codigo-gs.py` y pegue `para-pegar/Codigo.gs` en `Código.gs`.
> 2. Ejecute **`setup()`**: crea la hoja `Jornadas` y convierte cada evento existente en **"Jornada 1"** (sus movimientos, pedidos y cierres quedan en esa jornada; no se pierde nada).
> 3. Publique una **nueva versión**.

**Jornadas (día/noche):**
- Cada evento tiene una **jornada actual**. Al crear un evento se elige el turno de la primera (*Día*, *Noche* o sin turno).
- Asignaciones, pedidos y cierres quedan marcados con la jornada actual. *Lo entregado* y las solicitudes de la cajera muestran solo la jornada en curso.
- **Cerrar jornada y abrir la siguiente** (en el panel del evento):
  - Solo se puede con todos los bares que recibieron inventario **cerrados** y sin solicitudes pendientes.
  - Propone la siguiente jornada (después del día, la noche; después de la noche, el día siguiente).
  - Los bares vuelven a quedar **abiertos y vacíos**. Lo devuelto en cada cierre ya está en el depósito para reasignarlo.
- En **Cierre** hay un selector de jornada para consultar el cierre de jornadas anteriores (solo lectura). La reapertura es solo para la jornada actual.
- **Reportes:** filtro por jornada y pestaña **Por jornada**. La exportación por bar incluye jornada y zona.
- El admin general puede renombrar jornadas (*Ver todas las jornadas → Renombrar*).

## Cómo probar la Etapa 9

> **Actualización:**
> 1. Ejecute `python generar-codigo-gs.py` y pegue `para-pegar/Codigo.gs` en `Código.gs`.
> 2. Ejecute **`setup()`**. Crea la hoja `Informes` y anota en cada jornada dónde empieza y termina.
> 3. Ejecute **`autorizarInformes`** (también está en el menú *Inventario*). Google pedirá permiso para **Google Drive**, donde se guardan los informes. Acéptelo: es su propio script.
> 4. Publique una **nueva versión** de la implementación.

**Informes** (*Administración → Informes*, o el botón *Informes* en cada evento, en cada jornada y en el cierre):
- Elija el evento, la jornada (o todas) y las pestañas. *Generar en Google Drive* crea un Google Sheets en la carpeta **"Informes Inventario Bar"** de su Drive.
- Se puede **abrir**, **compartir** o **descargar como Excel**.
- Si lo genera otro administrador general, el archivo se comparte con su correo.

| Pestaña | Equivale a la hoja del cliente |
|---|---|
| Resumen | Venta por jornada y bar, caja y diferencia |
| Hoja de cada bar | "INVENTARIO BAR 1/2…": inicial, reposición, devuelto, merma, cortesías, vendido, precio, total; cierre de caja (tarjeta, Yappy, pagos, efectivo, sobrante/faltante) y cuentas del bar |
| Consolidado por jornada | "REPORTE DE VENTA CON INVENTARIO": depósito al inicio, entradas, salida a bares, devuelto, otros, existencia y venta por bar |
| Inventario general del depósito | "INV DEPOSITO INVENTARIO GENERAL": empaque, cajas y unidades iniciales, venta por jornada, mermas y cortesías, final, costo y total a pagar |
| Cuentas y regalías | "CUENTAS Y REGALIA": por persona y detalle |
| Consumo por cajas | "CONSUMO POR CAJAS": por zona, en unidades y cajas, con costo por caja |
| Informe final | "INFORME FINAL" (Piso 21): costo de la venta, venta, utilidad y margen por producto |
| Entrega de dinero | "Formulario de Ingresos": desglose de billetes y monedas, tarjetas, Yappy, Móvil Pago, comprobantes y conciliación |

Los totales usan fórmulas `=SUM(...)`, así que siguen sumando si se corrige un valor a mano en la hoja generada. Todo se calcula con los **cierres vigentes**.
