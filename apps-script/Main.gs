/**
 * PUNTO DE ENTRADA DEL WEB APP
 * El frontend hace POST (Content-Type: text/plain) con cuerpo JSON:
 *   { "action": "auth.me", "token": "<ID token de Google>", "data": { ... } }
 * Respuesta: { ok: true, data } | { ok: false, error, code }
 */

/**
 * Tabla de acciones. Cada handler recibe (ctx, data). Los permisos se validan dentro de cada handler.
 * Es una función (no una constante) porque Apps Script carga los archivos en orden y los handlers
 * viven en otros archivos que pueden cargarse después de este.
 */
function routes_() {
  return {
  'auth.me': actionMe_,
  'poll': actionPoll_,
  // Etapa 2
  'productos.list': actionProductosList_,
  'productos.save': actionProductosSave_,
  'productos.toggle': actionProductosToggle_,
  'deposito.stock': actionDepositoStock_,
  'deposito.entrada': actionDepositoEntrada_,
  'deposito.ajuste': actionDepositoAjuste_,
  'deposito.reiniciar': actionDepositoReiniciar_,
  'movimientos.list': actionMovimientosList_,
  // Etapa 3
  'eventos.list': actionEventosList_,
  'eventos.get': actionEventosGet_,
  'eventos.save': actionEventosSave_,
  'eventos.estado': actionEventosEstado_,
  'bares.save': actionBaresSave_,
  'bares.cantidad': actionBaresCantidad_,
  'bares.delete': actionBaresDelete_,
  'asignaciones.add': actionAsignacionesAdd_,
  'asignaciones.remove': actionAsignacionesRemove_,
  'admins.list': actionAdminsList_,
  'admins.add': actionAdminsAdd_,
  'admins.remove': actionAdminsRemove_,
  'inventario.asignar': actionInventarioAsignar_,
  'inventario.bar': actionInventarioBar_,
  // Etapa 4
  'solicitudes.crear': actionSolicitudesCrear_,
  'solicitudes.listar': actionSolicitudesListar_,
  'solicitudes.resumen': actionSolicitudesResumen_,
  'solicitudes.despachar': actionSolicitudesDespachar_,
  'solicitudes.recibir': actionSolicitudesRecibir_,
  'solicitudes.rechazar': actionSolicitudesRechazar_,
  'solicitudes.cancelar': actionSolicitudesCancelar_,
  // Etapa 5
  'cierres.preview': actionCierresPreview_,
  'cierres.confirmar': actionCierresConfirmar_,
  'cierres.reabrir': actionCierresReabrir_,
  'cierres.get': actionCierresGet_,
  'reportes.ventas': actionReportesVentas_,
  // Etapa 6
  'precios.get': actionPreciosGet_,
  'precios.save': actionPreciosSave_,
  'precios.corregir': actionPreciosCorregir_,
  // Etapa 8
  'jornadas.list': actionJornadasList_,
  'jornadas.save': actionJornadasSave_,
  'jornadas.avanzar': actionJornadasAvanzar_,
  // Etapa 9
  'informes.generar': actionInformesGenerar_,
  'informes.list': actionInformesList_,
  // Acceso con código, transferencias entre bares y regalías
  'bares.codigo': actionBaresCodigo_,
  'transferencias.crear': actionTransferenciasCrear_,
  'transferencias.listar': actionTransferenciasListar_,
  'transferencias.confirmar': actionTransferenciasConfirmar_,
  'transferencias.rechazar': actionTransferenciasRechazar_,
  'transferencias.cancelar': actionTransferenciasCancelar_,
  'regalias.crear': actionRegaliasCrear_,
  'mermas.crear': actionMermasCrear_,
  'regalias.listar': actionRegaliasListar_,
  'regalias.anular': actionRegaliasAnular_,
  'inicial.get': actionInicialGet_,
  'inicial.confirmar': actionInicialConfirmar_,
  // Notificaciones en el teléfono
  'avisos.clave': actionAvisosClave_,
  'avisos.activar': actionAvisosActivar_,
  'avisos.probar': actionAvisosProbar_,
  // Modo demo
  'demo.info': actionDemoInfo_,
  'demo.activar': actionDemoActivar_
  };
}

