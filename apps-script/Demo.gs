/**
 * MODO DEMO ("Ver como")
 * Permite al administrador general recorrer la app con la vista de otros roles SIN tener sus cuentas de Google:
 * entra con su propia cuenta y elige "ver como" un usuario ficticio @demo.local (admin de evento, cajeras…).
 *
 * Seguridad:
 *  - Solo si Config.modo_demo = 'SI'.
 *  - Solo quien es administrador general con su cuenta real.
 *  - Solo correos que terminan en @demo.local (Google nunca emite sesiones para ese dominio,
 *    así que nadie puede entrar "de verdad" con esos usuarios).
 *  - Lo que se hace en modo demo queda registrado a nombre del usuario demo (y la Bitácora anota quién lo operó).
 */

const DOMINIO_DEMO = '@demo.local';
const USUARIOS_DEMO = [
  { email: 'admin.evento' + DOMINIO_DEMO, nombre: 'Admin de evento (demo)' },
  { email: 'cajera1' + DOMINIO_DEMO, nombre: 'Cajera 1 (demo)' },
  { email: 'cajera2' + DOMINIO_DEMO, nombre: 'Cajera 2 (demo)' },
  { email: 'cajera3' + DOMINIO_DEMO, nombre: 'Cajera 3 (demo)' }
];

function esEmailDemo_(email) { return normEmail_(email).slice(-DOMINIO_DEMO.length) === DOMINIO_DEMO; }
function demoActivo_() { return String(getConfigValue_('modo_demo') || '').toUpperCase() === 'SI'; }

function nombreDemo_(email) {
  const e = normEmail_(email);
  const u = USUARIOS_DEMO.find(function (x) { return x.email === e; });
  if (u) return u.nombre;
  const r = Db.byId('Usuarios', e, 'email');
  return r && r.nombre ? r.nombre : e.replace(DOMINIO_DEMO, '') + ' (demo)';
}

/**
 * Si la petición pide "ver como" un usuario demo, devuelve el contexto de ese usuario; si no, el real.
 * Lanza error si no está permitido.
 */
function contextoEfectivo_(ctxReal, req) {
  const como = normEmail_(req.comoUsuario || '');
  if (!como || String(req.action || '').indexOf('demo.') === 0) return { ctx: ctxReal, ident: null };
  if (!demoActivo_()) throw new AppError('El modo demo está desactivado. Vuelva a su propia vista.', 'DEMO_OFF');
  if (!ctxReal.esAdmin) throw new AppError('Solo el administrador general puede usar el modo demo.', 'FORBIDDEN');
  if (!esEmailDemo_(como)) throw new AppError('Solo se puede "ver como" usuarios ficticios ' + DOMINIO_DEMO + '.', 'FORBIDDEN');
  const ident = { email: como, name: nombreDemo_(como), picture: '' };
  const ctx = buildContext_(ident);
  ctx.demo = { como: como, real: ctxReal.email, realNombre: ctxReal.nombre };
  return { ctx: ctx, ident: ident };
}

/** Estado del modo demo y usuarios disponibles para "ver como". Solo admin general (con su cuenta). */
function actionDemoInfo_(ctx) {
  requireAdmin_(ctx);
  const eventos = {};
  Db.all('Eventos').forEach(function (e) { eventos[e.id] = e; });
  const bares = {};
  Db.all('Bares').forEach(function (b) { bares[b.id] = b; });
  const roles = {};
  Db.all('Asignaciones').forEach(function (a) {
    if (!isTrue_(a.activo) || !esEmailDemo_(a.email)) return;
    const ev = eventos[a.evento_id];
    if (!ev || ev.estado === 'FINALIZADO') return;
    const e = normEmail_(a.email);
    (roles[e] = roles[e] || []).push(a.rol === 'CAJERA'
      ? 'Cajera · ' + ((bares[a.bar_id] || {}).nombre || a.bar_id) + ' – ' + ev.nombre
      : 'Admin de evento · ' + ev.nombre);
  });
  return {
    activo: demoActivo_(),
    usuarios: Object.keys(roles).sort().map(function (e) { return { email: e, nombre: nombreDemo_(e), roles: roles[e] }; })
  };
}

