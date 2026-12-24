'use strict';
const API = 'https://script.google.com/macros/s/AKfycbwARXtmILNLDFytwq6AjP517XDnRPB7Ol2_3MU6J19jYpl653FmAfXRE2IuCMFtu7nlAA/exec';
const VERSION = 9;
const $ = s => document.querySelector(s);
const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};

/* ---------- Acceso ---------- */
const url = new URL(location.href);
const esIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let TOKEN = url.searchParams.get('t') || LS.get('ro_t', '');
if (url.searchParams.get('t')) LS.set('ro_t', TOKEN);
if (TOKEN && !esIOS && url.searchParams.get('t')) history.replaceState(null, '', location.pathname);
if (TOKEN && esIOS && !url.searchParams.get('t')) history.replaceState(null, '', location.pathname + '?t=' + TOKEN);

/* ---------- Estado ---------- */
let D = LS.get('ro_data', null);
const E = { tab: 'recetas', q: '', cat: '', rec: null, ver: 0, modo: 'completa', escribiendo: false };
let TRAB = LS.get('ro_trab', {});      // id -> { desde, ver, mult, checks:{} }
let COMP = LS.get('ro_comp', {});
let SOLO = LS.get('ro_solo', false);   // Compras: mostrar solo faltantes
let EXTRAS = LS.get('ro_extras', []);   // [{x: texto, on: comprado}] solo en este equipo      // clave -> true (comprado)
const guardarTrab = () => { LS.set('ro_trab', TRAB); contarTrab(); };

/* ---------- Utilidades ---------- */
const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const fmt = s => esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/\*\*/g, '');
const plano = s => String(s).replace(/\*\*/g, '');
const limpiarG = s => plano(s).replace(/^[\s\-–•]+/, '').replace(/[:：]\s*$/, '').trim();
function aviso(t, ms) {
  const a = $('#aviso'); a.textContent = t; a.classList.add('on');
  clearTimeout(aviso._t); aviso._t = setTimeout(() => a.classList.remove('on'), ms || 2200);
}
function ocupado(on, tx) {
  $('#cargando').classList.toggle('on', !!on);
  document.body.classList.toggle('ocupado', !!on);
  if (tx) $('#cargandoTx').textContent = tx;
}
function mini(on) { $('#mini').classList.toggle('on', !!on); document.body.classList.toggle('ocupado', !!on && !D); }
const FIRMA = '<div class="firma"><svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke-width="6" stroke-linecap="round"><path d="M20 6 A14 14 0 0 1 32.1 27" stroke="#E8862A"/><path d="M32.1 27 A14 14 0 0 1 7.9 27" stroke="#B48AD6"/><path d="M7.9 27 A14 14 0 0 1 20 6" stroke="#8DC46A"/></g></svg>Recetas de Oswald · @verneto</div>';

/* ---------- Ingredientes ---------- */
const RE_ING = /ingredient|composici[oó]n|lo que (vas a )?necesit/i;
const RE_FIN = /prepar|paso|procedim|elabora|modo de|instrucc|consej|benefic|conservaci|almacen|tiempo|presentaci|truco|emplat|secreto|resultado|c[oó]mo |dosis|posolog|acci[oó]n terap|indicacion|sugerenc|resumen|equipamiento|compras|toque|idea|variante|montaje|etapa|fase|proceso|t[eé]cnica|servicio|ritual/i;

