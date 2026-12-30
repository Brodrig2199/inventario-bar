// Depósito: stock actual (incluye botellas abiertas), entradas, ajustes e historial.
// El admin general puede modificar; el admin de evento solo consulta.
import { call } from '../api.js';
import { $, esc, render, toast, fmtNum, fmtFrac, fmtFecha, fmtMoney, fmtCajas, fmtCant, cantHtml, campoCant, modal, isModalOpen, fraccionPicker, conBoton } from '../ui.js';

const TIPO_MOV = {
  INICIAL: 'Inventario inicial', ENTRADA: 'Compra', AJUSTE: 'Ajuste', ASIGNACION: 'Asignación',
  REPOSICION: 'Reposición', DEVOLUCION: 'Devolución', REVERSO: 'Reverso'
};
const MOTIVOS = ['Conteo físico', 'Rotura', 'Producto vencido', 'Error de registro', 'Botella encontrada', 'Consumo interno'];

/** Pone todo el inventario en 0 (solo admin general), con aviso de qué se afecta. */
export async function reiniciarInventario(alTerminar) {
  let r;
  try { r = await call('deposito.reiniciar', { previo: true }); } catch (e) { return toast(e.message, 'err'); }
  modal({
    titulo: 'Poner todo el inventario en 0', peligro: true, submit: 'Poner todo en 0',
    html: `
      <p>${r.productos ? `El depósito queda en <strong>0</strong>: se vacían <strong>${r.productos}</strong> producto(s), incluidas las botellas abiertas.` : 'El depósito ya está en 0.'}
        Sus productos, precios y eventos no se borran, y el historial se conserva.</p>
      ${r.bares.length ? `<p class="alert alert-warn">Hay producto entregado en: <strong>${r.bares.map(b => `${esc(b.bar)} (${esc(b.evento)})`).join(', ')}</strong>.</p>
        <label class="switch"><input type="checkbox" name="vaciar_bares"><span>Poner también esos bares en 0</span></label>
        <p class="hint">Márquelo si quiere arrancar de cero en todo. Si no, esos bares siguen con lo que tienen. Sus regalías de la jornada se anulan.</p>` : ''}
      <p class="muted">No se puede deshacer: para recuperar las cantidades hay que contarlas otra vez.</p>
      <label class="field"><span>Nota (opcional)</span><input name="motivo" maxlength="200"></label>`,
    async onSubmit(x) {
      await call('deposito.reiniciar', { vaciar_bares: !!x.vaciar_bares, motivo: x.motivo });
      toast('Inventario en 0. Ya puede poner el inventario inicial.', 'ok', 6000);
      alTerminar();
    }
  });
}

