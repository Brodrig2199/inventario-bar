// Jornadas (día/noche) de un evento: tarjeta con la jornada actual, lista y "cerrar jornada y abrir la siguiente".
import { call } from '../api.js';
import { esc, toast, fmtFecha, modal } from '../ui.js';

const TURNOS = { DIA: 'Día', NOCHE: 'Noche', '': 'Sin turno' };
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/** Sugerencia para la siguiente jornada: día → noche del mismo día; noche → día del día siguiente. */
function sugerencia(actual) {
  const f = new Date(`${actual?.fecha || new Date().toLocaleDateString('en-CA')}T12:00:00`);
  if (actual?.turno === 'DIA') return { fecha: f.toLocaleDateString('en-CA'), turno: 'NOCHE' };
  if (actual?.turno === 'NOCHE') { f.setDate(f.getDate() + 1); return { fecha: f.toLocaleDateString('en-CA'), turno: 'DIA' }; }
  f.setDate(f.getDate() + 1);
  return { fecha: f.toLocaleDateString('en-CA'), turno: '' };
}
function nombreSugerido(fecha, turno) {
  const d = new Date(`${fecha}T12:00:00`);
  if (isNaN(d)) return '';
  return `${DIAS[d.getDay()]} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}${turno ? ' ' + TURNOS[turno].toLowerCase() : ''}`;
}

/**
 * Tarjeta de jornadas dentro de un contenedor. opciones: { eventoId, puedeEditar, finalizado, alCambiar }
 * Devuelve { recargar }.
 */