function doPost(e) {
  let out;
  try {
    const body = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    let req;
    try {
      req = JSON.parse(body);
    } catch (err) {
      throw new AppError('Petición mal formada.', 'BAD_REQUEST');
    }
    AVISOS_COLA_ = [];
    // Acciones sin sesión: entrar con el código de un bar, y las del teléfono con su propia dirección de avisos
    if (req.action === 'codigo.entrar') return responder_({ ok: true, data: actionCodigoEntrar_(req.data || {}) });
    if (req.action === 'avisos.leer') return responder_({ ok: true, data: actionAvisosLeer_(req.data || {}) });
    if (req.action === 'avisos.quitar') return responder_({ ok: true, data: actionAvisosQuitar_(req.data || {}) });
    const routes = routes_();
    const handler = Object.prototype.hasOwnProperty.call(routes, req.action) ? routes[req.action] : null;
    if (!handler) throw new AppError('Acción desconocida: ' + req.action, 'BAD_ACTION');

    const identReal = esTokenCodigo_(req.token) ? verificarTokenCodigo_(req.token) : verifyIdToken_(req.token);
    const ctxReal = buildContext_(identReal);
    // Modo demo: el admin general puede "ver como" un usuario ficticio @demo.local
    const ef = req.comoUsuario ? contextoEfectivo_(ctxReal, req) : { ctx: ctxReal, ident: null };
    const ctx = ef.ctx;
    const ident = ef.ident || identReal;
    if (!tieneAcceso_(ctx)) {
      if (identReal.codigoBar) throw new AppError('El evento de este bar ya finalizó.', 'NO_ACCESS');
      throw new AppError(ctx.demo
        ? 'El usuario demo ' + ctx.email + ' no tiene asignaciones. Ejecute "Preparar demo" o asígnelo a un evento.'
        : 'El correo ' + ctx.email + ' no tiene una asignación activa. Pida acceso al administrador.', ctx.demo ? 'DEMO_SIN_ACCESO' : 'NO_ACCESS');
    }
    out = { ok: true, data: handler(ctx, req.data || {}, ident) };
    enviarAvisos_();
  } catch (err) {
    if (err instanceof AppError) {
      out = { ok: false, error: err.message, code: err.code };
    } else {
      console.error(err && err.stack ? err.stack : err);
      out = { ok: false, error: 'Error interno: ' + (err && err.message ? err.message : err), code: 'INTERNAL' };
    }
  }
  return responder_(out);
}

function responder_(out) {
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

/** Útil para comprobar que el Web App está publicado (abrir la URL en el navegador). */
function doGet() {
  return ContentService.createTextOutput(JSON.stringify({ ok: true, servicio: 'Inventario Bar API' }))
    .setMimeType(ContentService.MimeType.JSON);
}

/* ---------- Acciones de la Etapa 1 ---------- */

/** Perfil del usuario, sus roles y los eventos/bares que puede ver. */
function actionMe_(ctx, data, ident) {
  if (!ident.codigoBar) touchUsuario_(ident); // las sesiones con código no son correos: no van a Usuarios
  return {
    email: ctx.email,
    nombre: ctx.nombre,
    foto: ctx.foto,
    esAdmin: ctx.esAdmin,
    porCodigo: !!ident.codigoBar,
    eventos: ctx.eventos,
    // Modo demo: si se está "viendo como" alguien, o si el admin real puede activarlo
    demo: ctx.demo ? { como: ctx.demo.como, real: ctx.demo.real, realNombre: ctx.demo.realNombre, activo: true }
      : (ctx.esAdmin && demoActivo_() ? { activo: true } : null),
    empresa: getConfigValue_('nombre_empresa') || 'Servicio de Bar',
    serverTime: nowStr_()
  };
}

/** Polling liviano: solo versiones. El cliente recarga datos cuando una versión cambia. */
function actionPoll_(ctx) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const versiones = {
    global: Number(props['v:global'] || 0),
    permisos: Number(props['v:permisos'] || 0)
  };
  ctx.eventos.forEach(function (ev) { versiones[ev.id] = Number(props['v:' + ev.id] || 0); });
  return { serverTime: nowStr_(), versiones: versiones };
}

function getConfigValue_(clave) {
  const r = Db.byId('Config', clave, 'clave');
  return r ? r.valor : null;
}
