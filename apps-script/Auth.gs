/**
 * AUTENTICACIÓN Y PERMISOS
 * El frontend envía el ID token de Google en cada petición.
 * Aquí se valida y se decide TODO permiso según el correo.
 */

const VALID_ISS = ['accounts.google.com', 'https://accounts.google.com'];

/** Valida el ID token con Google y devuelve {email, name, picture, exp}. */
function verifyIdToken_(token) {
  if (!token || typeof token !== 'string' || token.split('.').length !== 3) {
    throw new AppError('Sesión no válida. Inicie sesión de nuevo.', 'AUTH');
  }
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token);
  const key = 'tok:' + Utilities.base64EncodeWebSafe(digest);
  const cache = CacheService.getScriptCache();
  const nowSec = Math.floor(Date.now() / 1000);

  const hit = cache.get(key);
  if (hit) {
    const p = JSON.parse(hit);
    if (p.exp > nowSec) return p;
  }

  const res = UrlFetchApp.fetch(
    'https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(token),
    { muteHttpExceptions: true }
  );
  if (res.getResponseCode() !== 200) {
    throw new AppError('Su sesión expiró. Inicie sesión de nuevo.', 'AUTH');
  }
  const info = JSON.parse(res.getContentText());

  if (info.aud !== CONFIG.CLIENT_ID) throw new AppError('Token emitido para otra aplicación.', 'AUTH');
  if (VALID_ISS.indexOf(info.iss) === -1) throw new AppError('Emisor del token no válido.', 'AUTH');
  if (!(Number(info.exp) > nowSec)) throw new AppError('Su sesión expiró. Inicie sesión de nuevo.', 'AUTH');
  if (String(info.email_verified) !== 'true') throw new AppError('El correo de Google no está verificado.', 'AUTH');

  const p = {
    email: normEmail_(info.email),
    name: info.name || info.given_name || info.email,
    picture: info.picture || '',
    exp: Number(info.exp)
  };
  const ttl = Math.max(1, Math.min(21600, p.exp - nowSec));
  cache.put(key, JSON.stringify(p), ttl);
  return p;
}

/**
 * Construye el contexto de permisos del usuario:
 * { email, nombre, foto, esAdmin, adminEventos:[ids], cajeraBares:[ids], eventos:[...] }
 * Se cachea por correo y versión de permisos.
 */
function buildContext_(ident) {
  const props = PropertiesService.getScriptProperties();
  const vPerm = props.getProperty('v:permisos') || '0';
  const cache = CacheService.getScriptCache();
  const key = 'ctx:' + vPerm + ':' + ident.email;
  const hit = cache.get(key);
  if (hit) {
    const c = JSON.parse(hit);
    c.nombre = ident.name;
    c.foto = ident.picture;
    return c;
  }

  const email = ident.email;
  const esAdmin = !ident.codigoBar && Db.all('Admins').some(function (a) {
    return normEmail_(a.email) === email && isTrue_(a.activo);
  });

  const eventos = Db.all('Eventos');
  const bares = Db.all('Bares');
  const jornadas = {};
  Db.all('Jornadas').forEach(function (j) { jornadas[j.id] = j; });
  const eventoVisible = function (ev) { return ev && ev.estado !== 'FINALIZADO'; };
  const evById = {};
  eventos.forEach(function (e) { evById[e.id] = e; });

  const asigs = Db.all('Asignaciones').filter(function (a) {
    return normEmail_(a.email) === email && isTrue_(a.activo) && eventoVisible(evById[a.evento_id]);
  });

  const adminEventos = [];
  const cajeraBares = [];
  asigs.forEach(function (a) {
    if (a.rol === 'ADMIN_EVENTO' && adminEventos.indexOf(a.evento_id) === -1) adminEventos.push(a.evento_id);
    if (a.rol === 'CAJERA' && a.bar_id && cajeraBares.indexOf(a.bar_id) === -1) cajeraBares.push(a.bar_id);
  });

  // Sesión abierta con el código de un bar: cajera de ese bar y nada más.
  if (ident.codigoBar) {
    const bc = bares.find(function (b) { return b.id === ident.codigoBar; });
    if (bc && eventoVisible(evById[bc.evento_id])) cajeraBares.push(bc.id);
  }

  // Eventos que el usuario puede ver, con los bares que le corresponden.
  const lista = eventos
    .filter(function (ev) {
      if (!eventoVisible(ev)) return false;
      if (esAdmin || adminEventos.indexOf(ev.id) !== -1) return true;
      return bares.some(function (b) { return b.evento_id === ev.id && cajeraBares.indexOf(b.id) !== -1; });
    })
    .map(function (ev) {
      const esAdminEv = esAdmin || adminEventos.indexOf(ev.id) !== -1;
      const susBares = bares
        .filter(function (b) {
          return b.evento_id === ev.id && (esAdminEv || cajeraBares.indexOf(b.id) !== -1);
        })
        .sort(function (a, b) { return Number(a.orden || 0) - Number(b.orden || 0); })
        .map(function (b) {
          return { id: b.id, nombre: b.nombre, estado: b.estado, esCajera: cajeraBares.indexOf(b.id) !== -1 };
        });
      return {
        id: ev.id, nombre: ev.nombre, tipo_actividad: ev.tipo_actividad, fecha: ev.fecha, lugar: ev.lugar,
        estado: ev.estado, esAdminEvento: adminEventos.indexOf(ev.id) !== -1, gestiona: esAdmin || (esAdminEv && !CONFIG.ADMIN_EVENTO_SOLO_CONSULTA), bares: susBares,
        jornada: jornadas[ev.jornada_actual_id] ? { id: ev.jornada_actual_id, nombre: jornadas[ev.jornada_actual_id].nombre } : null
      };
    })
    .sort(function (a, b) { return String(a.fecha).localeCompare(String(b.fecha)); });

  const ctx = {
    email: email,
    nombre: ident.name,
    foto: ident.picture,
    esAdmin: esAdmin,
    adminEventos: adminEventos,
    cajeraBares: cajeraBares,
    eventos: lista
  };
  cache.put(key, JSON.stringify(ctx), CONFIG.CTX_CACHE_SEG);
  return ctx;
}