export function tarjetaJornadas(cont, { eventoId, puedeEditar, finalizado, alCambiar }) {
  let jornadas = [];

  async function recargar() {
    try {
      jornadas = await call('jornadas.list', { evento_id: eventoId });
      pintar();
    } catch (e) { cont.innerHTML = `<p class="alert alert-err">${esc(e.message)}</p>`; }
  }

  /** Todavía se puede (y falta) poner el inventario inicial de la jornada actual. */
  const porContar = j => puedeEditar && !finalizado && j && !j.inicio_en && !j.con_entregas;

  function pintar() {
    const actual = jornadas.find(j => j.actual);
    cont.innerHTML = `
      <div class="jornada-head">
        <div>
          <small class="muted">Jornada actual</small>
          <strong class="jornada-nombre">${esc(actual?.nombre || '—')}</strong>
          ${actual ? `<small class="muted">${fmtFecha(actual.fecha)}${actual.turno_nombre ? ' · ' + esc(actual.turno_nombre) : ''} · ${jornadas.length} jornada(s) en total</small>` : ''}
        </div>
        ${finalizado ? '' : `<button class="btn ${porContar(actual) ? '' : 'btn-primary'}" data-avanzar>Cerrar jornada y abrir la siguiente</button>`}
      </div>
      ${puedeEditar && actual ? `
        <div class="jornada-head" style="margin-top:.8rem">
          <div><strong>📋 Inventario inicial</strong>
            <small class="muted">${actual.inicio_en ? `Confirmado por ${esc(actual.inicio_nombre)} · ${esc(fmtFecha(actual.inicio_en))}`
              : porContar(actual) ? 'Ponga con cuánto arranca esta jornada, antes de entregar a los bares.' : 'No se contó al arrancar esta jornada.'}</small></div>
          <a class="btn ${porContar(actual) ? 'btn-primary' : ''}" href="#/inicial/${esc(eventoId)}">${porContar(actual) ? 'Poner inventario inicial' : 'Ver inventario'}</a>
        </div>` : actual ? `
        <div class="jornada-head" style="margin-top:.8rem">
          <div><strong>📋 Inventario inicial</strong>
            <small class="muted">${actual.inicio_en ? `Confirmado por ${esc(actual.inicio_nombre)} · ${esc(fmtFecha(actual.inicio_en))}`
              : actual.con_entregas || finalizado ? 'No se contó al arrancar esta jornada.'
              : `Sin confirmar. Solo lo pone el administrador general${document.body.classList.contains('con-demo') ? ': arriba, en «Ver como», elija «mi cuenta»' : ', desde su cuenta'}.`}</small></div>
        </div>` : ''}
      ${jornadas.length > 1 ? `
        <details class="jornadas-lista">
          <summary>Ver todas las jornadas</summary>
          <ol>${jornadas.map(j => `<li class="${j.actual ? 'actual' : ''}">
            <span>${esc(j.nombre)} <small class="muted">${fmtFecha(j.fecha)}${j.turno_nombre ? ' · ' + esc(j.turno_nombre) : ''} · ${j.estado === 'CERRADA' ? 'cerrada' : 'en curso'}</small></span>
            <span>
              ${puedeEditar ? `<a class="btn-link" href="#/inicial/${esc(eventoId)}/${esc(j.id)}">Inventario</a>` : ''}
              <a class="btn-link" href="#/reportes?ev=${esc(eventoId)}&j=${esc(j.id)}">Ventas</a>
              ${puedeEditar ? `<a class="btn-link" href="#/informes?ev=${esc(eventoId)}&j=${esc(j.id)}">Informe</a>` : ''}
              ${puedeEditar ? `<button class="btn-link" data-renombrar-j="${esc(j.id)}">Renombrar</button>` : ''}
            </span>
          </li>`).join('')}</ol>
        </details>` : ''}`;
  }

  cont.addEventListener('click', async e => {
    if (e.target.closest('[data-avanzar]')) avanzar();
    const rj = e.target.closest('[data-renombrar-j]');
    if (rj) renombrar(jornadas.find(j => j.id === rj.dataset.renombrarJ));
  });

  function camposJornada(fecha, turno, nombre) {
    return `
      <div class="row2">
        <label class="field"><span>Fecha</span><input name="fecha" type="date" required value="${esc(fecha)}"></label>
        <div class="field"><span>Turno</span>
          <div class="seg">${Object.entries(TURNOS).map(([k, t]) => `<label><input type="radio" name="turno" value="${k}" ${k === turno ? 'checked' : ''}>${t}</label>`).join('')}</div>
        </div>
      </div>
      <label class="field"><span>Nombre</span><input name="nombre" maxlength="60" value="${esc(nombre)}" placeholder="Se arma con la fecha y el turno">
        <small>Así aparece en los reportes (por ejemplo, "Lunes noche").</small></label>`;
  }
  function autoNombre(form) {
    let tocado = false;
    form.elements.nombre.addEventListener('input', () => { tocado = true; });
    form.addEventListener('change', () => {
      if (tocado) return;
      form.elements.nombre.value = nombreSugerido(form.elements.fecha.value, form.querySelector('[name=turno]:checked')?.value || '');
    });
  }

  function avanzar() {
    const actual = jornadas.find(j => j.actual);
    const s = sugerencia(actual);
    modal({
      titulo: 'Cerrar jornada y abrir la siguiente',
      html: `
        <p>Se cierra <strong>${esc(actual?.nombre || 'la jornada actual')}</strong>. Todos los bares vuelven a quedar <strong>abiertos y vacíos</strong> para la nueva jornada:
          ${puedeEditar ? 'primero pone el <strong>inventario inicial</strong>, luego asigna a los bares' : 'se asigna inventario de nuevo'} y cada bar se cierra al final.</p>
        <p class="hint">Solo se puede si todos los bares que recibieron inventario ya están cerrados y no hay solicitudes pendientes.</p>
        ${camposJornada(s.fecha, s.turno, nombreSugerido(s.fecha, s.turno))}`,
      submit: 'Abrir nueva jornada',
      onOpen: autoNombre,
      async onSubmit(d) {
        const j = await call('jornadas.avanzar', { evento_id: eventoId, fecha: d.fecha, turno: d.turno || '', nombre: d.nombre });
        toast(`Jornada "${j.nombre}" abierta`, 'ok');
        if (puedeEditar) { location.hash = `#/inicial/${eventoId}`; return; }
        await recargar();
        alCambiar?.();
      }
    });
  }

  function renombrar(j) {
    modal({
      titulo: `Editar jornada`,
      html: camposJornada(j.fecha, j.turno || '', j.nombre),
      submit: 'Guardar',
      onOpen: autoNombre,
      async onSubmit(d) {
        await call('jornadas.save', { id: j.id, fecha: d.fecha, turno: d.turno || '', nombre: d.nombre });
        toast('Jornada actualizada', 'ok');
        await recargar();
        alCambiar?.();
      }
    });
  }

  recargar();
  return { recargar };
}

