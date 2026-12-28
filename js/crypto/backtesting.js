/**
 * JCAHS — Crypto Backtesting Module
 * Prueba la MISMA fórmula que usa el Scanner (calcScore) sobre velas pasadas.
 * Depende de: js/shared/math.js, js/crypto/indicators.js, js/crypto/scanner.js
 * Globals de runtime (crypto.html): STATE, COIN_COLOR, PROXY
 */

'use strict';

var BT = {
  VERSION: 2,           // resultados guardados con otra versión se ignoran
  COMISION: 0.002,      // 0,2 % ida y vuelta (comisión + deslizamiento)
  SL_ATR: 1.5, TP1_ATR: 2, TP2_ATR: 3,
  HORIZONTE: 20,        // velas máximas por operación
  MIN_SENALES: 100      // con menos no se puede concluir nada
};

// ── CARGA HISTÓRICO OKX ──────────────────────────────────
// OKX devuelve las velas de más nueva a más vieja; `after` = "anteriores a esta hora".
async function cargarHistorialOKX(sym, tf, añosAtras) {
  añosAtras = añosAtras || 3;
  const OKX_INTERVALS = { '1h':'1H', '4h':'4H', '1d':'1Dutc' };
  const VALIDOS = ['BTC','ETH','SOL','XRP','ADA','AVAX','DOT','LINK'];
  const interval = OKX_INTERVALS[tf];
  if (!VALIDOS.includes(sym) || !interval) return null;
  const BASE = 'https://www.okx.com/api/v5/market/history-candles';
  const tsInicio = Date.now() - añosAtras * 365 * 24 * 60 * 60 * 1000;
  const velas = new Map();
  let after = null;
  for (let pagina = 0; pagina < 40; pagina++) {
    let filas = null;
    for (let intento = 0; intento < 5 && !filas; intento++) {
      try {
        const url = BASE + '?instId=' + sym + '-USDT&bar=' + interval + '&limit=300' + (after ? '&after=' + after : '');
        // Directo a OKX: por el Worker se comparte su límite de consultas (429). El Worker queda de respaldo.
        const res = await fetch(intento % 2 ? PROXY + '/?url=' + encodeURIComponent(url) : url);
        const data = res.ok ? await res.json() : null;
        if (data && Array.isArray(data.data)) filas = data.data;
      } catch (e) { /* se reintenta */ }
      if (!filas) await new Promise(r => setTimeout(r, 700 * (intento + 1)));
    }
    // Un historial a medias daría un resultado engañoso: mejor avisar y no calcular
    if (!filas) { console.warn('OKX: descarga incompleta de', sym, tf); return null; }
    if (!filas.length) break;
    filas.forEach(v => {
      if (String(v[8]) === '1') velas.set(+v[0], { t: +v[0], o: +v[1], h: +v[2], l: +v[3], c: +v[4], v: +v[5] });
    });
    const masAntigua = Math.min(...filas.map(v => +v[0]));
    if (after && masAntigua >= after) break; // sin avance: evitar bucle
    after = masAntigua;
    if (masAntigua <= tsInicio) break;
    await new Promise(r => setTimeout(r, 120));
  }
  return velas.size ? [...velas.values()].sort((a, b) => a.t - b.t) : null;
}

// ── PREPARAR DATOS DE LA PRUEBA ───────────────────────────
// Deja en STATE.btDatos[sym] las velas 4H y 1D largas, y en STATE.fngHist el
// índice Fear & Greed de cada día (la fórmula lo usa).
async function prepararBacktest(sym) {
  STATE.btDatos = STATE.btDatos || {};
  const previo = STATE.btDatos[sym];
  if (previo && Date.now() - previo.ts < 4 * 3600e3) return true;
  const pedirFng = async () => {
    if (STATE.fngHist) return;
    try {
      const res = await fetch(PROXY + '/?url=' + encodeURIComponent('https://api.alternative.me/fng/?limit=0'));
      const j = await res.json();
      const m = {};
      j.data.forEach(d => { m[Math.floor(d.timestamp / 86400)] = +d.value; });
      if (Object.keys(m).length > 300) STATE.fngHist = m;
    } catch (e) { console.warn('Fear & Greed histórico:', e.message); }
  };
  const [k4h, k1d] = await Promise.all([cargarHistorialOKX(sym, '4h', 3), cargarHistorialOKX(sym, '1d', 4), pedirFng()]);
  if (!k4h || k4h.length < 400 || !k1d || k1d.length < 100 || !STATE.fngHist) return false;
  STATE.btDatos[sym] = { k4h, k1d, ts: Date.now() };
  return true;
}

