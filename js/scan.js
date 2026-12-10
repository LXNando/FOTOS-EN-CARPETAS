/*
 * Lector de texto (Tesseract.js) que funciona sin internet:
 * - todos sus archivos se sirven desde la propia app (y el service worker los guarda);
 * - el proceso del lector se crea desde «blob:» y el idioma se deja guardado de antemano en su
 *   caché interna, así no depende de que el navegador intercepte las descargas del lector.
 * Prueba las 4 orientaciones por si la placa está de lado.
 */
(function (global) {
  'use strict';
  const BASE = 'vendor/tesseract/';
  const LANG = 'spa';
  const ROTATIONS = [0, 90, 270, 180];
  const MAX_SIDE = 2000;
  let workerPromise = null;

  function hasSimd() {
    try {
      return WebAssembly.validate(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0, 1, 5, 1, 96, 0, 1, 123, 3, 2, 1, 0,
        10, 10, 1, 8, 0, 65, 0, 253, 15, 253, 98, 11]));
    } catch (e) { return false; }
  }

  async function blobUrl(path) {
    const r = await fetch(path);
    if (!r.ok) throw new Error('No se pudo cargar ' + path);
    return URL.createObjectURL(new Blob([await r.blob()], { type: 'text/javascript' }));
  }

  /** Deja el idioma en la caché que el lector consulta primero (idb-keyval: «keyval-store»/«keyval»). */
  async function seedLanguage() {
    const db = await new Promise((res, rej) => {
      const r = indexedDB.open('keyval-store');
      r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('keyval')) r.result.createObjectStore('keyval'); };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    try {
      if (!db.objectStoreNames.contains('keyval')) return;
      const k = './' + LANG + '.traineddata';
      const have = await new Promise((res) => {
        const g = db.transaction('keyval').objectStore('keyval').get(k);
        g.onsuccess = () => res(g.result);
        g.onerror = () => res(undefined);
      });
      if (have && have.length > 1000) return;
      const resp = await fetch(BASE + 'lang/' + LANG + '.traineddata.gz');
      if (!resp.ok) throw new Error('No se pudo cargar el idioma del lector');
      const data = new Uint8Array(await resp.arrayBuffer());
      await new Promise((res, rej) => {
        const t = db.transaction('keyval', 'readwrite');
        t.objectStore('keyval').put(data, k);
        t.oncomplete = res;
        t.onerror = () => rej(t.error);
      });
    } finally {
      db.close();
    }
  }

  function worker(onStatus) {
    if (workerPromise) return workerPromise;
    workerPromise = (async () => {
      if (onStatus) onStatus('Preparando el lector de texto…');
      await seedLanguage();
      const workerUrl = await blobUrl(BASE + 'worker.min.js');
      const coreUrl = await blobUrl(BASE + 'core/' + (hasSimd() ? 'tesseract-core-simd-lstm.wasm.js' : 'tesseract-core-lstm.wasm.js'));
      return global.Tesseract.createWorker(LANG, 1, {
        workerPath: workerUrl,
        workerBlobURL: false,
        corePath: coreUrl + '#core.js',
        langPath: new URL(BASE + 'lang', location.href).href,
        gzip: true,
        cacheMethod: 'write',
      });
    })();
    workerPromise.catch(() => { workerPromise = null; });
    return workerPromise;
  }

  function canvasFor(img, deg) {
    const s = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const w = Math.round(img.width * s), h = Math.round(img.height * s);
    const c = document.createElement('canvas');
    const swap = deg === 90 || deg === 270;
    c.width = swap ? h : w;
    c.height = swap ? w : h;
    const g = c.getContext('2d');
    g.translate(c.width / 2, c.height / 2);
    g.rotate(deg * Math.PI / 180);
    g.drawImage(img, -w / 2, -h / 2, w, h);
    return c;
  }

  function lines(data) {
    const out = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      out.push({ text: String(l.text || '').trim(), left: l.bbox.x0, top: l.bbox.y0, right: l.bbox.x1, bottom: l.bbox.y1 });
    }
    return out;
  }

  /** Lee la foto y devuelve el resultado de OcrParser (el mejor de las 4 orientaciones). */
  async function read(blob, onStatus) {
    const w = await worker(onStatus);
    const img = await global.Store.loadImage(blob);
    let best = null;
    try {
      for (let i = 0; i < ROTATIONS.length; i++) {
        if (onStatus) onStatus(i === 0 ? 'Leyendo el texto de la foto…' : 'Probando otra orientación (' + (i + 1) + ' de 4)…');
        const { data } = await w.recognize(canvasFor(img, ROTATIONS[i]), {}, { blocks: true });
        const r = global.OcrParser.parse(lines(data));
        if (!best || global.OcrParser.score(r) > global.OcrParser.score(best)) best = r;
        if (global.OcrParser.score(best) >= 2) break;
      }
    } finally {
      if (img.close) img.close();
    }
    return best;
  }

  /** Carga el lector en segundo plano (para que el primer escaneo sea más rápido). */
  function warmUp() {
    return worker().then(() => true, () => false);
  }

  global.Scanner = { read, warmUp };
})(self);