const RE_SEC = /^(alimentos|componentes)$/i;
const esEstructurada = b => b.some(x => x.t === 'h' && RE_SEC.test(plano(x.x).trim()));
function metaDe(b) {
  const m = {};
  b.slice(0, 8).forEach((x, i) => {
    const k = plano(x.x || '').match(/^\s*(tiempo estimado|rinde|categor[ií]a)\s*:\s*(.+)$/i);
    if (x.t === 'p' && k) { m[norm(k[1]).slice(0, 4)] = k[2].trim(); (m._idx = m._idx || new Set()).add(i); }
  });
  return m;
}
function preliminaresDe(b) {
  const out = []; let st = 0;
  b.forEach(x => {
    if (x.t === 'h') { if (/^preliminares$/i.test(plano(x.x).trim())) { st = 1; return; } if (x.l <= 3) st = 0; return; }
    if (st && x.t === 'li') out.push(x.x);
  });
  return out;
}
function ingredientes(r, vi) {
  const b = r.versiones[vi].b, out = [], idx = new Set(), visto = new Set();
  if (esEstructurada(b)) {
    let st = 0;
    b.forEach((x, i) => {
      if (x.t === 'h') {
        const t = plano(x.x).trim();
        if (RE_SEC.test(t)) { st = 1; return; }
        if (x.l <= 3) { st = 0; return; }
        if (st) { out.push({ g: limpiarG(t) }); idx.add(i); }
        return;
      }
      if (st && x.t === 'li') { out.push({ x: x.x, i }); idx.add(i); }
    });
    return { items: out.filter((x, k) => !x.g || (out[k + 1] && !out[k + 1].g)), idx };
  }
  let st = 0, hay = false;
  const nn = norm(r.nombre).replace(/[^a-z0-9]/g, '');
  const meter = (x, i) => {
    const k = norm(plano(x)).replace(/[^a-z0-9]/g, '');
    if (!k || visto.has(k) || k === nn || /^receta/.test(k)) return;
    if (/ · /.test(x) && out.filter(o => !o.g).length >= 5) return;
    visto.add(k); out.push({ x, i }); idx.add(i);
  };
  b.forEach((x, i) => {
    const enLinea = x.t !== 'h' && plano(x.x).match(/^\s*ingredientes[^:]{0,30}:\s*(.+)$/i);
    if (enLinea) {
      hay = true; st = 0;
      enLinea[1].replace(/\.\s*$/, '').split(/,\s*|;\s*/).forEach(p => { if (p.trim()) meter(p.trim(), i); });
      return;
    }
    if (x.t === 'h') {
      if (RE_ING.test(x.x) && !/compras/i.test(x.x)) { st = 1; hay = true; return; }
      if (RE_FIN.test(x.x)) { st = 0; return; }
      if (st) { out.push({ g: limpiarG(x.x) }); idx.add(i); }
      return;
    }
    const t = x.x.trim();
    if (x.t === 'p' && t.length < 60 && /^\W*ingredientes\b/i.test(plano(t))) { st = 1; hay = true; return; }
    if (!st) return;
    if (x.t === 'p' && t.length < 70 && /:\s*(\*\*)?$/.test(t)) { out.push({ g: limpiarG(t) }); idx.add(i); return; }
    meter(x.x, i);
  });
  if (!hay) {
    for (let i = 0; i < b.length; i++) {
      const x = b[i];
      if (x.t === 'h') { if (RE_FIN.test(x.x)) break; continue; }
      if (x.t === 'li' || (x.t === 'p' && x.x.length < 90)) meter(x.x, i);
    }
  }
  while (out.length && out[out.length - 1].g) out.pop();
  return { items: out.filter((x, k) => !x.g || (out[k + 1] && !out[k + 1].g)), idx };
}

/* ---------- Porciones ---------- */
const FR = { '½': .5, '¼': .25, '¾': .75, '⅓': 1 / 3, '⅔': 2 / 3, '⅛': .125 };
const numTxt = v => { const r = Math.round(v * 100) / 100; return String(r).replace('.', ','); };
function escalar(s, m) {
  if (m === 1) return s;
  return s.replace(/(\d+(?:[.,]\d+)?)?\s?([½¼¾⅓⅔⅛])|(?<![\d.,])(\d+(?:[.,]\d+)?)(?:\s*\/\s*(\d+))?(?!\d|[.,]\d|\s*(?:°|º|%|min|hora|hs?\b|cm|mm|seg))/g,
    (all, ent, fr, n, den) => {
      if (fr) return numTxt(((ent ? parseFloat(ent.replace(',', '.')) : 0) + FR[fr]) * m);
      if (!n) return all;
      let v = parseFloat(n.replace(',', '.'));
      if (den) v = v / parseFloat(den);
      return numTxt(v * m);
    });
}