// ── SCORING ANTIGUO (solo tendencia en vivo) ──────────────
// Ya no se usa para validar señales. Rango real: -45 a +90.
function calcScoreValidado(rsiVal, ema20, ema50, ema12, ema26, precio, bb, volRatio) {
  let score = 0;
  if      (rsiVal != null && rsiVal < 30) score += 25;
  else if (rsiVal != null && rsiVal < 40) score += 15;
  else if (rsiVal != null && rsiVal > 70) score -= 20;
  if (ema20 != null && ema50 != null) score += ema20 > ema50 ? 20 : -15;
  if (ema12 != null && ema26 != null && ema12 > ema26) score += 20;
  if (bb && precio != null) {
    if      (precio < bb.inferior) score += 15;
    else if (precio > bb.superior) score -= 10;
  }
  if (volRatio != null && volRatio > 1.5) score += 10;
  return score;
}

function calcScoreValidadoActual(sym, tf) {
  const velas = STATE.ohlc?.[sym]?.[tf];
  if (!velas || velas.length < 50) return null;
  const closes = velas.map(k => k.c);
  const precio = closes[closes.length - 1];
  const rsiVal = calcRSI(closes, 14);
  const ema20 = calcEMA(closes, 20), ema50 = calcEMA(closes, 50);
  const ema12 = calcEMA(closes, 12), ema26 = calcEMA(closes, 26);
  const bb = calcBollingerBands(closes, 20, 2);
  const volSig = calcVolumeSignal(velas.map(k => k.v));
  if (rsiVal === null || ema20 === null || ema50 === null) return null;
  return {
    score: calcScoreValidado(rsiVal, ema20, ema50, ema12, ema26, precio, bb, volSig.ratio),
    rsi: rsiVal, ema20, ema50, precio,
    tendencia: ema20 > ema50 ? 'alcista' : 'bajista',
    emaCruzada: (ema12 !== null && ema26 !== null) ? (ema12 > ema26 ? 'alcista' : 'bajista') : null,
    bb: bb ? (precio < bb.inferior ? 'bajo' : precio > bb.superior ? 'alto' : 'medio') : 'medio',
    volumen: volSig.ratio
  };
}

// ── UNA OPERACIÓN ─────────────────────────────────────────
// Si en la misma vela se tocan stop y objetivo, cuenta como stop (peor caso).
function simularOperacion(velas, i, atr) {
  const p = velas[i].c;
  const sl = p - BT.SL_ATR * atr, tp1 = p + BT.TP1_ATR * atr, tp2 = p + BT.TP2_ATR * atr;
  let resultado = 'EXPIRADO', n = 0, salida = null, tocoTP2 = false, maxSubida = 0, maxBajada = 0;
  const fin = Math.min(BT.HORIZONTE, velas.length - 1 - i);
  for (let j = 1; j <= fin; j++) {
    const k = velas[i + j];
    if (salida === null) {
      maxSubida = Math.max(maxSubida, (k.h - p) / p * 100);
      maxBajada = Math.max(maxBajada, (p - k.l) / p * 100);
    }
    if (k.l <= sl) { if (salida === null) { resultado = 'SL'; salida = sl; n = j; } break; }
    if (salida === null && k.h >= tp1) { resultado = 'TP1'; salida = tp1; n = j; }
    if (salida !== null && k.h >= tp2) { tocoTP2 = true; break; }
  }
  if (salida === null) { salida = velas[i + fin].c; n = fin; }
  return { resultado, tocoTP2, n, sl, tp1, tp2, maxSubida, maxBajada, neto: (salida / p - 1 - BT.COMISION) * 100 };
}

