/**
 * JCAHS — Auth Module
 * Añade la clave de acceso (X-JCAHS-Key) a toda llamada al Worker.
 * La clave vive solo en localStorage de cada navegador: NUNCA escribirla aquí,
 * porque este archivo es público. Debe cargarse antes que los demás scripts.
 */

'use strict';

(function () {
  var WORKER = 'https://jcahs-proxy.jh050447.workers.dev';
  var CLAVE  = 'jcahs_access_key';
  var avisado = false;
  var fetchOriginal = window.fetch.bind(window);

  function leer() {
    try { return localStorage.getItem(CLAVE) || ''; } catch (e) { return ''; }
  }

  // Recuadro dentro de la página: window.prompt no existe en algunos navegadores
  // y dejaba la clave a la vista al escribirla.
  function pedir(mensaje) {
    if (document.getElementById('jcahs-clave')) return;
    if (!document.body) {
      document.addEventListener('DOMContentLoaded', function () { pedir(mensaje); });
      return;
    }
    var fondo = document.createElement('div');
    fondo.id = 'jcahs-clave';
    fondo.style.cssText = 'position:fixed;inset:0;z-index:99999;background:rgba(0,0,0,.75);display:flex;align-items:center;justify-content:center;padding:16px;';
    fondo.innerHTML =
      '<form role="dialog" aria-modal="true" aria-labelledby="jcahs-clave-txt" style="background:#0d1f35;border:1px solid #1a6eb5;border-radius:12px;padding:20px;width:100%;max-width:380px;font-family:sans-serif;color:#e2eefc;">' +
        '<label id="jcahs-clave-txt" for="jcahs-clave-in" style="display:block;font-size:15px;line-height:1.5;margin-bottom:12px;"></label>' +
        '<input id="jcahs-clave-in" type="password" autocomplete="off" required style="width:100%;box-sizing:border-box;padding:10px;font-size:15px;border-radius:8px;border:1px solid #1a6eb5;background:#081425;color:#fff;">' +
        '<div style="display:flex;gap:8px;margin-top:14px;">' +
          '<button type="submit" style="flex:1;padding:10px;border:0;border-radius:8px;background:#4edea3;color:#04231a;font-weight:700;cursor:pointer;">Entrar</button>' +
          '<button type="button" style="padding:10px 14px;border:1px solid #1a6eb5;border-radius:8px;background:none;color:#e2eefc;cursor:pointer;">Ahora no</button>' +
        '</div></form>';
    fondo.querySelector('label').textContent = mensaje;
    fondo.querySelector('form').addEventListener('submit', function (ev) {
      ev.preventDefault();
      var valor = fondo.querySelector('input').value.trim();
      if (!valor) return;
      try { localStorage.setItem(CLAVE, valor); } catch (e) { /* localStorage lleno */ }
      location.reload();
    });
    fondo.querySelector('button[type=button]').addEventListener('click', function () { fondo.remove(); });
    document.body.appendChild(fondo);
    fondo.querySelector('input').focus();
  }

  // Para cambiarla a mano desde la consola: jcahsCambiarClave()
  window.jcahsCambiarClave = function () {
    pedir('JCAHS — Escribe tu clave de acceso');
  };

  if (!leer()) pedir('JCAHS — Escribe tu clave de acceso (solo se pide una vez en este navegador)');

  window.fetch = function (recurso, opciones) {
    var url = typeof recurso === 'string' ? recurso : (recurso && (recurso.url || recurso.href)) || '';
    var destino;
    try { destino = new URL(url, location.href).origin; } catch (e) { destino = ''; }
    if (destino !== WORKER) return fetchOriginal(recurso, opciones);

    var cabeceras = new Headers((opciones && opciones.headers) || (recurso && recurso.headers) || {});
    cabeceras.set('X-JCAHS-Key', leer());
    return fetchOriginal(recurso, Object.assign({}, opciones, { headers: cabeceras })).then(function (res) {
      if (res.status === 401) {
        // Un 401 también puede venir de una API externa: solo pedir la clave si la rechazó el Worker.
        // Se devuelve como 403 porque la app interpreta el 401 como "cuota de la API agotada".
        return res.clone().json().catch(function () { return null; }).then(function (d) {
          if (!d || d.error !== 'No autorizado') return res;
          if (!avisado) {
            avisado = true;
            console.error('JCAHS: el Worker rechazó la clave de acceso');
            pedir('JCAHS — La clave de acceso no es correcta. Escríbela de nuevo:');
          }
          return new Response(JSON.stringify(d), { status: 403, headers: { 'Content-Type': 'application/json' } });
        });
      }
      return res;
    });
  };
})();