/* ---------- Datos ---------- */
async function api(params) {
  const q = new URLSearchParams(Object.assign({ t: TOKEN }, params));
  const r = await fetch(API + '?' + q.toString(), { redirect: 'follow' });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Error del servidor');
  return j;
}
async function apiPost(body) {
  const r = await fetch(API, { method: 'POST', body: JSON.stringify(Object.assign({ t: TOKEN }, body)) });
  const j = await r.json();
  if (!j.ok) throw new Error(j.error || 'Error del servidor');
  return j;
}
function indexar() {
  (D.recetas || []).forEach(r => {
    let s = r.nombre + ' ' + r.cat;
    r.versiones.forEach((v, vi) => { s += ' ' + v.nombre + ' ' + ingredientes(r, vi).items.map(x => x.x || x.g).join(' '); });
    r._q = norm(plano(s));
  });
}
async function cargar(forzar) {
  if (!TOKEN) return;
  if (forzar) ocupado(true, 'Leyendo sus documentos de recetas…'); else mini(true);
  try {
    const j = await api({ accion: 'recetas', forzar: forzar ? '1' : '0' });
    D = j; LS.set('ro_data', D); indexar();
    for (const id in TRAB) if (!D.recetas.some(r => r.id === id)) delete TRAB[id];
    guardarTrab();
    if (E.rec) E.rec = D.recetas.find(r => r.id === E.rec.id) || null;
    if (!E.escribiendo) pintar();
    if (forzar) aviso('Recetas actualizadas: ' + D.recetas.length);
  } catch (e) {
    aviso(D ? 'Sin conexión: muestro las recetas guardadas.' : 'No pude cargar las recetas: ' + e.message, 3500);
  } finally { ocupado(false); mini(false); }
}

/* ---------- Pantalla encendida ---------- */
let lock = null;
async function pantalla(on) {
  try {
    if (on && 'wakeLock' in navigator && !lock && document.visibilityState === 'visible') {
      lock = await navigator.wakeLock.request('screen');
      lock.addEventListener('release', () => { lock = null; });
    } else if (!on && lock) { await lock.release(); lock = null; }
  } catch (e) {}
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && E.rec) pantalla(true); });