export function vistaDeposito(state) {
  const editable = state.me.esAdmin;
  document.getElementById('ctx-label').textContent = 'Depósito';
  const v = { productos: [], q: '', tipo: '' };

  render(`
    <section class="page">
      <a class="back-link" href="${editable ? '#/admin' : '#/inicio'}">‹ Volver</a>
      <div class="page-head">
        <div>
          <h1>Depósito</h1>
          <p class="muted" id="actualizado"></p>
        </div>
        ${editable ? `<div class="toolbar" style="margin:0">
          <button class="btn" id="reiniciar">Poner todo en 0</button>
          <button class="btn" id="historial">Historial</button>
          <button class="btn btn-primary" id="entrada">+ Registrar entrada</button>
        </div>` : '<span class="badge badge-info">Solo consulta</span>'}
      </div>
      <div class="stats" id="stats"></div>
      <div class="toolbar">
        <div class="grow"><input type="search" id="q" placeholder="Buscar producto" aria-label="Buscar"></div>
        <select id="tipo" aria-label="Tipo" style="width:auto">
          <option value="">Todos</option><option value="UNIDAD">Por unidad</option><option value="BOTELLA">Por botella</option>
        </select>
      </div>
      <div class="tabla-wrap" id="lista"><div class="tabla-vacia">Cargando…</div></div>
    </section>`);

  async function cargar() {
    try {
      const r = await call('deposito.stock');
      v.productos = r.productos;
      v.valor = r.valor_costo;
      $('#actualizado').textContent = `Actualizado ${fmtFecha(r.serverTime)}`;
      pintar();
    } catch (e) {
      $('#lista').innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
    }
  }

  function pintar() {
    const ps = v.productos;
    const abiertas = ps.reduce((s, p) => s + p.abiertas.length, 0);
    const sinStock = ps.filter(p => p.activo && p.total <= 0).length;
    $('#stats').innerHTML = `
      <div class="stat"><strong>${ps.length}</strong><small>Productos</small></div>
      <div class="stat"><strong>${fmtNum(ps.filter(p => p.tipo === 'BOTELLA').reduce((s, p) => s + p.cantidad, 0))}</strong><small>Botellas cerradas</small></div>
      <div class="stat"><strong>${abiertas}</strong><small>Botellas abiertas</small></div>
      <div class="stat"><strong class="${sinStock ? 'neg' : ''}">${sinStock}</strong><small>Sin stock</small></div>
      ${v.valor !== undefined && v.valor !== null ? `<div class="stat"><strong>${fmtMoney(v.valor)}</strong><small>Valor al costo</small></div>` : ''}`;

    const q = v.q.trim().toLowerCase();
    const lista = ps.filter(p => (!v.tipo || p.tipo === v.tipo) && (!q || `${p.nombre} ${p.categoria}`.toLowerCase().includes(q)));
    if (!lista.length) {
      $('#lista').innerHTML = `<div class="tabla-vacia">${ps.length ? 'Ningún producto coincide.' : 'No hay productos. Créelos en Productos.'}</div>`;
      return;
    }
    $('#lista').innerHTML = `
      <table class="tabla">
        <thead><tr><th>Producto</th><th class="num">Cerradas / unidades</th><th>Abiertas</th><th class="num">Total</th>${v.valor !== undefined ? '<th class="num">Valor al costo</th>' : ''}${editable ? '<th></th>' : ''}</tr></thead>
        <tbody>
          ${lista.map(p => `
            <tr class="${p.activo ? '' : 'inactivo'}">
              <td class="td-main"><strong>${esc(p.nombre)}</strong>
                <small>${p.tipo === 'BOTELLA' ? `${esc(p.presentacion)} · ${fmtNum(p.tragos_por_botella)} tragos` : esc(p.unidad)}${p.unidades_por_caja > 1 ? ` · caja de ${p.unidades_por_caja}` : ''}${p.activo ? '' : ' · desactivado'}</small></td>
              <td class="num ${p.cantidad <= 0 ? 'neg' : ''}" data-label="${p.tipo === 'BOTELLA' ? 'Cerradas' : 'Unidades'}">${fmtNum(p.cantidad)}${fmtCajas(p.cantidad, p.unidades_por_caja) ? `<small>${fmtCajas(p.cantidad, p.unidades_por_caja)}</small>` : ''}</td>
              <td data-label="Abiertas">${p.tipo !== 'BOTELLA' ? '<span class="muted">—</span>'
                : p.abiertas.length
                  ? p.abiertas.map(b => editable
                      ? `<button class="chip chip-sm" data-abierta="${esc(b.id)}" data-prod="${esc(p.id)}" title="Abierta el ${esc(fmtFecha(b.fecha))}">${fmtFrac(b.fraccion)}</button>`
                      : `<span class="chip chip-sm">${fmtFrac(b.fraccion)}</span>`).join(' ')
                  : '<span class="muted">ninguna</span>'}</td>
              <td class="num" data-label="Total">${p.tipo === 'BOTELLA' ? `<strong>${fmtNum(p.total)}</strong> <small>botellas</small>` : `<strong>${fmtNum(p.total)}</strong>`}</td>
              ${v.valor !== undefined ? `<td class="num" data-label="Valor al costo">${p.valor_costo === null ? '<span class="muted">sin costo</span>' : fmtMoney(p.valor_costo)}${p.costo_unitario !== null ? `<small>${fmtMoney(p.costo_unitario)} c/u</small>` : ''}</td>` : ''}
              ${editable ? `<td class="acc">
                <button class="btn btn-sm" data-ajuste="${esc(p.id)}">Ajustar</button>
                <button class="btn btn-sm" data-hist="${esc(p.id)}">Historial</button>
              </td>` : ''}
            </tr>`).join('')}
        </tbody>
      </table>`;
  }

  $('#q').addEventListener('input', e => { v.q = e.target.value; pintar(); });
  $('#tipo').addEventListener('change', e => { v.tipo = e.target.value; pintar(); });
  if (editable) {
    $('#entrada').addEventListener('click', () => formEntrada(v.productos, cargar));
    $('#reiniciar').addEventListener('click', e => conBoton(e.currentTarget, () => reiniciarInventario(cargar)));
    $('#historial').addEventListener('click', () => verHistorial(null));
    $('#lista').addEventListener('click', e => {
      const aj = e.target.closest('[data-ajuste]');
      const hi = e.target.closest('[data-hist]');
      const ab = e.target.closest('[data-abierta]');
      const prod = id => v.productos.find(p => p.id === id);
      if (aj) formAjuste(prod(aj.dataset.ajuste), cargar);
      if (hi) verHistorial(prod(hi.dataset.hist));
      if (ab) {
        const p = prod(ab.dataset.prod);
        formAbierta(p, p.abiertas.find(b => b.id === ab.dataset.abierta), cargar);
      }
    });
  }

  cargar();
  return { refresh: c => { if (c.includes('global') && !isModalOpen()) cargar(); } };
}