/** Activa o desactiva el modo demo. data: { activo: bool } */
function actionDemoActivar_(ctx, d) {
  requireAdmin_(ctx);
  return withLock_(function () {
    const valor = d.activo ? 'SI' : 'NO';
    const r = Db.byId('Config', 'modo_demo', 'clave');
    if (r) Db.update('Config', r, { valor: valor }); else Db.insert('Config', { clave: 'modo_demo', valor: valor });
    bitacora_(ctx, d.activo ? 'DEMO_ACTIVADO' : 'DEMO_DESACTIVADO', 'Config', 'modo_demo', null);
    bumpPermisos_();
    return { activo: !!d.activo };
  });
}

/**
 * Deja todo listo para la demo (se puede ejecutar varias veces sin duplicar):
 *  - activa el modo demo y registra los usuarios demo con nombre;
 *  - si no existe "Evento de Prueba", carga los datos de prueba;
 *  - deja el evento con al menos 3 bares (Bar 3 sin inventario, para probar transferencias), cada uno con su código;
 *  - asigna admin.evento@demo.local como admin del evento y cajera1/2/3@demo.local a los tres primeros bares.
 * Menú: Inventario → Preparar demo.
 */
function prepararDemo() {
  if (!Db.all('Eventos').some(function (e) { return e.nombre === 'Evento de Prueba'; })) seedDatosPrueba();
  withLock_(function () {
    const now = nowStr_();
    const cfg = Db.byId('Config', 'modo_demo', 'clave');
    if (cfg) Db.update('Config', cfg, { valor: 'SI' }); else Db.insert('Config', { clave: 'modo_demo', valor: 'SI' });
    USUARIOS_DEMO.forEach(function (u) {
      const r = Db.byId('Usuarios', u.email, 'email');
      if (r) Db.update('Usuarios', r, { nombre: u.nombre });
      else Db.insert('Usuarios', { email: u.email, nombre: u.nombre, foto: '', primer_acceso: now, ultimo_acceso: '' });
    });
    const ev = Db.all('Eventos').find(function (e) { return e.nombre === 'Evento de Prueba'; });
    const bares = Db.all('Bares').filter(function (b) { return b.evento_id === ev.id; })
      .sort(function (a, b) { return Number(a.orden || 0) - Number(b.orden || 0); });
    while (bares.length < 3 && ev.estado !== 'FINALIZADO') {
      const n = bares.length + 1;
      bares.push(Db.insert('Bares', { id: nextId_('BAR'), evento_id: ev.id, nombre: 'Bar ' + n, orden: n, estado: 'ABIERTO', cierre_vigente_id: '', codigo: codigoInicial_('Bar ' + n) }));
    }
    completarCodigos_();
    const owner = normEmail_(Session.getEffectiveUser().getEmail());
    const asignar = function (email, rol, barId) {
      const ya = Db.all('Asignaciones').some(function (a) {
        return isTrue_(a.activo) && a.evento_id === ev.id && normEmail_(a.email) === email && a.rol === rol && String(a.bar_id || '') === String(barId || '');
      });
      if (!ya) {
        Db.insert('Asignaciones', { id: nextId_('AS'), evento_id: ev.id, bar_id: barId || '', email: email, rol: rol, activo: true, asignado_por: owner, asignado_en: now, retirado_por: '', retirado_en: '' });
      }
    };
    asignar(USUARIOS_DEMO[0].email, 'ADMIN_EVENTO', '');
    if (bares[0]) asignar(USUARIOS_DEMO[1].email, 'CAJERA', bares[0].id);
    if (bares[1]) asignar(USUARIOS_DEMO[2].email, 'CAJERA', bares[1].id);
    if (bares[2]) asignar(USUARIOS_DEMO[3].email, 'CAJERA', bares[2].id);
    bitacora_(null, 'DEMO_PREPARADA', 'Eventos', ev.id, null);
  });
  bumpPermisos_();
  bumpVersion_(null);
  aviso_('Demo lista. Entre al sitio con su cuenta: arriba aparece "Modo demo · Ver como" para elegir admin de evento o cajera.');
}

/** Apaga el modo demo (Menú: Inventario → Desactivar modo demo). */
function desactivarDemo() {
  withLock_(function () {
    const cfg = Db.byId('Config', 'modo_demo', 'clave');
    if (cfg) Db.update('Config', cfg, { valor: 'NO' });
  });
  bumpPermisos_();
  aviso_('Modo demo desactivado.');
}
