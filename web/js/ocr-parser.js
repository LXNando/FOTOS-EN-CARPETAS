/*
 * Interpreta el texto leído (OCR) de dos tipos de foto:
 *  - la hoja del ambiente: «CÓDIGO DEL AMBIENTE: A3-123» (+ UPSS, nombre y claves de la tabla);
 *  - la placa o sticker del equipo: «CÓDIGO: M-14» y «SERIE: 082.37 - 09».
 * Misma lógica que OcrParser.java de la app Android. Sin «lookbehind» para funcionar en iPhones antiguos.
 */
(function (global) {
  'use strict';

  const CODIGO = 'C[O0Q]D[I1L|!][GC6][O0Q]';
  const AMBIENTE_CODE = new RegExp(CODIGO + '\\s*(?:D[E3]\\s*L?\\s*)?AMB[I1L|]ENTE\\s*[:;.,]?\\s*' +
    '([A-Z0-9](?:[A-Z0-9]|\\s*[.\\-–—]\\s*(?=[A-Z0-9]))*)');
  const AMBIENTE_NAME = new RegExp('(^|[^A-Z])AMB[I1L|]ENTE\\s*[:;]\\s*([^|:;]+?)\\s*(?:\\||' + CODIGO + '|PISO|$)');
  const UPSS = /\bU\s*P\s*S\s*S?\s*[:;]\s*([^|:;]+?)\s*(?:\||AMB|$)/;
  const CODE_LABEL = new RegExp(CODIGO + '(?!\\s*(?:D[E3]\\s*L?\\s*)?AMB)(?:\\s*(?:DEL)?\\s*(?:EQUIPO|BIEN|PATRIMONIAL))?');
  const SERIE_LABEL = /(?:N(?:RO|°|º|O)?\.?\s*(?:DE\s*)?)?S[E3]R[I1L|][E3]\b|\bSERIAL\b|\bN\s*\/\s*S\b|\bS\s*\/\s*N\b/;
  const CLAVE = /(^|[^A-Z0-9])([A-Z]{1,3})\s*[-–—_]\s*([0-9OIL|]{1,4})([A-Z]?)(?![A-Z0-9])/;
  const CLAVE_STRICT = /(^|[^A-Z0-9.])([A-Z]{1,2})-(\d{2,4}[A-Z]?)(?![A-Z0-9.\-])/g;
  const SERIE_VALUE = /[A-Z0-9]+(?:\s*[.\-–—·•,_/]\s*[A-Z0-9]+)*/;
  const SERIE_FALLBACK = /(^|[^A-Z0-9.])([0-9O]{2,4}(?:\s*[.\-–—·•]\s*[0-9O]{1,4}){2,})(?![0-9])/;

  function newResult() {
    return { isSheet: false, ambiente: '', ambienteNombre: '', upss: '', claves: [], clave: '', serie: '', raw: '' };
  }

  function score(r) {
    if (r.isSheet) return r.ambiente ? 2 : 0;
    return (r.clave ? 1 : 0) + (r.serie ? 1 : 0);
  }

  /** Mayúsculas y sin tildes, con la misma longitud que el texto en mayúsculas. */
  function norm(s) {
    const up = String(s || '').toUpperCase();
    let out = '';
    for (const ch of up) {
      if (ch.length !== 1) { out += ch; continue; }
      const d = ch.normalize('NFD');
      const base = d.charAt(0);
      out += (/[A-Z]/.test(base) || base.charCodeAt(0) < 128) ? base : ch;
    }
    return out;
  }

  function original(row, normRow, start, end) {
    const up = String(row).toUpperCase();
    return (up.length === normRow.length ? up : normRow).substring(start, end);
  }

  function stripLead(s) {
    return s.replace(/^[\s:;.,'"=\-–—>]+/, '').trim();
  }

  function fixDigits(s) {
    return s.replace(/O/g, '0').replace(/[IL|]/g, '1');
  }

  function fixDigitsNear(s) {
    const c = s.split('');
    const isD = (x) => x !== undefined && (/[0-9]/.test(x) || x === '.' || x === '-');
    for (let i = 0; i < c.length; i++) {
      if ('OIL|'.indexOf(c[i]) < 0) continue;
      const prev = i > 0 && isD(c[i - 1]);
      const next = i + 1 < c.length && isD(c[i + 1]);
      const edge = (i === 0 && next) || (i === c.length - 1 && prev);
      if ((prev && next) || edge) c[i] = c[i] === 'O' ? '0' : '1';
    }
    return c.join('');
  }

  function findClave(s) {
    const m = CLAVE.exec(stripLead(s));
    if (!m) return '';
    return m[2] + '-' + fixDigits(m[3]) + m[4];
  }

  function cleanAmbiente(s) {
    let t = s.replace(/\s+/g, '').replace(/[–—]/g, '-');
    if (t.length > 1) t = t.charAt(0) + fixDigitsNear(t.substring(1));
    return t.replace(/[.\-]+$/, '');
  }

  /** Serie tal como está impresa: respeta cada signo y solo quita espacios. */
  function cleanSerie(s) {
    let t = s.replace(/\s+/g, '');
    t = fixDigitsNear(t);
    t = t.replace(/[–—]/g, '-').replace(/[·•]/g, '.');
    return t.replace(/^[.\-\/,_]+|[.\-\/,_]+$/g, '');
  }

  /** Une las líneas que están a la misma altura (etiqueta y valor suelen venir separados). */
  function rows(lines) {
    const sorted = lines.filter((l) => String(l.text || '').trim())
      .map((l) => Object.assign({}, l, { cy: (l.top + l.bottom) / 2, h: Math.max(1, l.bottom - l.top) }))
      .sort((a, b) => a.cy - b.cy);
    const groups = [];
    for (const l of sorted) {
      let best = null;
      for (const g of groups) {
        const avg = g.reduce((s, x) => s + x.cy, 0) / g.length;
        const tol = 0.55 * Math.max(g[0].h, l.h);
        if (Math.abs(avg - l.cy) <= tol) { best = g; break; }
      }
      if (!best) { best = []; groups.push(best); }
      best.push(l);
    }
    return groups.map((g) => g.sort((a, b) => a.left - b.left).map((l) => String(l.text).trim()).join(' '));
  }

  function parse(lines) {
    const rs = rows(lines);
    const r = newResult();
    r.raw = rs.join('\n').trim();
    const up = rs.map(norm);

    for (const u of up) {
      const m = AMBIENTE_CODE.exec(u);
      if (m) {
        const code = cleanAmbiente(m[1]);
        if (code) { r.isSheet = true; r.ambiente = code; break; }
      }
    }
    if (r.isSheet) {
      up.forEach((u, i) => {
        if (!r.ambienteNombre) {
          const m = AMBIENTE_NAME.exec(u);
          if (m) {
            const start = m.index + m[1].length + m[0].slice(m[1].length).indexOf(m[2]);
            r.ambienteNombre = original(rs[i], u, start, start + m[2].length).trim();
          }
        }
        if (!r.upss) {
          const m = UPSS.exec(u);
          if (m) {
            const start = m.index + m[0].indexOf(m[1]);
            r.upss = original(rs[i], u, start, start + m[1].length).trim();
          }
        }
      });
      const seen = new Set();
      for (const u of up) {
        if (AMBIENTE_CODE.test(u)) continue;
        CLAVE_STRICT.lastIndex = 0;
        let m;
        while ((m = CLAVE_STRICT.exec(u)) !== null) {
          const k = m[2] + '-' + m[3];
          if (!seen.has(k)) { seen.add(k); r.claves.push(k); }
          CLAVE_STRICT.lastIndex = m.index + m[0].length;
        }
      }
      return r;
    }

    for (let i = 0; i < up.length && !r.clave; i++) {
      const lm = CODE_LABEL.exec(up[i]);
      if (!lm) continue;
      const after = up[i].substring(lm.index + lm[0].length);
      let c = findClave(after);
      if (!c && i + 1 < up.length && !stripLead(after)) c = findClave(up[i + 1]);
      r.clave = c;
    }
    for (let i = 0; i < up.length && !r.serie; i++) {
      const lm = SERIE_LABEL.exec(up[i]);
      if (!lm) continue;
      let after = stripLead(up[i].substring(lm.index + lm[0].length));
      if (!after && i + 1 < up.length) after = stripLead(up[i + 1]);
      const vm = SERIE_VALUE.exec(after);
      if (vm) r.serie = cleanSerie(vm[0]);
    }
    if (!r.serie) {
      for (const u of up) {
        const m = SERIE_FALLBACK.exec(u);
        if (m) { r.serie = cleanSerie(m[2]); break; }
      }
    }
    if (!r.clave) {
      for (const u of up) {
        CLAVE_STRICT.lastIndex = 0;
        const m = CLAVE_STRICT.exec(u);
        if (m) { r.clave = m[2] + '-' + m[3]; break; }
      }
    }
    return r;
  }

  const api = { parse, score, norm, cleanSerie, rows, newResult };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.OcrParser = api;
})(typeof self !== 'undefined' ? self : this);
