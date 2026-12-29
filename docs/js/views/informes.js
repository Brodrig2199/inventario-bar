// Generador de informes (solo admin general): crea un Google Sheets en Drive con los formatos del cliente.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtFecha, conBoton } from '../ui.js';

const OPCIONES = [
  ['RESUMEN', 'Resumen', 'Venta por jornada y bar, reportado en caja y diferencia.'],
  ['BARES', 'Hoja de cada bar', 'Inventario inicial, reposición, devuelto, merma, venta y cierre de caja de cada bar ("INVENTARIO BAR").'],
  ['CONSOLIDADO', 'Consolidado por jornada', 'Depósito al inicio, entradas, salidas, existencia y venta por bar ("REPORTE DE VENTA CON INVENTARIO").'],
  ['DEPOSITO', 'Inventario general del depósito', 'Cajas y unidades iniciales, venta por jornada, mermas y cortesías, final y total a pagar.'],
  ['CUENTAS', 'Cuentas y regalías', 'Cortesías (con su motivo), consumo de personal y cuentas por cobrar por persona.'],
  ['CAJAS', 'Consumo por cajas', 'Consumo por zona en unidades y cajas, con costo por caja.'],
  ['RENTABILIDAD', 'Informe final (rentabilidad)', 'Costo de lo consumido, venta, utilidad y margen por producto.'],
  ['DINERO', 'Entrega de dinero', 'Desglose de billetes y monedas, tarjetas, Yappy, comprobantes y conciliación por bar.']
];

export function vistaInformes(state, eventoInicial, jornadaInicial) {
  document.getElementById('ctx-label').textContent = 'Informes';
  render(`
    <section class="page">
      <a class="back-link" href="#/admin">‹ Administración</a>
      <h1>Generar informe</h1>
      <p class="muted" style="margin-top:0">Crea un <strong>Google Sheets</strong> en su Google Drive (carpeta <em>Informes Inventario Bar</em>) con los formatos del cliente. Se puede abrir, compartir o descargar como Excel.
        Se calcula con los <strong>cierres vigentes</strong>: los bares sin cerrar no suman venta.</p>
      <div class="card">
        <div class="row2">
          <label class="field"><span>Evento</span><select id="f-evento" required><option value="">Elija un evento…</option></select></label>
          <label class="field"><span>Jornada</span><select id="f-jornada" disabled><option value="">Todas las jornadas</option></select></label>
        </div>
        <div class="field"><span>Pestañas a incluir <button type="button" class="btn-link" id="todas">todas</button> · <button type="button" class="btn-link" id="ninguna">ninguna</button></span>
          <div class="informes-opciones">${OPCIONES.map(([k, t, d]) => `
            <label class="informe-op"><input type="checkbox" value="${k}" checked><span><strong>${esc(t)}</strong><small>${esc(d)}</small></span></label>`).join('')}
          </div>
        </div>
        <button class="btn btn-primary" id="generar" disabled>Generar en Google Drive</button>
        <div id="resultado"></div>
      </div>
      <h2>Informes generados</h2>
      <div class="tabla-wrap" id="lista"><div class="tabla-vacia">Elija un evento para ver sus informes.</div></div>
    </section>`);

  async function cargarEventos() {
    try {
      const evs = await call('eventos.list', { incluirFinalizados: true });
      $('#f-evento').insertAdjacentHTML('beforeend', evs.map(e =>
        `<option value="${esc(e.id)}" ${e.id === eventoInicial ? 'selected' : ''}>${esc(e.nombre)} · ${fmtFecha(e.fecha)}${e.estado === 'FINALIZADO' ? ' (finalizado)' : ''}</option>`).join(''));
    } catch (e) { toast(e.message, 'err'); }
  }

  async function cargarJornadas(sel) {
    const evId = $('#f-evento').value;
    const fj = $('#f-jornada');
    fj.innerHTML = '<option value="">Todas las jornadas</option>';
    fj.disabled = !evId;
    $('#generar').disabled = !evId;
    if (!evId) return;
    try {
      const js = await call('jornadas.list', { evento_id: evId });
      fj.insertAdjacentHTML('beforeend', js.map(j => `<option value="${esc(j.id)}" ${j.id === sel ? 'selected' : ''}>${esc(j.nombre)}${j.actual ? ' (en curso)' : ''}</option>`).join(''));
      fj.disabled = js.length < 2 && !sel;
    } catch { /* solo "todas" */ }
  }

  async function cargarLista() {
    const evId = $('#f-evento').value;
    if (!evId) return;
    try {
      const xs = await call('informes.list', { evento_id: evId });
      $('#lista').innerHTML = xs.length ? `
        <table class="tabla"><thead><tr><th>Informe</th><th>Generó</th><th></th></tr></thead>
        <tbody>${xs.map(x => `<tr>
          <td class="td-main"><strong>${esc(x.titulo)}</strong><small>${esc(String(x.pestanas || '').split(' | ').length)} pestaña(s)</small></td>
          <td data-label="Generó"><small>${esc(x.creado_nombre)} · ${esc(fmtFecha(x.creado_en))}</small></td>
          <td class="acc"><a class="btn btn-sm" href="${esc(x.url)}" target="_blank" rel="noopener">Abrir</a>
            <a class="btn btn-sm" href="${esc(x.xlsx)}" target="_blank" rel="noopener">Excel</a></td></tr>`).join('')}</tbody></table>`
        : '<div class="tabla-vacia">Todavía no se generaron informes de este evento.</div>';
    } catch (e) { $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  $('#f-evento').addEventListener('change', async () => { $('#resultado').innerHTML = ''; await cargarJornadas(''); cargarLista(); });
  $('#todas').addEventListener('click', () => $$('.informe-op input').forEach(i => { i.checked = true; }));
  $('#ninguna').addEventListener('click', () => $$('.informe-op input').forEach(i => { i.checked = false; }));
  $('#generar').addEventListener('click', e => conBoton(e.target, async () => {
    const incluir = $$('.informe-op input:checked').map(i => i.value);
    if (!incluir.length) return toast('Elija al menos una pestaña.', 'warn');
    $('#resultado').innerHTML = '<p class="muted">Generando… puede tardar unos segundos.</p>';
    try {
      const r = await call('informes.generar', { evento_id: $('#f-evento').value, jornada_id: $('#f-jornada').value, incluir });
      $('#resultado').innerHTML = `
        <div class="alert alert-ok informe-ok">
          <strong>Informe listo:</strong> ${esc(r.titulo)} <small>(${r.pestanas.length} pestañas)</small>
          <div class="toolbar" style="margin:.6rem 0 0">
            <a class="btn btn-primary btn-sm" href="${esc(r.url)}" target="_blank" rel="noopener">Abrir en Google Sheets</a>
            <a class="btn btn-sm" href="${esc(r.xlsx)}" target="_blank" rel="noopener">Descargar Excel</a>
          </div>
        </div>`;
      cargarLista();
    } catch (err) {
      $('#resultado').innerHTML = `<p class="alert alert-err">${esc(err.message)}</p>`;
    }
  }));

  cargarEventos().then(() => cargarJornadas(jornadaInicial)).then(cargarLista);
  return {};
}
