# JCAHS — Sistema de Inteligencia Financiera Personal

**URL:** https://jh050447.github.io/JCASH/  
**Versión:** 2.0 — Arquitectura modular  
**Stack:** HTML/CSS/JS vanilla · GitHub Pages · Cloudflare Worker

---

## Módulos

| Archivo | Descripción |
|---------|-------------|
| `index.html` | Apuestas deportivas — Decision Engine, Mentor, CLV en vivo |
| `crypto.html` | Crypto — Scanner 8 tokens, Backtesting real, SATOSHI AI |
| `historial.html` | Historial — Validación, Monte Carlo, CLV histórico |

---

## APIs integradas

| API | Uso | Límite |
|-----|-----|--------|
| Kraken | OHLC crypto (fuente principal, sin geo-block) | Sin límite |
| OKX | Historial extendido para backtesting | Sin límite |
| OddsPapi | Value bets con de-vig Pinnacle | 250/mes |
| Finnhub | Noticias crypto | 60/min |
| Alpha Vantage | Macro S&P500, DXY, VIX | 25/día |
| Alternative.me | Fear & Greed Index | Sin límite |
| Groq LLaMA 3.3 | SATOSHI + FALCON AI | Generoso |
| Telegram Bot | Alertas al celular | Sin límite |

Todas las llamadas pasan por el Cloudflare Worker `jcahs-proxy.jh050447.workers.dev` para evitar CORS y proteger API keys.

### Seguridad del Worker

- Todas las rutas exigen la cabecera `X-JCAHS-Key` (salvo el webhook de Telegram, que usa su propio secreto); `js/core/auth.js` la añade y pide la clave una vez por navegador.
- El proxy solo llega a los sitios de `HOSTS_PERMITIDOS` (`worker-proxy.js`). Una API nueva se agrega ahí primero.
- **Nunca escribir claves en el código**: el repositorio es público. Van como *Secrets* en Cloudflare:
  `ACCESS_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `OWM_KEY`, `ODDS_KEY`, `APISPORTS_KEY`, `FD_KEY`, `ODDSPAPI_KEY`, `ODDS_API_IO_KEY`, `FINNHUB_KEY`, `ALPHAVANTAGE_KEY`, `GROQ_KEY`, `TAVILY_KEY`, `TSFM_API_KEY`.

---

## Arquitectura

Ver [ARQUITECTURA.md](ARQUITECTURA.md) para estructura completa de módulos, orden de imports y reglas.

```
js/core/     state.js · config.js · storage.js · notifications.js · api.js
js/shared/   math.js
js/crypto/   indicators.js · scanner.js · backtesting.js
js/betting/  kelly.js · decisionEngine.js
css/         main.css (2,067 líneas)
```

---

## Estado del sistema

- **Modo:** Simulación — no usar dinero real hasta 50 señales validadas en vivo
- **Validación:** Inicia 1 julio 2026 (reset cuota OddsPapi)
- **Meta:** \$20–50/día combinando apuestas deportivas + crypto

---

## Comandos

```bash
# Servidor local (Sistema Factoring JH)
$env:PYTHONIOENCODING="utf-8"
python app.py

# Deploy worker (después de editar worker-proxy.js)
# 1. git push → GitHub Pages actualiza automáticamente
# 2. Pegar worker-proxy.js completo en Cloudflare Dashboard (Workers)
```

---

## Notas técnicas

- **Encoding:** UTF-8 sin BOM en todos los archivos JS/HTML. PowerShell: `UTF8Encoding($false)`
- **Binance/Bybit:** geo-bloqueados desde IPs de Cloudflare — usar Kraken u OKX
- **Lambdas Poisson:** fijadas en 1.5 (local) / 1.2 (visitante) — sin endpoint de estadísticas disponible
- **Backtesting score:** umbrales adaptativos por TF — 1H≥65, 4H≥70, 1D≥40
