// Regalías (cortesías) que da el bar durante el evento. El motivo es obligatorio (también lo exige el servidor).
import { call } from '../api.js';
import { $, esc, render, toast, fmtNum, fmtFecha, modal, conBoton } from '../ui.js';

const MOTIVOS = ['Invitado del organizador', 'Cliente frecuente', 'Reclamo de cliente', 'DJ / artista'];
export const medidaTxt = r => (r.medida === 'TRAGO' ? (Number(r.cantidad) === 1 ? 'trago' : 'tragos') : r.medida === 'BOTELLA' ? (Number(r.cantidad) === 1 ? 'botella' : 'botellas') : '');

/** Lista de regalías. anular = muestra el botón para corregir un error. */
export function listaRegalias(regalias, { conBar = false, anular = false } = {}) {
  return regalias.map(r => `
    <div class="list-item regalia ${r.estado === 'ANULADA' ? 'anulada' : ''}">
      <div>
        <strong>${fmtNum(r.cantidad)} ${medidaTxt(r)} ${esc(r.nombre)}</strong>${conBar ? ` <small style="display:inline">· ${esc(r.bar_nombre)}</small>` : ''}
        <small class="regalia-motivo">Motivo: ${esc(r.motivo)}${r.persona ? ` · Para: ${esc(r.persona)}` : ''}</small>
        <small>${esc(r.registrado_nombre)} · ${esc(fmtFecha(r.registrado_en))}</small>
        ${r.estado === 'ANULADA' ? `<small>Anulada por ${esc(r.anulado_nombre)}: ${esc(r.motivo_anulacion)}</small>` : ''}
      </div>
      ${anular && r.estado === 'ACTIVA' ? `<button class="btn btn-sm" data-anular="${esc(r.id)}">Anular</button>` : ''}
    </div>`).join('');
}

export function vistaRegalias(state, ev, bar) {
  document.getElementById('ctx-label').textContent = `${bar.nombre} · Regalías`;
  const cerrado = bar.estado === 'CERRADO';
  let productos = [];
  render(`
    <section class="page cajera">
      <a class="back-link" href="#/bar/${esc(bar.id)}">‹ ${esc(bar.nombre)}</a>
      <h1>Regalías</h1>
      ${cerrado ? '<p class="alert alert-warn">Este bar está cerrado. Solo puede consultar.</p>' : `
      <form class="card" id="form" novalidate>
        <label class="field"><span>Producto</span><select name="producto_id"><option value="">Elija…</option></select></label>
        <div class="row2">
          <label class="field"><span>Cantidad</span><input name="cantidad" type="number" min="1" step="1" inputmode="numeric" value="1"></label>
          <label class="field" id="medida" hidden><span>Medida</span><select name="medida"><option value="TRAGO">Tragos</option><option value="BOTELLA">Botellas completas</option></select></label>
        </div>
        <div class="field"><span>Motivo (obligatorio)</span>
          <div class="chips-motivo">${MOTIVOS.map(m => `<button type="button" class="chip chip-sm" data-motivo="${esc(m)}">${esc(m)}</button>`).join('')}</div>
          <input name="motivo" maxlength="300" placeholder="¿Por qué se da la regalía?" aria-label="Motivo"></div>
        <label class="field"><span>¿Para quién? (opcional)</span><input name="persona" maxlength="60"></label>
        <p class="alert alert-err" id="err" hidden></p>
        <button class="btn btn-primary btn-ancho" type="submit">Registrar regalía</button>
      </form>`}
      <h2>Registradas en esta jornada</h2>
      <div class="list" id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  const form = $('#form');
  const verMedida = () => { $('#medida').hidden = productos.find(p => p.id === form.producto_id.value)?.tipo !== 'BOTELLA'; };

  async function cargar() {
    try {
      const r = await call('regalias.listar', { bar_id: bar.id });
      if (!$('#lista')) return;
      $('#lista').innerHTML = listaRegalias(r.regalias, { anular: !cerrado }) || '<div class="tabla-vacia">Todavía no se han dado regalías.</div>';
      if (form && JSON.stringify(r.productos) !== JSON.stringify(productos)) {
        productos = r.productos;
        const sel = form.producto_id.value;
        form.producto_id.innerHTML = '<option value="">Elija…</option>' + productos.map(p => `<option value="${esc(p.id)}">${esc(p.nombre)}</option>`).join('');
        form.producto_id.value = productos.some(p => p.id === sel) ? sel : '';
        verMedida();
      }
    } catch (e) { if ($('#lista')) $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`; }
  }

  if (form) {
    const error = (msg, campo) => { $('#err').textContent = msg; $('#err').hidden = !msg; campo?.focus(); };
    form.producto_id.addEventListener('change', verMedida);
    form.addEventListener('click', e => {
      const b = e.target.closest('[data-motivo]');
      if (b) { form.motivo.value = b.dataset.motivo; error(''); }
    });
    form.addEventListener('submit', async e => {
      e.preventDefault();
      if (!form.producto_id.value) return error('Elija el producto.', form.producto_id);
      if (!(Number.isInteger(Number(form.cantidad.value)) && Number(form.cantidad.value) > 0)) return error('Indique la cantidad.', form.cantidad);
      if (form.motivo.value.trim().length < 3) return error('Escriba el motivo de la regalía. Es obligatorio.', form.motivo);
      error('');
      await conBoton($('[type=submit]', form), async () => {
        try {
          await call('regalias.crear', {
            bar_id: bar.id, producto_id: form.producto_id.value, cantidad: Number(form.cantidad.value), medida: form.medida.value, motivo: form.motivo.value, persona: form.persona.value
          });
          toast('Regalía registrada', 'ok');
          form.reset(); verMedida();
          await cargar();
        } catch (err) { error(err.message); }
      });
    });
    $('#lista').addEventListener('click', e => {
      const b = e.target.closest('[data-anular]');
      if (!b) return;
      modal({
        titulo: 'Anular regalía',
        html: '<p>Úselo solo si se registró por error. Queda en el historial como anulada.</p><label class="field"><span>¿Por qué se anula?</span><input name="motivo" required minlength="3" maxlength="300"></label>',
        submit: 'Anular', peligro: true,
        async onSubmit(d) { await call('regalias.anular', { id: b.dataset.anular, motivo: d.motivo }); toast('Regalía anulada', 'ok'); cargar(); }
      });
    });
  }
  cargar();
  return { conservar: !cerrado, refresh: c => { if (c.includes(ev.id)) cargar(); } };
}