/* ---------- Vistas ---------- */
function contarTrab() {
  const n = Object.keys(TRAB).length;
  $('#nTrab').innerHTML = n ? '<span class="badge">' + n + '</span>' : '';
}
function irA(tab) {
  E.tab = tab; E.rec = null; salirCaptura(); pantalla(false);
  document.querySelectorAll('nav.abajo button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  pintar(); scrollTo(0, 0);
}
function pintar() {
  contarTrab();
  if (!TOKEN) { $('#vista').innerHTML = '<p class="vacio">Abra la app con su enlace personal para ver sus recetas.</p>'; return; }
  if (!D) { $('#vista').innerHTML = '<p class="vacio">Cargando sus recetas…</p>'; return; }
  if (E.rec) return pintarReceta();
  if (E.tab === 'trabajando') return pintarTrabajando();
  if (E.tab === 'compras') return pintarCompras();
  pintarLista();
}
const claseCat = c => 'cat' + (norm(c).indexOf('botica') === 0 ? ' botica' : '');

function pintarLista() {
  const v = $('#vista');
  if (!v.querySelector('#q')) {
    v.innerHTML = '<input id="q" class="buscar" type="search" placeholder="Buscar por nombre o ingrediente…" autocomplete="off">' +
      '<label class="selcat"><span>Categoría</span><select id="cats"></select></label><ul class="lista" id="lista"></ul><div class="pie-lista" id="pie"></div>';
    $('#q').value = E.q;
    $('#q').addEventListener('input', e => { E.q = e.target.value; pintarResultados(); });
  }
  pintarResultados();
}
function filtradas(conCat) {
  const toks = norm(E.q).split(/[\s,;]+/).filter(t => t.length > 2 || /\d/.test(t));
  return D.recetas.filter(r => (!conCat || !E.cat || r.cat === E.cat) && toks.every(t => r._q.indexOf(t) >= 0));
}
function pintarResultados() {
  const base = filtradas(false), cuenta = {};
  base.forEach(r => cuenta[r.cat] = (cuenta[r.cat] || 0) + 1);
  if (E.cat && !cuenta[E.cat]) E.cat = '';
  const sc = $('#cats');
  sc.innerHTML = '<option value="">Todas las categorías (' + base.length + ')</option>' +
    D.cats.filter(c => cuenta[c]).map(c => '<option value="' + esc(c) + '"' + (E.cat === c ? ' selected' : '') + '>' + esc(c) + ' (' + cuenta[c] + ')</option>').join('');
  sc.value = E.cat || '';
  sc.classList.toggle('on', !!E.cat);
  sc.onchange = () => { E.cat = sc.value; pintarResultados(); };
  const rs = filtradas(true);
  $('#lista').innerHTML = rs.length ? rs.map(r =>
    '<li class="item"><div class="nom" data-id="' + r.id + '">' + esc(r.nombre) +
    '<small>' + esc(r.cat) + (metaDe(r.versiones[0].b).tiem ? ' · ⏱ ' + esc(metaDe(r.versiones[0].b).tiem.replace(/\s*\(.*$/, '')) : '') + (r.versiones.length > 1 ? ' · ' + r.versiones.length + ' versiones' : '') + '</small></div>' +
    '<button class="estrella' + (TRAB[r.id] ? ' on' : '') + '" data-id="' + r.id + '" aria-label="Agregar a Trabajando">★</button></li>').join('')
    : '<li class="vacio">No encontré recetas con esa búsqueda.</li>';
  $('#lista').querySelectorAll('.nom').forEach(n => n.onclick = () => abrir(n.dataset.id));
  $('#lista').querySelectorAll('.estrella').forEach(b => b.onclick = () => { alternarTrab(b.dataset.id); b.classList.toggle('on', !!TRAB[b.dataset.id]); });
  const f = D.actualizado ? new Date(D.actualizado).toLocaleString('es', { dateStyle: 'short', timeStyle: 'short' }) : '';
  $('#pie').innerHTML = D.recetas.length + ' recetas · actualizado ' + esc(f) + '<br><button id="upd">Actualizar recetas ahora</button>' +
    (D.indice ? ' · <a href="' + esc(D.indice) + '" target="_blank" rel="noopener">Editar nombres y categorías</a>' : '') + '<br><small>' + esc(ajustarTam.info || '') + '</small>';
  $('#upd').onclick = () => cargar(true);
}

function alternarTrab(id) {
  if (TRAB[id]) { delete TRAB[id]; aviso('Quitada de Trabajando'); }
  else { TRAB[id] = { desde: Date.now(), ver: 0, mult: 1, checks: {} }; aviso('Agregada a Trabajando'); }
  guardarTrab();
}
function abrir(id) {
  const r = D.recetas.find(x => x.id === id); if (!r) return;
  E.rec = r; const t = TRAB[id];
  E.ver = t ? Math.min(t.ver || 0, r.versiones.length - 1) : 0;
  E.modo = t ? (t.modo || 'ingredientes') : 'completa';
  E.mult = t ? (t.mult || 1) : 1;
  pintar(); scrollTo(0, 0); pantalla(true);
}
const checksDe = r => (TRAB[r.id] ? (TRAB[r.id].checks[E.ver] = TRAB[r.id].checks[E.ver] || {}) : (E.tmp = E.tmp || {}));

function pintarReceta() {
  const r = E.rec, v = r.versiones[E.ver], ing = ingredientes(r, E.ver), t = TRAB[r.id];
  if (t) { t.ver = E.ver; t.modo = E.modo; t.mult = E.mult; LS.set('ro_trab', TRAB); }
  let h = '<button class="volver noCap" id="volver">‹ Volver</button><div><span class="' + claseCat(r.cat) + '">' + esc(r.cat) + '</span></div>' +
    '<div class="titulo">' + esc(r.nombre) + '</div>';
  const md = metaDe(v.b);
  if (md.tiem || md.rind) h += '<div class="meta">' + (md.tiem ? '<span>⏱ Tiempo estimado: ' + esc(md.tiem) + '</span>' : '') + (md.rind ? '<span>🍽 Rinde: ' + esc(md.rind) + '</span>' : '') + '</div>';
  if (r.versiones.length > 1) h += '<div class="vers noCap">' + r.versiones.map((x, i) => '<button class="chip' + (i === E.ver ? ' on' : '') + '" data-v="' + i + '">' + esc(x.nombre || 'Versión ' + (i + 1)) + '</button>').join('') + '</div>';
  else if (v.nombre) h += '<div class="progreso">' + esc(v.nombre) + '</div>';
  if (r.versiones.length > 1) h += '<div class="progreso" style="display:none" id="vcap">' + esc(v.nombre) + '</div>';
  h += '<div class="seg noCap"><button data-m="completa"' + (E.modo === 'completa' ? ' class="on"' : '') + '>Receta completa</button><button data-m="ingredientes"' + (E.modo === 'ingredientes' ? ' class="on"' : '') + '>Solo ingredientes</button></div>';
  h += '<div class="porc noCap">Porciones: ' + [[.5, '½'], [1, '×1'], [2, '×2'], [3, '×3']].map(p => '<button data-mult="' + p[0] + '"' + (E.mult === p[0] ? ' class="on"' : '') + '>' + p[1] + '</button>').join('') + '</div>';
  h += '<div class="acc noCap"><button class="prim" id="bTrab">' + (t ? '★ En Trabajando' : '☆ Trabajar esta receta') + '</button>' +
    '<button id="bCopR">Copiar receta</button><button id="bCopI">Copiar ingredientes</button><button id="bCap">Modo captura</button>' +
    '<a href="' + esc(r.url) + '" target="_blank" rel="noopener">Abrir documento</a></div>';
  if (E.mult !== 1) h += '<div class="progreso">Cantidades ' + (E.mult === .5 ? 'a la mitad' : 'multiplicadas por ' + E.mult) + ' (aproximadas).</div>';
  h += '<div class="receta">';
  if (E.modo === 'ingredientes') {
    const ck = checksDe(r), items = ing.items, n = items.filter(x => !x.g).length, hechos = items.filter((x, k) => !x.g && ck[k]).length;
    if (!n) h += '<p class="vacio">No encontré una lista de ingredientes en esta receta. Vea la receta completa.</p>';
    else {
      h += '<div class="progreso">' + hechos + ' de ' + n + ' listos</div>';
      items.forEach((x, k) => {
        h += x.g ? '<div class="grupo">' + esc(x.g) + '</div>'
          : '<div class="ck' + (ck[k] ? ' on' : '') + '" data-k="' + k + '"><div class="bx">' + (ck[k] ? '✓' : '') + '</div><div class="tx">' + fmt(escalar(x.x, E.mult)) + '</div></div>';
      });
      if (hechos) h += '<p class="noCap"><button class="peq" id="limpiar">Desmarcar todo</button></p>';
    }
    const pre = preliminaresDe(v.b);
    if (pre.length) h += '<h3>Preliminares</h3><ul>' + pre.map(x => '<li>' + fmt(x) + '</li>').join('') + '</ul>';
  } else h += cuerpo(r, v.b, ing.idx);
  h += '</div>';
  if (E.modo === 'completa') {
    h += '<div class="notas noCap"><div class="grupo">Observaciones</div>' +
      (r.notas && r.notas.length ? r.notas.map(n => '<div class="nota"><small>' + esc(n.f) + '</small>' + esc(n.x) + '</div>').join('') : '<p class="progreso">Todavía no hay observaciones.</p>') +
      '<div id="zonaNota"><button class="peq" id="bNota">+ Agregar observación</button></div></div>';
  }
  h += FIRMA;
  $('#vista').innerHTML = h;
  $('#volver').onclick = () => { E.rec = null; pantalla(false); pintar(); };
  document.querySelectorAll('[data-v]').forEach(b => b.onclick = () => { E.ver = +b.dataset.v; pintar(); });
  document.querySelectorAll('[data-m]').forEach(b => b.onclick = () => { E.modo = b.dataset.m; pintar(); });
  document.querySelectorAll('[data-mult]').forEach(b => b.onclick = () => { E.mult = +b.dataset.mult; pintar(); });
  document.querySelectorAll('.ck').forEach(c => c.onclick = () => {
    const ck = checksDe(r), k = c.dataset.k; ck[k] = !ck[k]; if (!ck[k]) delete ck[k];
    if (TRAB[r.id]) LS.set('ro_trab', TRAB); const y = scrollY; pintar(); scrollTo(0, y);
  });
  const lim = $('#limpiar'); if (lim) lim.onclick = () => { const ck = checksDe(r); Object.keys(ck).forEach(k => delete ck[k]); if (TRAB[r.id]) LS.set('ro_trab', TRAB); pintar(); };
  $('#bTrab').onclick = () => { alternarTrab(r.id); if (TRAB[r.id]) { TRAB[r.id].ver = E.ver; TRAB[r.id].checks[E.ver] = E.tmp || {}; E.tmp = null; guardarTrab(); } pintar(); };
  $('#bCopR').onclick = () => copiar(textoReceta(r, true), 'Receta copiada');
  $('#bCopI').onclick = () => copiar(textoReceta(r, false), 'Ingredientes copiados');
  $('#bCap').onclick = entrarCaptura;
  const bn = $('#bNota'); if (bn) bn.onclick = formNota;
}

function cuerpo(r, b, idxIng) {
  let h = '', lista = null;
  const nn = norm(r.nombre).replace(/[^a-z0-9]/g, '');
  const meta = metaDe(b)._idx || new Set();
  const cerrar = () => { if (lista) { h += '</' + lista + '>'; lista = null; } };
  b.forEach((x, i) => {
    if (meta.has(i)) return;
    if (i < 2 && x.t === 'h') { const k = norm(x.x).replace(/[^a-z0-9]/g, ''); if (k && (k.indexOf(nn) >= 0 || nn.indexOf(k) >= 0)) return; }
    const tx = idxIng.has(i) ? escalar(x.x, E.mult) : x.x;
    if (x.t === 'li') {
      const tag = x.o ? 'ol' : 'ul';
      if (lista !== tag) { cerrar(); h += '<' + tag + '>'; lista = tag; }
      h += '<li' + (x.n ? ' class="n1"' : '') + '>' + fmt(tx) + '</li>';
      return;
    }
    cerrar();
    if (x.t === 'h') { const l = Math.min(5, Math.max(2, x.l + 1)); h += '<h' + l + '>' + fmt(tx) + '</h' + l + '>'; }
    else h += '<p>' + fmt(tx) + '</p>';
  });
  cerrar();
  return h;
}

function textoReceta(r, completa) {
  const v = r.versiones[E.ver], ing = ingredientes(r, E.ver);
  let s = r.nombre + (v.nombre ? ' (' + v.nombre + ')' : '') + '\n';
  if (E.mult !== 1) s += 'Cantidades ×' + numTxt(E.mult) + '\n';
  if (!completa) {
    s += '\nINGREDIENTES\n';
    ing.items.forEach(x => s += x.g ? '\n' + x.g + ':\n' : '• ' + plano(escalar(x.x, E.mult)) + '\n');
  } else {
    let n = 0;
    v.b.forEach((x, i) => {
      const tx = plano(ing.idx.has(i) ? escalar(x.x, E.mult) : x.x);
      if (x.t === 'h') { n = 0; s += '\n' + tx.toUpperCase() + '\n'; }
      else if (x.t === 'li') s += (x.n ? '   ' : '') + (x.o ? (++n) + '. ' : '• ') + tx + '\n';
      else s += tx + '\n';
    });
  }
  return s.replace(/\n{3,}/g, '\n\n').trim() + '\n\n— Recetas de Oswald · @verneto';
}
async function copiar(s, ok) {
  try { await navigator.clipboard.writeText(s); aviso(ok); }
  catch (e) {
    const ta = document.createElement('textarea'); ta.value = s; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); aviso(ok); } catch (x) { aviso('No pude copiar.'); }
    ta.remove();
  }
}