/* ---------- Entrada (compra o inventario inicial) ---------- */
function formEntrada(productos, alGuardar) {
  const activos = productos.filter(p => p.activo);
  const porId = Object.fromEntries(activos.map(p => [p.id, p]));
  const opciones = `<option value="">Producto…</option>` + activos.map(p =>
    `<option value="${esc(p.id)}">${esc(p.nombre)}${p.tipo === 'BOTELLA' ? ` (${esc(p.presentacion)})` : ` (${esc(p.unidad)})`}${p.unidades_por_caja > 1 ? ` · caja de ${p.unidades_por_caja}` : ''}</option>`).join('');
  const linea = () => `
    <div class="linea linea-entrada">
      <select name="producto_id" required aria-label="Producto">${opciones}</select>
      <input data-k="cajas" type="number" min="0" step="1" inputmode="numeric" placeholder="Cajas" aria-label="Cajas">
      <input data-k="unidades" type="number" min="0" step="1" inputmode="numeric" placeholder="Unid." aria-label="Unidades sueltas">
      <input data-k="costo_caja" type="number" min="0" step="0.01" inputmode="decimal" placeholder="Costo caja" aria-label="Costo por caja (opcional)">
      <button type="button" class="quitar" aria-label="Quitar línea">×</button>
      <small class="linea-total" data-total></small>
    </div>`;

  modal({
    titulo: 'Registrar entrada al depósito',
    ancho: 'ancho',
    html: `
      <div class="seg">
        <label><input type="radio" name="tipo" value="ENTRADA" checked>Compra</label>
        <label><input type="radio" name="tipo" value="INICIAL">Inventario inicial</label>
      </div>
      <div class="lineas" id="lineas">${linea()}</div>
      <button type="button" class="btn btn-sm" id="mas">+ Agregar producto</button>
      <label class="field" style="margin-top:1rem"><span>Nota (proveedor, factura…)</span><input name="nota" maxlength="200"></label>
      <p class="hint">Cantidad = cajas × unidades por caja + unidades sueltas. El <strong>costo por caja</strong> es opcional: si lo pone, actualiza el costo del producto.
        Las botellas se registran cerradas; para una ya abierta use <strong>Ajustar → Agregar botella abierta</strong>.</p>`,
    submit: 'Registrar entrada',
    onOpen(form) {
      const cont = $('#lineas', form);
      $('#mas', form).addEventListener('click', () => {
        cont.insertAdjacentHTML('beforeend', linea());
        cont.lastElementChild.querySelector('select').focus();
      });
      cont.addEventListener('click', e => {
        if (e.target.closest('.quitar') && cont.children.length > 1) e.target.closest('.linea').remove();
      });
      const total = l => {
        const p = porId[l.querySelector('select').value];
        const cj = Number(l.querySelector('[data-k=cajas]').value) || 0;
        const u = Number(l.querySelector('[data-k=unidades]').value) || 0;
        const upc = p ? p.unidades_por_caja : 1;
        l.querySelector('[data-total]').textContent = p && (cj || u) ? `= ${fmtNum(cj * upc + u)} ${p.tipo === 'BOTELLA' ? 'botellas' : p.unidad + 's'}` : '';
        const cc = l.querySelector('[data-k=costo_caja]');
        cc.placeholder = p && p.costo_caja !== undefined && p.costo_caja !== '' ? `Costo caja (${fmtMoney(p.costo_caja)})` : 'Costo caja';
        l.querySelector('[data-k=cajas]').disabled = !!p && upc <= 1;
      };
      cont.addEventListener('input', e => total(e.target.closest('.linea')));
      cont.addEventListener('change', e => total(e.target.closest('.linea')));
    },
    async onSubmit(datos, form) {
      const items = [...form.querySelectorAll('.linea')].map(l => ({
        producto_id: l.querySelector('select').value,
        cajas: l.querySelector('[data-k=cajas]').value,
        unidades: l.querySelector('[data-k=unidades]').value,
        costo_caja: l.querySelector('[data-k=costo_caja]').value
      }));
      const r = await call('deposito.entrada', { tipo: datos.tipo, nota: datos.nota, items });
      toast(`Entrada registrada (${r.movimientos} producto${r.movimientos === 1 ? '' : 's'})`, 'ok');
      alGuardar();
    }
  });
}