// ── BACKTESTING ───────────────────────────────────────────
// Recorre las velas 4H llamando a calcScore() con lo que se sabía en ese momento.
// Una operación a la vez: no abre otra señal mientras la anterior sigue viva.
function ejecutarBacktestingReal(sym, tf) {
  const datos = STATE.btDatos?.[sym];
  if (tf !== '4h' || !datos) return null; // la señal COMPRAR solo existe en 4H
  const { k4h, k1d } = datos, H4 = 4 * 3600e3, D = 864e5, CLAVE = '__bt';
  const atrArr = calcATRArray(k4h.map(k => k.h), k4h.map(k => k.l), k4h.map(k => k.c), 14);
  const resultados = [], base = [];
  const fngPrevio = STATE.fng;
  let dia = 0, libre = 0;
  try {
    for (let i = 250; i < k4h.length - BT.HORIZONTE; i++) {
      const fin = k4h[i].t + H4;
      while (dia < k1d.length && k1d[dia].t + D <= fin) dia++;
      const atr = atrArr[i], fng = STATE.fngHist[Math.floor(fin / D)];
      if (!atr || fng == null || dia < 50) continue;
      const op = simularOperacion(k4h, i, atr);
      base.push({ neto: op.neto, gana: op.resultado === 'TP1' });
      if (i < libre) continue;
      STATE.ohlc[CLAVE] = { '4h': k4h.slice(i - 249, i + 1), '1d': k1d.slice(Math.max(0, dia - 250), dia) };
      STATE.precios[CLAVE] = k4h[i].c;
      STATE.fng = { value: fng };
      const d = calcScore(CLAVE);
      if (!d || d.score < UMBRAL_COMPRA) continue;
      const p = k4h[i].c;
      resultados.push({
        fecha: new Date(fin).toISOString().slice(0, 16), score: d.score, precioEntrada: p,
        slATR: op.sl, tp1ATR: op.tp1, tp2ATR: op.tp2,
        pctSL: (op.sl / p - 1) * 100, pctTP1: (op.tp1 / p - 1) * 100, pctTP2: (op.tp2 / p - 1) * 100,
        atr, rsi: d.rsi4h, tendencia: d.tendenciaBajista ? 'bajista' : 'alcista',
        resultado: op.resultado, tocoTP2: op.tocoTP2, neto: op.neto,
        velasHastaResultado: op.n, horasHastaResultado: op.n * 4,
        maxSubida: op.maxSubida, maxBajada: op.maxBajada
      });
      libre = i + op.n;
    }
  } finally {
    STATE.fng = fngPrevio;
    delete STATE.ohlc[CLAVE];
    delete STATE.precios[CLAVE];
  }
  resultados.base = base;
  resultados.desde = new Date(k4h[250].t).toISOString().slice(0, 10);
  resultados.hasta = new Date(k4h[k4h.length - 1].t).toISOString().slice(0, 10);
  return resultados;
}

// ── ESTADÍSTICAS ──────────────────────────────────────────
function calcularEstadisticasBacktest(resultados) {
  const total = resultados.length;
  if (total === 0) return null;
  const media = (a, f) => a.length ? a.reduce((s, x) => s + f(x), 0) / a.length : 0;
  const r1 = x => parseFloat(x.toFixed(1)), r2 = x => parseFloat(x.toFixed(2));
  const cuenta = f => resultados.filter(f).length;
  const base = resultados.base || [];
  const neto = media(resultados, r => r.neto), netoBase = media(base, b => b.neto);
  const desv = Math.sqrt(media(resultados, r => (r.neto - neto) ** 2) * total / Math.max(1, total - 1));
  const margen = 1.96 * desv / Math.sqrt(total);
  const ganadas = resultados.filter(r => r.resultado === 'TP1');

  const porScore = {};
  [['60-69', 60, 70], ['70-79', 70, 80], ['80+', 80, 101]].forEach(([lbl, a, b]) => {
    const sub = resultados.filter(r => r.score >= a && r.score < b);
    porScore[lbl] = { n: sub.length, hitRate: r1(media(sub, r => r.resultado === 'TP1' ? 100 : 0)), neto: r2(media(sub, r => r.neto)) };
  });

  return {
    version: BT.VERSION, total, desde: resultados.desde, hasta: resultados.hasta,
    hitRateTP1: r1(ganadas.length / total * 100),
    hitRateTP2: r1(cuenta(r => r.tocoTP2) / total * 100),
    hitRateSL:  r1(cuenta(r => r.resultado === 'SL') / total * 100),
    expirados:  cuenta(r => r.resultado === 'EXPIRADO'),
    hitRateBase: r1(media(base, b => b.gana ? 100 : 0)),
    netoPromedio: r2(neto), netoMargen: r2(margen), netoBase: r2(netoBase), nBase: base.length,
    // Solo es prometedora si gana tras comisiones Y supera a comprar en cualquier momento
    prometedora: total >= BT.MIN_SENALES && neto - margen > 0 && neto - margen > netoBase,
    tiempoPromedioTP1: r1(media(ganadas, r => r.horasHastaResultado)),
    pctSLPromedio:  r2(media(resultados, r => Math.abs(r.pctSL))),
    pctTP1Promedio: r2(media(resultados, r => r.pctTP1)),
    pctTP2Promedio: r2(media(resultados, r => r.pctTP2)),
    maxSubidaPromedio: r2(media(resultados, r => r.maxSubida)),
    maxBajadaPromedio: r2(media(resultados, r => r.maxBajada)),
    porScore
  };
}