function formNota() {
  E.escribiendo = true;
  $('#zonaNota').innerHTML = '<textarea id="txNota" placeholder="Escriba su observación (se guarda con fecha y hora en el documento)"></textarea>' +
    '<div class="acc"><button class="prim" id="gNota">Guardar observación</button><button id="cNota">Cancelar</button></div>';
  $('#txNota').focus();
  $('#cNota').onclick = () => { E.escribiendo = false; pintar(); };
  $('#gNota').onclick = async () => {
    const tx = $('#txNota').value.trim();
    if (!tx) { aviso('Escriba la observación primero.'); return; }
    ocupado(true, 'Guardando la observación en el documento…');
    try {
      const j = await apiPost({ accion: 'nota', id: E.rec.id, texto: tx });
      E.rec.notas = (E.rec.notas || []).concat([j.nota]); LS.set('ro_data', D);
      E.escribiendo = false; pintar(); aviso('Observación guardada');
    } catch (e) { aviso('No se guardó: ' + e.message, 4000); }
    finally { ocupado(false); }
  };
}

function entrarCaptura() {
  document.body.classList.add('captura');
  const vc = $('#vcap'); if (vc) vc.style.display = '';
  scrollTo(0, 0);
  aviso('Modo captura: toque la pantalla para salir', 1600);
  setTimeout(() => document.addEventListener('click', salirCaptura, { once: true }), 50);
}
function salirCaptura() {
  if (!document.body.classList.contains('captura')) return;
  document.body.classList.remove('captura');
  const vc = $('#vcap'); if (vc) vc.style.display = 'none';
}

