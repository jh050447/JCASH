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

  function pedir(mensaje) {
    var valor = window.prompt(mensaje);
    if (valor && valor.trim()) {
      try { localStorage.setItem(CLAVE, valor.trim()); } catch (e) { /* localStorage lleno */ }
    }
  }

  // Para cambiarla a mano desde la consola: jcahsCambiarClave()
  window.jcahsCambiarClave = function () {
    pedir('JCAHS — Escribe tu clave de acceso');
    location.reload();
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
      if (res.status === 401 && !avisado) {
        avisado = true;
        console.error('JCAHS: el Worker rechazó la clave de acceso');
        setTimeout(function () {
          if (window.confirm('JCAHS — La clave de acceso no es correcta. ¿Quieres escribirla de nuevo?')) window.jcahsCambiarClave();
        }, 0);
      }
      return res;
    });
  };
})();