function tieneAcceso_(ctx) {
  return ctx.esAdmin || ctx.adminEventos.length > 0 || ctx.cajeraBares.length > 0;
}

/* ---------- Reglas de permiso (usar en cada action) ---------- */

function requireAdmin_(ctx) {
  if (!ctx.esAdmin) throw new AppError('Solo el administrador general puede hacer esto.', 'FORBIDDEN');
}

function esAdminEvento_(ctx, eventoId) {
  return ctx.esAdmin || ctx.adminEventos.indexOf(eventoId) !== -1;
}

function requireAdminEvento_(ctx, eventoId) {
  if (!esAdminEvento_(ctx, eventoId)) {
    throw new AppError('No es administrador de este evento.', 'FORBIDDEN');
  }
}

/** Puede CAMBIAR cosas del evento. Ser administrador del evento da derecho a ver; a cambiar, solo según CONFIG. */
function gestionaEvento_(ctx, eventoId) {
  return ctx.esAdmin || (!CONFIG.ADMIN_EVENTO_SOLO_CONSULTA && esAdminEvento_(ctx, eventoId));
}

const SOLO_CONSULTA_ = 'Su acceso a este evento es solo de consulta. Pídaselo al administrador general.';

function requireGestion_(ctx, eventoId) {
  requireAdminEvento_(ctx, eventoId);
  if (!gestionaEvento_(ctx, eventoId)) throw new AppError(SOLO_CONSULTA_, 'FORBIDDEN');
}

/** Para escribir en un bar: su cajera o quien maneja el evento. Para solo leer, requireAccesoBar_. */
function requireOperarBar_(ctx, barId) {
  const bar = requireAccesoBar_(ctx, barId);
  if (ctx.cajeraBares.indexOf(bar.id) === -1 && !gestionaEvento_(ctx, bar.evento_id)) throw new AppError(SOLO_CONSULTA_, 'FORBIDDEN');
  return bar;
}

/** Devuelve el bar si el usuario es cajera de ese bar o admin de su evento (solo para LEER). */
function requireAccesoBar_(ctx, barId) {
  const bar = Db.byId('Bares', barId);
  if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
  if (esAdminEvento_(ctx, bar.evento_id) || ctx.cajeraBares.indexOf(bar.id) !== -1) return bar;
  throw new AppError('No tiene acceso a este bar.', 'FORBIDDEN');
}

/** Devuelve el bar solo si el usuario es cajera asignada a ese bar. */
function requireCajera_(ctx, barId) {
  const bar = Db.byId('Bares', barId);
  if (!bar) throw new AppError('Bar no encontrado.', 'NOT_FOUND');
  if (ctx.cajeraBares.indexOf(bar.id) === -1) throw new AppError('No está asignada como cajera de este bar.', 'FORBIDDEN');
  return bar;
}

/** Registra/actualiza el nombre del usuario (se usa en los registros de "quién hizo qué"). */
function touchUsuario_(ident) {
  withLock_(function () {
    const u = Db.byId('Usuarios', ident.email, 'email');
    const now = nowStr_();
    if (u) {
      Db.update('Usuarios', u, { nombre: ident.name, foto: ident.picture, ultimo_acceso: now });
    } else {
      Db.insert('Usuarios', {
        email: ident.email, nombre: ident.name, foto: ident.picture, primer_acceso: now, ultimo_acceso: now
      });
    }
  });
}