function pintarTrabajando() {
  const ids = Object.keys(TRAB).sort((a, b) => TRAB[b].desde - TRAB[a].desde);
  let h = '<div class="titulo" style="font-size:22px">Trabajando</div>';
  if (!ids.length) h += '<p class="vacio">Aún no hay recetas aquí. Toque ★ en una receta para empezar a trabajarla.</p>';
  ids.forEach(id => {
    const r = D.recetas.find(x => x.id === id); if (!r) return;
    const t = TRAB[id], vi = Math.min(t.ver || 0, r.versiones.length - 1), ing = ingredientes(r, vi);
    const ck = t.checks[vi] || {}, n = ing.items.filter(x => !x.g).length, hechos = ing.items.filter((x, k) => !x.g && ck[k]).length;
    const pct = n ? Math.round(hechos * 100 / n) : 0;
    h += '<div class="tarjeta"><div class="nom" data-id="' + id + '">' + esc(r.nombre) + '</div>' +
      '<div class="progreso">' + (r.versiones[vi].nombre ? esc(r.versiones[vi].nombre) + ' · ' : '') + hechos + ' de ' + n + ' ingredientes listos</div>' +
      '<div class="barra"><i style="width:' + pct + '%"></i></div>' +
      '<button class="peq" data-abrir="' + id + '">Abrir</button><button class="peq" data-quitar="' + id + '">Terminé / quitar</button></div>';
  });
  $('#vista').innerHTML = h;
  document.querySelectorAll('[data-id],[data-abrir]').forEach(b => b.onclick = () => abrir(b.dataset.id || b.dataset.abrir));
  document.querySelectorAll('[data-quitar]').forEach(b => b.onclick = () => { delete TRAB[b.dataset.quitar]; guardarTrab(); pintar(); });
}