/* ---------- Ajuste de un producto ---------- */
function formAjuste(p, alGuardar) {
  const esBotella = p.tipo === 'BOTELLA';
  modal({
    titulo: `Ajustar: ${p.nombre}`,
    html: `
      <p class="hint">Disponible: <strong>${fmtCant(p.cantidad, p.unidades_por_caja)}</strong> ${esBotella ? 'botellas cerradas' : esc(p.unidad)}${esBotella && p.abiertas.length ? ` + ${p.abiertas.length} abierta(s)` : ''}.
        Todo ajuste queda registrado con su motivo.</p>
      ${esBotella ? `
        <div class="seg">
          <label><input type="radio" name="modo" value="cantidad" checked>Botellas cerradas</label>
          <label><input type="radio" name="modo" value="abierta_nueva">Agregar botella abierta</label>
        </div>` : '<input type="hidden" name="modo" value="cantidad">'}
      <div data-modo="cantidad">
        <div class="seg">
          <label><input type="radio" name="sentido" value="1" checked>Sumar</label>
          <label><input type="radio" name="sentido" value="-1">Restar</label>
        </div>
        <div class="field"><span>Cantidad${p.unidades_por_caja > 1 ? ` (caja de ${p.unidades_por_caja})` : ''}</span>${campoCant({ upc: p.unidades_por_caja, nombre: p.nombre, attrs: 'name="cantidad"' })}</div>
      </div>
      ${esBotella ? `<div data-modo="abierta_nueva" hidden>
        <div class="field"><span>¿Cuánto le queda a la botella?</span>${fraccionPicker('fraccion')}</div>
      </div>` : ''}
      <label class="field"><span>Motivo</span><input name="motivo" list="motivos" required maxlength="200" placeholder="Ej. Conteo físico, rotura…">
        <datalist id="motivos">${MOTIVOS.map(m => `<option value="${esc(m)}">`).join('')}</datalist></label>`,
    submit: 'Registrar ajuste',
    onOpen(form) {
      const aplicar = () => {
        const modo = form.querySelector('[name=modo]:checked')?.value || 'cantidad';
        form.querySelectorAll('[data-modo]').forEach(s => {
          const on = s.dataset.modo === modo;
          s.hidden = !on;
          s.querySelectorAll('input').forEach(i => { i.disabled = !on; });
        });
      };
      form.addEventListener('change', e => { if (e.target.name === 'modo') aplicar(); });
      aplicar();
    },
    async onSubmit(d) {
      const modo = d.modo || 'cantidad';
      const payload = { modo, producto_id: p.id, motivo: d.motivo };
      if (modo === 'cantidad' && !(Number.isInteger(Number(d.cantidad)) && Number(d.cantidad) > 0)) throw new Error('Indique la cantidad en cajas, en unidades o en ambas (números enteros).');
      if (modo === 'cantidad') payload.cantidad = Number(d.cantidad) * Number(d.sentido);
      else payload.fraccion = d.fraccion;
      await call('deposito.ajuste', payload);
      toast('Ajuste registrado', 'ok');
      alGuardar();
    }
  });
}

