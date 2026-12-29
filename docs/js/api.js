// Cliente del Web App: un solo endpoint, POST text/plain (sin preflight CORS), campo "action".
import { ensureToken, invalidarToken } from './auth.js';

const CFG = window.APP_CONFIG;

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

/* ---------- Modo demo ("ver como") ---------- */
const CLAVE_DEMO = 'inv_demo_como';
export function getDemoComo() {
  try { return localStorage.getItem(CLAVE_DEMO) || ''; } catch { return ''; }
}
export function setDemoComo(email) {
  try { email ? localStorage.setItem(CLAVE_DEMO, email) : localStorage.removeItem(CLAVE_DEMO); } catch { /* sin almacenamiento */ }
}
const demoListeners = new Set();
/** Se llama cuando el servidor rechaza el modo demo (apagado o usuario sin acceso): hay que volver a la vista propia. */
export function onDemoInvalido(fn) { demoListeners.add(fn); }

const authListeners = new Set();
/** Se llama cuando el backend rechaza la sesión (hay que volver a iniciar sesión). */
export function onAuthRequired(fn) {
  authListeners.add(fn);
}

export async function call(action, data = {}) {
  const token = await ensureToken();
  if (!token) {
    authListeners.forEach(fn => fn());
    throw new ApiError('Debe iniciar sesión.', 'AUTH');
  }

  // En modo demo se envía a quién se está viendo (las acciones demo.* siempre van con la cuenta real)
  return enviar(getDemoComo() && !action.startsWith('demo.') ? { action, token, data, comoUsuario: getDemoComo() } : { action, token, data });
}

/** Acción sin sesión (solo codigo.entrar). */
export const callPublico = (action, data = {}) => enviar({ action, data });

async function enviar(cuerpo) {
  const { action } = cuerpo;
  let res;
  try {
    res = await fetch(CFG.WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(cuerpo),
      redirect: 'follow',
      cache: 'no-store'
    });
  } catch {
    throw new ApiError('Sin conexión con el servidor. Revise su internet.', 'NETWORK');
  }
  if (!res.ok) throw new ApiError(`Error del servidor (${res.status}).`, 'HTTP');

  let json;
  try {
    json = await res.json();
  } catch {
    throw new ApiError('Respuesta inválida del servidor. ¿La URL del Web App es correcta y la implementación permite acceso a "Cualquier usuario"?', 'BAD_RESPONSE');
  }

  if (!json.ok) {
    if (json.code === 'AUTH') {
      invalidarToken();
      authListeners.forEach(fn => fn(json.error));
    }
    if (json.code === 'BAD_ACTION') json.error = 'Esta función todavía no está en el servidor: falta publicar la versión nueva en Apps Script.';
    if ((json.code === 'DEMO_OFF' || json.code === 'DEMO_SIN_ACCESO' || json.code === 'FORBIDDEN') && getDemoComo() && action === 'auth.me') {
      setDemoComo('');
      demoListeners.forEach(fn => fn(json.error));
    } else if (json.code === 'DEMO_OFF' && getDemoComo()) {
      setDemoComo('');
      demoListeners.forEach(fn => fn(json.error));
    }
    throw new ApiError(json.error || 'Error desconocido.', json.code || 'ERROR');
  }
  return json.data;
}