function pintarCompras() {
  const ids = Object.keys(TRAB);
  let h = '<div class="titulo" style="font-size:22px">Lista de compras</div>', txt = 'LISTA DE COMPRAS\n';
  if (!ids.length) h += '<p class="vacio">Agregue recetas a Trabajando (★) y aquí verá todos sus ingredientes para marcar lo que ya compró.</p>';
  else h += '<p class="progreso">Marque lo que ya tiene o compró. Las cantidades siguen las porciones elegidas en cada receta.</p>';
  let ocultos = 0;
  if (SOLO) h += '<p class="solo-aviso">Mostrando solo lo que falta. Toque «Faltantes» para ver la lista completa.</p>';
  ids.forEach(id => {
    const r = D.recetas.find(x => x.id === id); if (!r) return;
    const t = TRAB[id], vi = Math.min(t.ver || 0, r.versiones.length - 1), m = t.mult || 1;
    let bloque = '';
    txt += '\n' + r.nombre + ':\n';
    ingredientes(r, vi).items.forEach((x, k) => {
      if (x.g) return;
      const clave = id + '|' + vi + '|' + k, on = !!COMP[clave], tx = escalar(x.x, m);
      if (!on) txt += '• ' + plano(tx) + '\n';
      if (on && SOLO) { ocultos++; return; }
      bloque += '<div class="ck' + (on ? ' on' : '') + '" data-c="' + esc(clave) + '"><div class="bx">' + (on ? '✓' : '') + '</div><div class="tx">' + fmt(tx) + '</div></div>';
    });
    if (bloque) h += '<div class="grupo" style="color:var(--terracota)">' + esc(r.nombre) + '</div>' + bloque;
  });
  h += '<div class="grupo" style="color:var(--terracota)">Extras pendientes</div>';
  EXTRAS.forEach((e, i) => {
    if (!e.on) txt += (txt.indexOf('\nExtras:\n') < 0 ? '\nExtras:\n' : '') + '• ' + e.x + '\n';
    if (e.on && SOLO) { ocultos++; return; }
    h += '<div class="ck ext' + (e.on ? ' on' : '') + '" data-e="' + i + '"><div class="bx">' + (e.on ? '✓' : '') + '</div><div class="tx">' + esc(e.x) + '</div><button class="quita" data-q="' + i + '" aria-label="Quitar">×</button></div>';
  });
  h += '<div class="extra-nuevo"><input id="eTx" class="buscar" type="text" placeholder="Anotar otra cosa para comprar…" autocomplete="off" enterkeyhint="send"><button class="prim" id="eAdd">Agregar</button></div>';
  if (ids.length || EXTRAS.length) h += '<div class="acc" style="margin-top:16px"><button class="prim" id="cCop">Copiar lo que falta</button><button id="cLim">Desmarcar todo</button>' + (EXTRAS.length ? '<button id="eBor">Borrar extras</button>' : '') + '<button id="cSolo" class="' + (SOLO ? 'activo' : '') + '">' + (SOLO ? '✓ ' : '') + 'Faltantes' + (SOLO && ocultos ? ' (' + ocultos + (ocultos === 1 ? ' oculto)' : ' ocultos)') : '') + '</button></div>';
  $('#vista').innerHTML = h;
  const gExt = () => LS.set('ro_extras', EXTRAS);
  const agregar = () => {
    const nuevos = $('#eTx').value.split(/\n|;/).map(x => x.trim()).filter(Boolean);
    if (!nuevos.length) return;
    nuevos.forEach(x => EXTRAS.push({ x: x, on: false })); gExt();
    const y = scrollY; pintar(); scrollTo(0, y); $('#eTx').focus();
  };
  $('#eAdd').onclick = agregar;
  $('#eTx').onkeydown = ev => { if (ev.key === 'Enter') { ev.preventDefault(); agregar(); } };
  document.querySelectorAll('[data-e]').forEach(c => c.onclick = ev => {
    const i = +c.dataset.e;
    if (ev.target.dataset.q !== undefined) EXTRAS.splice(i, 1); else EXTRAS[i].on = !EXTRAS[i].on;
    gExt(); const y = scrollY; pintar(); scrollTo(0, y);
  });
  if ($('#cSolo')) $('#cSolo').onclick = () => { SOLO = !SOLO; LS.set('ro_solo', SOLO); pintar(); };
  if ($('#eBor')) $('#eBor').onclick = () => { if (confirm('¿Borrar todos los extras?')) { EXTRAS = []; gExt(); pintar(); } };
  document.querySelectorAll('[data-c]').forEach(c => c.onclick = () => {
    const k = c.dataset.c; if (COMP[k]) delete COMP[k]; else COMP[k] = true; LS.set('ro_comp', COMP);
    const y = scrollY; pintar(); scrollTo(0, y);
  });
  if ($('#cCop')) $('#cCop').onclick = () => copiar(txt.trim() + '\n\n— Recetas de Oswald · @verneto', 'Lista copiada');
  if ($('#cLim')) $('#cLim').onclick = () => { COMP = {}; LS.set('ro_comp', COMP); EXTRAS.forEach(e => e.on = false); gExt(); pintar(); };
}

