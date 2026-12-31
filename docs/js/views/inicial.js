// Inventario inicial de una jornada (la actual si no se indica): contar el depósito, corregir y arrancar. Admin general o del evento.
import { call } from '../api.js';
import { $, $$, esc, render, toast, fmtNum, fmtFrac, fmtCant, cantHtml, campoCant, campoDe, ponerCant, fmtFecha, modal, isModalOpen, borrador, conBoton } from '../ui.js';
import { formProducto } from './productos.js';
import { reiniciarInventario } from './deposito.js';

export function vistaInicial(state, eventoId, jornadaId = '') {
  document.getElementById('ctx-label').textContent = 'Inventario inicial';
  const gestiona = state.me.esAdmin || !!state.me.eventos.find(e => e.id === eventoId)?.gestiona;
  let clave = '';
  let d = null;
  let contando = false;
  const nuevos = new Set(); // agregados desde esta pantalla: se muestran de primeros
  render('<section class="page" id="pg"><div class="tabla-vacia">Cargando…</div></section>');
  const pg = $('#pg');
  const volver = `<a class="back-link" href="#/${state.me.esAdmin ? 'eventos' : 'evento'}/${esc(eventoId)}">‹ Evento</a>`;

  async function cargar() {
    try {
      d = await call('inicial.get', { evento_id: eventoId, jornada_id: jornadaId });
      if (!pg.isConnected) return;
      clave = `inicial_${d.jornada.id}`;
      contando = gestiona && !d.bloqueo && (!d.confirmado || contando);
      contando ? pintarConteo() : pintarBalance();
    } catch (e) { pg.innerHTML = `${volver}<div class="card narrow"><p class="alert alert-err">${esc(e.message)}</p></div>`; }
  }

  const detalle = p => (p.tipo === 'BOTELLA' ? `${esc(p.presentacion || '')} · botellas cerradas` : esc(p.unidad || ''));

  /* ---------- Contar ---------- */
  function pintarConteo() {
    // Lo escrito se conserva solo si la app sigue diciendo la misma cantidad que cuando se contó
    const b = borrador.get(clave) || {};
    const valor = p => (b[p.id] && b[p.id].sistema === p.cantidad ? b[p.id].valor : p.cantidad);
    pg.innerHTML = `${volver}
      <h1>Inventario inicial</h1>
      <p class="muted" style="margin-top:0">${esc(d.evento.nombre)} · <strong>${esc(d.jornada.nombre)}</strong> · Escriba lo que <strong>realmente hay</strong> en el depósito. Si algo no coincide, la app registra la diferencia sola.</p>
      ${d.confirmado ? `<p class="alert alert-warn">Está corrigiendo el inventario que confirmó ${esc(d.confirmado.nombre)} (${esc(fmtFecha(d.confirmado.en))}).</p>` : ''}
      <div class="toolbar"><div class="grow">${d.productos.length ? '<input type="search" id="q" placeholder="Buscar producto" aria-label="Buscar producto">' : ''}</div>
        ${d.productos.length ? '<button class="btn" id="ceros">Empezar en 0</button>' : ''}
        <button class="btn btn-primary" id="agregar">+ Agregar producto</button></div>
      ${d.productos.length ? `
      <div class="tabla-wrap"><table class="tabla">
        <thead><tr><th>Producto</th><th class="num">La app dice</th><th class="num">Hay en realidad</th><th class="num">Diferencia</th></tr></thead>
        <tbody>${[...d.productos].sort((a, b) => nuevos.has(b.id) - nuevos.has(a.id)).map(p => `
          <tr data-id="${esc(p.id)}" data-q="${esc(p.nombre.toLowerCase())}">
            <td class="td-main"><strong>${esc(p.nombre)}</strong>${nuevos.has(p.id) ? ' <span class="badge badge-info">Nuevo</span>' : ''}<small>${detalle(p)}${p.abiertas.length ? ` · además abiertas: ${p.abiertas.map(fmtFrac).join(', ')}` : ''}</small></td>
            <td class="num" data-label="La app dice">${cantHtml(p.cantidad, p.unidades_por_caja)}</td>
            <td class="num" data-label="Hay en realidad">${campoCant({ upc: p.unidades_por_caja, valor: valor(p), nombre: p.nombre, clase: 'cant' })}</td>
            <td class="num" data-label="Diferencia" data-dif></td>
          </tr>`).join('')}</tbody>
      </table></div>
      <p class="muted">Ponga 0 si no hay. ${state.me.esAdmin ? 'Las botellas abiertas se corrigen en <a href="#/deposito">Depósito</a>. Los productos se editan en <a href="#/productos">Productos</a>.'
        : 'Si hay que corregir una botella abierta o un producto que ya existe, avise al administrador general.'}</p>
      <div class="sticky-foot"><span id="pie"></span>
        <span>${d.confirmado ? '<button class="btn" id="cancelar">Cancelar</button> ' : ''}<button class="btn btn-primary" id="arrancar">Arrancar con este inventario</button></span></div>`
        : '<div class="tabla-vacia">Todavía no hay productos en el catálogo.</div>'}`;
    if (d.productos.length) recalcular();
  }

  const leer = () => $$('tr[data-id]', pg).map(tr => {
    const p = d.productos.find(x => x.id === tr.dataset.id);
    const texto = $('.cant', tr).value;
    const n = Number(texto);
    return { tr, p, texto, n, ok: texto !== '' && Number.isInteger(n) && n >= 0 };
  });

  function recalcular() {
    const f = leer();
    f.forEach(({ tr, p, n, ok }) => {
      const dif = n - p.cantidad;
      const c = $('[data-dif]', tr);
      c.innerHTML = !ok ? 'Revise' : dif ? `${dif > 0 ? '+' : '−'}${cantHtml(Math.abs(dif), p.unidades_por_caja)}` : '—';
      c.className = `num ${!ok || dif < 0 ? 'neg' : dif > 0 ? 'pos' : ''}`;
      $('.cant', tr).classList.toggle('invalido', !ok);
    });
    const malos = f.filter(x => !x.ok).length;
    const cambios = f.filter(x => x.ok && x.n !== x.p.cantidad).length;
    $('#pie').textContent = malos ? `${malos} por revisar` : cambios ? `${cambios} con diferencia` : 'Todo coincide';
    $('#arrancar').disabled = !!malos;
  }

  const guardarBorrador = () => borrador.set(clave, Object.fromEntries(leer().filter(x => x.texto !== String(x.p.cantidad)).map(x => [x.p.id, { sistema: x.p.cantidad, valor: x.texto }])));

  pg.addEventListener('focusin', e => { if (e.target.matches('.cant, [data-cu]')) e.target.select(); });

  pg.addEventListener('input', e => {
    if (e.target.id === 'q') {
      const q = e.target.value.trim().toLowerCase();
      $$('tr[data-id]', pg).forEach(tr => { tr.hidden = !!q && !tr.dataset.q.includes(q); });
      return;
    }
    if (!campoDe(e.target).classList.contains('cant')) return;
    recalcular();
    guardarBorrador();
  });

  pg.addEventListener('click', e => {
    if (e.target.id === 'corregir') { contando = true; pintarConteo(); }
    if (e.target.id === 'cancelar') { contando = false; borrador.del(clave); pintarBalance(); }
    if (e.target.id === 'reiniciar') conBoton(e.target, () => reiniciarInventario(() => { borrador.del(clave); cargar(); }));
    if (e.target.id === 'ceros') {
      $$('.cant', pg).forEach(i => ponerCant(i, 0));
      recalcular();
      guardarBorrador();
      toast('Todo en 0. Escriba lo que sí hay; se guarda al tocar "Arrancar".', 'ok', 5000);
    }
    if (e.target.id === 'agregar') {
      formProducto(null, d.productos, (p, cantidad) => {
        if (p.tipo === 'SERVICIO') return toast(`"${p.nombre}" no lleva inventario: no aparece en este conteo.`, 'ok', 6000);
        nuevos.add(p.id);
        borrador.set(clave, { ...borrador.get(clave), [p.id]: { sistema: 0, valor: String(cantidad) } });
        cargar();
      }, { conCantidad: true, varios: true, eventoId: state.me.esAdmin ? '' : eventoId });
    }
    if (e.target.id !== 'arrancar') return;
    const f = leer();
    const cambios = f.filter(x => x.n !== x.p.cantidad);
    modal({
      titulo: 'Arrancar con este inventario',
      html: `
        ${cambios.length ? `<p>Se corrige el depósito en ${cambios.length} producto(s):</p>
          <ul class="resumen-lista">${cambios.map(x => `<li><span>${esc(x.p.nombre)}</span><strong>${fmtNum(x.p.cantidad)} → ${fmtCant(x.n, x.p.unidades_por_caja)}</strong></li>`).join('')}</ul>`
          : '<p>Lo contado coincide con la app. No hay nada que corregir.</p>'}
        <p class="muted">Queda registrado con su nombre. Puede corregirlo mientras no entregue producto a los bares.</p>
        <label class="field"><span>Nota (opcional)</span><input name="nota" maxlength="200"></label>`,
      submit: 'Arrancar',
      async onSubmit(x) {
        await call('inicial.confirmar', { evento_id: eventoId, jornada_id: d.jornada.id, nota: x.nota, items: f.map(i => ({ producto_id: i.p.id, sistema: i.p.cantidad, cantidad: i.n })) });
        borrador.del(clave);
        contando = false;
        toast('Inventario inicial confirmado', 'ok');
        await cargar();
      }
    });
  });

  /* ---------- Cómo va: arrancó, entró, consumido, queda ---------- */
  function pintarBalance() {
    const otros = d.balance.some(p => p.otros);
    const fin = d.jornada.cerrada;
    pg.innerHTML = `${volver}
      <div class="page-head"><div><h1>Inventario inicial</h1>
        <p class="muted">${esc(d.evento.nombre)} · <strong>${esc(d.jornada.nombre)}</strong> · ${d.confirmado ? `Confirmado por <strong>${esc(d.confirmado.nombre)}</strong> · ${esc(fmtFecha(d.confirmado.en))}` : 'No se confirmó un conteo: se toma lo que había en el depósito al abrir la jornada.'}</p></div>
        <span>${gestiona && d.confirmado && !d.jornada.cerrada ? `<a class="btn btn-primary" href="#/${state.me.esAdmin ? 'eventos' : 'evento'}/${esc(eventoId)}">Repartir a los bares</a> ` : ''}${state.me.esAdmin && !d.jornada.cerrada ? '<button class="btn" id="reiniciar">Poner todo en 0</button> ' : ''}${d.bloqueo || !gestiona ? '' : '<button class="btn" id="corregir">Corregir</button>'}</span></div>
      ${d.bloqueo && gestiona ? `<p class="hint">${esc(d.bloqueo)}</p>` : ''}
      <div class="tabla-wrap">${d.balance.length ? `<table class="tabla">
        <thead><tr><th>Producto</th><th class="num">Arrancó con</th><th class="num">Entró</th><th class="num">Consumido</th><th class="num">En bares</th>${otros ? '<th class="num">Otros</th>' : ''}<th class="num">${fin ? 'Quedó' : 'En depósito'}</th></tr></thead>
        <tbody>${d.balance.map(p => `<tr>
          <td class="td-main"><strong>${esc(p.nombre)}</strong><small>${p.tipo === 'BOTELLA' ? `${esc(p.presentacion || '')} · botellas` : esc(p.unidad || '')}</small></td>
          <td class="num" data-label="Arrancó con"><strong>${cantHtml(p.inicial, p.unidades_por_caja)}</strong></td>
          <td class="num" data-label="Entró">${cantHtml(p.entradas, p.unidades_por_caja)}</td>
          <td class="num" data-label="Consumido">${cantHtml(p.consumido, p.unidades_por_caja)}</td>
          <td class="num" data-label="En bares">${cantHtml(p.en_bares, p.unidades_por_caja)}</td>
          ${otros ? `<td class="num" data-label="Otros">${cantHtml(p.otros, p.unidades_por_caja)}</td>` : ''}
          <td class="num" data-label="${fin ? 'Quedó' : 'En depósito'}"><strong>${cantHtml(p.final, p.unidades_por_caja)}</strong></td></tr>`).join('')}</tbody></table>` : '<div class="tabla-vacia">El depósito estaba vacío.</div>'}</div>
      <p class="muted">Consumido = vendido, regalías y merma de los bares ya cerrados.${otros ? ' Otros = ajustes del depósito y movimientos de otros eventos.' : ''}</p>`;
  }

  cargar();
  return {
    conservar: true,
    refresh: c => {
      if (!d || isModalOpen() || !(c.includes(eventoId) || c.includes('global'))) return;
      if (contando && pg.contains(document.activeElement) && document.activeElement.matches('input')) return;
      cargar();
    }
  };
}
