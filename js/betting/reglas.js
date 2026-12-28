/**
 * JCAHS — Reglas de apuestas y cuota de cierre
 *
 * Método y límites elegidos con 39.432 partidos (6 temporadas, football-data.co.uk):
 *   - Probabilidad real: cuotas de Pinnacle sin margen, método "power".
 *   - Mejor cuota entre varias casas, ventaja entre 2 % y 5 %.
 *   - Resultado: superó la cuota de cierre un 2,2-2,4 % en los dos periodos probados.
 *     La GANANCIA todavía no está demostrada: seguir en simulación.
 * Solo se probaron 1X2 y Más/Menos 2.5; los demás mercados no se recomiendan.
 */

'use strict';

var REGLAS_APUESTA = {
  edgeMin: 2,
  edgeMax: 5,               // por encima suele ser una cuota vieja o mal emparejada
  oddMin: 1.40,
  oddMax: 8.0,
  probMin: 35,
  diasMax: 3,               // las cuotas de la prueba se tomaron pocos días antes del partido
  cuotaMaxMs: 3 * 60 * 60 * 1000,        // una cuota de más de 3 h ya no sirve
  desfaseCasasMs: 60 * 60 * 1000,        // diferencia máxima entre Pinnacle y la otra casa
  cierreMaxMin: 120                       // la última cuota vale como cierre si se vio ≤ 2 h antes
};

/**
 * Quita el margen de la casa con el método "power": busca k tal que Σ(1/cuota)^k = 1.
 * @param {number[]} cuotas - Todas las cuotas de un mismo mercado
 * @returns {number[]|null} Probabilidades (suman 1), o null si alguna cuota no es válida
 */
function deVigPower(cuotas) {
  if (!Array.isArray(cuotas) || cuotas.length < 2) return null;
  var inv = cuotas.map(function(o) { return 1 / Number(o); });
  if (inv.some(function(p) { return !(p > 0 && p < 1); })) return null;
  var suma = function(k) { return inv.reduce(function(s, p) { return s + Math.pow(p, k); }, 0); };
  var lo = 0.2, hi = 5;
  if (suma(lo) < 1 || suma(hi) > 1) return null;
  for (var i = 0; i < 60; i++) {
    var k = (lo + hi) / 2;
    if (suma(k) > 1) lo = k; else hi = k;
  }
  var r = inv.map(function(p) { return Math.pow(p, (lo + hi) / 2); });
  var t = r.reduce(function(s, p) { return s + p; }, 0);
  return r.map(function(p) { return p / t; });
}

/** Cuota más baja que todavía deja la ventaja mínima. Por debajo: NO ENTRAR. */
function cuotaMinima(probPct) {
  return probPct > 0 ? Math.ceil((100 + REGLAS_APUESTA.edgeMin) / probPct * 100) / 100 : null;
}

function mercadoProbado(vb) {
  if (vb.mercado === 'Resultado Final 1X2') return true;
  return vb.mercado === 'Total de goles' && /de 2\.5 goles/.test(vb.pick || '');
}

function partidoYaInicio(vb, ahora) {
  var t = new Date(vb && vb.fecha).getTime();
  return !!(vb && vb.partidoIniciado) || (!isNaN(t) && t <= (ahora || Date.now()));
}

/** Decide si una apuesta cumple las reglas. Devuelve { entra, motivo }. */
function evaluarApuesta(vb, ahora) {
  ahora = ahora || Date.now();
  var no = function(m) { return { entra: false, motivo: m }; };
  if (!vb || vb.metodo !== 'power' || !vb.oddPinnacle) return no('sin referencia de Pinnacle');
  if (!vb.fecha || isNaN(new Date(vb.fecha).getTime())) return no('sin hora del partido');
  if (partidoYaInicio(vb, ahora)) return no('el partido ya empezó');
  if (new Date(vb.fecha).getTime() - ahora > REGLAS_APUESTA.diasMax * 864e5) return no('faltan más de ' + REGLAS_APUESTA.diasMax + ' días');
  if (!vb.tsOdds || ahora - vb.tsOdds > REGLAS_APUESTA.cuotaMaxMs) return no('cuota vieja');
  if (!mercadoProbado(vb)) return no('mercado sin probar');
  if (!(vb.edge >= REGLAS_APUESTA.edgeMin)) return no('ventaja menor a ' + REGLAS_APUESTA.edgeMin + '%');
  if (vb.edge > REGLAS_APUESTA.edgeMax) return no('ventaja exagerada: probable cuota vieja o mal emparejada');
  return { entra: true, motivo: '' };
}

/** 70-79: cumple las reglas. Nunca llega a 80 ("APOSTAR") porque la ganancia no está demostrada. */
function scoreApuesta(vb) {
  if (!evaluarApuesta(vb).entra) return 0;
  var r = REGLAS_APUESTA;
  return 70 + Math.round((vb.edge - r.edgeMin) / (r.edgeMax - r.edgeMin) * 9);
}

// ── CUOTA DE CIERRE ───────────────────────────────────────
// Se guarda la última probabilidad de Pinnacle vista ANTES del inicio de cada partido.
var CIERRES_KEY = 'jcahs_cierres';

function claveCierre(x) {
  return [x.partido, x.mercado, x.pick].map(function(s) { return String(s || '').trim().toLowerCase(); }).join('|');
}

function _leerCierres() {
  try { return JSON.parse(localStorage.getItem(CIERRES_KEY) || '{}') || {}; } catch (e) { return {}; }
}

function guardarCuotasCierre(lista, ahora) {
  ahora = ahora || Date.now();
  if (!lista || !lista.length) return;
  var mapa = _leerCierres();
  lista.forEach(function(x) {
    var ko = new Date(x.fecha).getTime();
    if (isNaN(ko) || ko <= ahora || !(x.prob > 0 && x.prob < 1)) return;
    mapa[claveCierre(x)] = { p: Math.round(x.prob * 1e5) / 1e5, o: x.oddPinnacle, ts: ahora, ko: ko };
  });
  Object.keys(mapa).forEach(function(k) { if (ahora - mapa[k].ko > 14 * 864e5) delete mapa[k]; });
  try { localStorage.setItem(CIERRES_KEY, JSON.stringify(mapa)); } catch (e) { console.warn('cierres:', e.message); }
}

/**
 * Completa la cuota de cierre de los registros cuyo partido ya empezó.
 * odd_cierre = cuota justa (sin margen); clv = cuánto mejor fue tu cuota.
 * Nunca pisa un cierre ya escrito.
 */
function aplicarCuotasCierre(registros, ahora) {
  ahora = ahora || Date.now();
  var mapa = _leerCierres(), n = 0;
  (registros || []).forEach(function(r) {
    var e = r.entrada || {}, s = r.salida_real = r.salida_real || {};
    if (s.odd_cierre) return;
    var c = mapa[claveCierre(e)], ko = new Date(e.hora_partido).getTime();
    if (!c || isNaN(ko) || ko > ahora || Math.abs(c.ko - ko) > 36e5) return;
    var min = Math.round((c.ko - c.ts) / 60000);
    if (min > REGLAS_APUESTA.cierreMaxMin) return;
    s.odd_cierre = Math.round(1000 / c.p) / 1000;
    s.cierre_min_antes = min;
    if (e.cuota_manual) s.clv = (e.cuota_manual * c.p - 1) * 100;
    n++;
  });
  return n;
}