function ajustarTam() {
  const tactil = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  const pant = Math.min(screen.width || innerWidth, screen.height || innerHeight);
  const movil = (tactil && pant < 700) || innerWidth <= 760;
  let kb = 1;
  if (movil) kb = 1.45 * Math.max(1, innerWidth / Math.min(pant, innerWidth > pant ? pant : innerWidth));
  else if (innerWidth >= 1000) kb = 1.08;
  document.documentElement.classList.toggle('movil', movil);
  document.documentElement.style.setProperty('--kb', kb.toFixed(2));
  ajustarTam.info = 'Pantalla ' + innerWidth + ' / ' + pant + ' · letra ×' + kb.toFixed(2) + (movil ? ' · celular' : '');
}
ajustarTam();
addEventListener('resize', ajustarTam);
let U = LS.get('ro_u', 1);
const aplicarU = () => document.documentElement.style.setProperty('--u', U);
aplicarU();
$('#aMas').onclick = () => { U = Math.min(2.2, Math.round((U + 0.15) * 100) / 100); LS.set('ro_u', U); aplicarU(); };
$('#aMenos').onclick = () => { U = Math.max(0.7, Math.round((U - 0.15) * 100) / 100); LS.set('ro_u', U); aplicarU(); };
/* ---------- Inicio ---------- */
document.querySelectorAll('nav.abajo button').forEach(b => b.onclick = () => irA(b.dataset.tab));
window.addEventListener('popstate', () => { if (E.rec) { E.rec = null; pintar(); } });
if (D) indexar();
irA('recetas');
cargar(false);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