// ── EXPLICACIÓN EN PANTALLA ───────────────────────────────
function generarStorytellingBacktest(sym, tf, s) {
  if (!s || s.version !== BT.VERSION) return '';
  const signo = x => (x >= 0 ? '+' : '') + x.toFixed(2) + '%';
  const col = x => x > 0 ? '#00ff88' : '#ff4444';
  const v = s.total < BT.MIN_SENALES
    ? { t: 'NO ENTRAR — FALTAN SEÑALES PARA CONCLUIR', c: '#f5a623', e: '⚠️',
        d: 'Solo hubo ' + s.total + ' señales; hacen falta al menos ' + BT.MIN_SENALES + '.' }
    : s.prometedora
    ? { t: 'PROMETEDORA — AÚN SIN CONFIRMAR', c: '#f5a623', e: '⚠️',
        d: 'Superó a comprar en cualquier momento en estos datos. Falta repetirlo con datos nuevos antes de activar la señal.' }
    : { t: 'NO ENTRAR — SIN VENTAJA DEMOSTRADA', c: '#ff4444', e: '⛔',
        d: 'La señal no gana de forma clara después de comisiones, o no supera a comprar en cualquier momento.' };
  const caja = (titulo, cuerpo) => '<div style="padding:12px;background:#0d1f35;border-radius:8px;margin-bottom:12px;">' +
    '<div style="font-size:10px;color:#6aa9e0;letter-spacing:1px;margin-bottom:8px;">' + titulo + '</div>' + cuerpo + '</div>';
  const fila = (a, b, c, color) => '<tr><td style="padding:5px 0;color:#c8d8eb;">' + a + '</td><td style="text-align:right;font-weight:700;color:' + (color || '#e2eefc') + ';">' + b + '</td><td style="text-align:right;color:#8ba4bd;">' + c + '</td></tr>';

  return '<div style="padding:18px;background:#081425;border-radius:10px;margin-top:12px;border:1px solid #1a3a5c;">' +
    '<h3 style="color:' + (COIN_COLOR[sym] || 'var(--tertiary)') + ';margin:0 0 4px;font-size:15px;">🔬 ' + sym + ' · 4H · Prueba de la señal COMPRAR</h3>' +
    '<p style="color:#8ba4bd;font-size:11px;margin:0 0 14px;">' + s.desde + ' a ' + s.hasta + ' · velas de OKX · misma fórmula del Scanner · comisión 0,2% incluida</p>' +
    '<div style="padding:14px;border-radius:8px;text-align:center;background:' + v.c + '22;border:2px solid ' + v.c + '44;margin-bottom:12px;">' +
      '<div style="color:' + v.c + ';font-size:14px;font-weight:700;">' + v.e + ' ' + v.t + '</div>' +
      '<p style="color:#e2eefc;font-size:12px;line-height:1.6;margin:6px 0 0;">' + v.d + '</p></div>' +
    caja('🎯 SEÑAL COMPARADA CON COMPRAR EN CUALQUIER MOMENTO',
      '<table style="width:100%;font-size:12px;border-collapse:collapse;"><tr style="color:#8ba4bd;"><td></td><td style="text-align:right;">Señal</td><td style="text-align:right;">Cualquier momento</td></tr>' +
      fila('Operaciones', s.total, s.nBase) +
      fila('Llega al objetivo antes que al stop', s.hitRateTP1 + '%', s.hitRateBase + '%') +
      fila('Toca el stop primero', s.hitRateSL + '%', '') +
      fila('Resultado medio por operación', signo(s.netoPromedio), signo(s.netoBase), col(s.netoPromedio)) + '</table>' +
      '<p style="color:#8ba4bd;font-size:11px;margin:8px 0 0;">Margen de error del resultado: ±' + s.netoMargen.toFixed(2) + '%. Si el margen es mayor que la ganancia, puede ser azar.</p>') +
    caja('📊 ¿UN PUNTAJE MÁS ALTO ES MEJOR?',
      '<table style="width:100%;font-size:12px;border-collapse:collapse;">' + Object.entries(s.porScore).map(([r, d]) =>
        fila('Score ' + r, d.n ? signo(d.neto) : '—', d.n + ' señales', d.n ? col(d.neto) : null)).join('') + '</table>') +
    caja('📐 DISTANCIAS PROMEDIO (según volatilidad)',
      '<p style="color:#e2eefc;font-size:12px;margin:0;">Stop −' + s.pctSLPromedio + '% · Objetivo 1 +' + s.pctTP1Promedio + '% · Objetivo 2 +' + s.pctTP2Promedio + '%</p>') +
    '<p style="color:#8ba4bd;font-size:10px;margin:0;">Resultados pasados no garantizan resultados futuros. Seguir en simulación.</p></div>';
}
