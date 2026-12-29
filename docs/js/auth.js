// Login con Google Identity Services o con el código de un bar (token "bar.…" firmado por el backend).
// El ID token (JWT) se envía al backend en cada petición; aquí solo se lee su vencimiento.

const CFG = window.APP_CONFIG;
const KEY = 'inv_id_token';
const MARGEN_SEG = 120; // renovar si faltan menos de 2 minutos

let token = null;
let initPromise = null;
let pendientes = []; // resolvers esperando un token nuevo
const listeners = new Set();

function leerExp(jwt) {
  try {
    const b64 = jwt.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(atob(b64).split('').map(c => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2)).join(''));
    return JSON.parse(json).exp || 0;
  } catch {
    return 0;
  }
}

function vigente(jwt) {
  return !!jwt && leerExp(jwt) - MARGEN_SEG > Date.now() / 1000;
}

function guardar(jwt) {
  token = jwt;
  try { jwt ? localStorage.setItem(KEY, jwt) : localStorage.removeItem(KEY); } catch { /* modo privado */ }
}

const esDeBar = t => !!t && t.startsWith('bar.');
/** ¿La sesión actual es de un bar (entró con código)? */
export const esSesionBar = () => esDeBar(token);

/** Carga la sesión guardada en este dispositivo (si sigue vigente). */
export function cargarSesion() {
  try { const t = localStorage.getItem(KEY); if (vigente(t)) token = t; } catch { /* sin almacenamiento */ }
}

/** Empieza una sesión con el token que devuelve codigo.entrar. */
export function iniciarSesionBar(jwt) {
  guardar(jwt);
  try { google.accounts.id.cancel(); } catch { /* sin GIS */ }
  listeners.forEach(fn => fn(jwt));
}

function onCredential(resp) {
  if (esSesionBar()) return; // Google no reemplaza una sesión abierta con código
  guardar(resp.credential);
  pendientes.forEach(r => r(resp.credential));
  pendientes = [];
  listeners.forEach(fn => fn(resp.credential));
}

/** Espera a que cargue la librería de Google y la inicializa. */
export function initAuth() {
  if (initPromise) return initPromise;
  initPromise = new Promise((resolve, reject) => {
    const inicio = Date.now();
    (function esperar() {
      if (window.google?.accounts?.id) {
        google.accounts.id.initialize({
          client_id: CFG.CLIENT_ID,
          callback: onCredential,
          auto_select: true,
          cancel_on_tap_outside: false,
          use_fedcm_for_prompt: true,
          itp_support: true
        });
        resolve();
      } else if (Date.now() - inicio > 15000) {
        initPromise = null; // permite reintentar
        reject(new Error('No se pudo cargar el inicio de sesión de Google. Revise su conexión.'));
      } else {
        setTimeout(esperar, 100);
      }
    })();
  });
  return initPromise;
}

export function onLogin(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** Token vigente o null. */
export function getToken() {
  return vigente(token) ? token : null;
}

/** Intenta renovar el token sin interacción (One Tap con auto-selección). */
export function renovarSilencioso(timeoutMs = 8000) {
  return new Promise(resolve => {
    let listo = false;
    const fin = v => { if (!listo) { listo = true; resolve(v); } };
    pendientes.push(fin);
    setTimeout(() => fin(null), timeoutMs);
    try {
      google.accounts.id.prompt(n => {
        if (n.isNotDisplayed?.() || n.isSkippedMoment?.()) fin(null);
      });
    } catch {
      fin(null);
    }
  });
}

/** Devuelve un token válido, renovándolo si hace falta. null si hay que iniciar sesión. */
export async function ensureToken() {
  const t = getToken();
  if (t) return t;
  if (esSesionBar()) return null; // vencida: hay que escribir el código otra vez
  try { await initAuth(); } catch { return null; }
  return renovarSilencioso();
}

export function renderBotonGoogle(el) {
  google.accounts.id.renderButton(el, {
    theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: 'es', width: 280
  });
  try { google.accounts.id.prompt(); } catch { /* opcional */ }
}

export function logout() {
  guardar(null);
  try { google.accounts.id.disableAutoSelect(); } catch { /* sin GIS */ }
}

export function invalidarToken() {
  guardar(null);
}
