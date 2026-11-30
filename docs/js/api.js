// Cliente del Web App: un solo endpoint, POST text/plain (sin preflight CORS), campo "action".
import { ensureToken, invalidarToken } from './auth.js';

const CFG = window.APP_CONFIG;

export class ApiError extends Error {
  constructor(message, code) {
    super(message);
    this.code = code;
  }
}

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

  let res;
  try {
    res = await fetch(CFG.WEBAPP_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, token, data }),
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
      authListeners.forEach(fn => fn());
    }
    throw new ApiError(json.error || 'Error desconocido.', json.code || 'ERROR');
  }
  return json.data;
}