/* ---------- Botella abierta: corregir fracción o dar de baja ---------- */
function formAbierta(p, b, alGuardar) {
  modal({
    titulo: `${p.nombre} – botella abierta`,
    html: `
      <p class="hint">Le queda <strong>${fmtFrac(b.fraccion)}</strong> (abierta el ${esc(fmtFecha(b.fecha))}).</p>
      <div class="seg">
        <label><input type="radio" name="modo" value="abierta_editar" checked>Corregir lo que queda</label>
        <label><input type="radio" name="modo" value="abierta_baja">Dar de baja</label>
      </div>
      <div data-modo="abierta_editar"><div class="field"><span>Le queda</span>${fraccionPicker('fraccion', b.fraccion)}</div></div>
      <div data-modo="abierta_baja" hidden><p class="alert alert-warn">La botella saldrá del inventario (rota, vacía o perdida).</p></div>
      <label class="field"><span>Motivo</span><input name="motivo" list="motivos2" required maxlength="200">
        <datalist id="motivos2">${MOTIVOS.map(m => `<option value="${esc(m)}">`).join('')}</datalist></label>`,
    submit: 'Registrar ajuste',
    onOpen(form) {
      const aplicar = () => {
        const modo = form.querySelector('[name=modo]:checked').value;
        form.querySelectorAll('[data-modo]').forEach(s => {
          const on = s.dataset.modo === modo;
          s.hidden = !on;
          s.querySelectorAll('input').forEach(i => { i.disabled = !on; });
        });
      };
      form.addEventListener('change', e => { if (e.target.name === 'modo') aplicar(); });
      aplicar();
    },
    async onSubmit(d) {
      await call('deposito.ajuste', { modo: d.modo, botella_id: b.id, fraccion: d.fraccion, motivo: d.motivo });
      toast(d.modo === 'abierta_baja' ? 'Botella dada de baja' : 'Fracción corregida', 'ok');
      alGuardar();
    }
  });
}

/* ---------- Historial de movimientos ---------- */
async function verHistorial(p) {
  const m = modal({
    titulo: p ? `Historial: ${p.nombre}` : 'Historial del depósito',
    ancho: 'ancho',
    html: `<div id="hist"><div class="tabla-vacia">Cargando…</div></div>`,
    cancelar: 'Cerrar'
  });
  try {
    const movs = await call('movimientos.list', { producto_id: p?.id || '', limite: 200 });
    const cont = $('#hist', m.form);
    if (!cont) return;
    if (!movs.length) { cont.innerHTML = '<div class="tabla-vacia">Sin movimientos.</div>'; return; }
    cont.innerHTML = `
      <table class="tabla">
        <thead><tr><th>Fecha</th>${p ? '' : '<th>Producto</th>'}<th>Tipo</th><th class="num">Depósito</th><th>Detalle</th><th>Usuario</th></tr></thead>
        <tbody>${movs.map(x => {
          const cant = Number(x.cantidad);
          const detalle = [
            x.origen_nombre && x.destino_nombre ? `${esc(x.origen_nombre)} → ${esc(x.destino_nombre)}` : '',
            x.botella_abierta_id ? 'botella abierta' : '',
            x.motivo ? esc(x.motivo) : ''
          ].filter(Boolean).join(' · ');
          return `<tr>
            <td class="td-main">${esc(fmtFecha(x.fecha, { conAnio: true }))}</td>
            ${p ? '' : `<td data-label="Producto">${esc(x.producto_nombre)}</td>`}
            <td data-label="Tipo">${esc(TIPO_MOV[x.tipo] || x.tipo)}</td>
            <td class="num ${cant < 0 ? 'neg' : 'pos'}" data-label="Depósito">${cant > 0 ? '+' : ''}${cantHtml(cant, x.unidades_por_caja)}</td>
            <td data-label="Detalle"><small>${detalle || '—'}</small></td>
            <td data-label="Usuario"><small>${esc(x.usuario_nombre)}</small></td>
          </tr>`;
        }).join('')}</tbody>
      </table>`;
  } catch (e) {
    const cont = $('#hist', m.form);
    if (cont) cont.innerHTML = `<div class="tabla-vacia">${esc(e.message)}</div>`;
  }
}
