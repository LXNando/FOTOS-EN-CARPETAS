/*
 * Exportación a Excel (.xlsx) con el mismo formato que la app Android:
 * hoja «Carpetas» (N° | Nivel 1…N | Notas de las fotos) y hoja «Fotos y notas»
 * (N° | Nivel 1…N | Foto | Fecha | Nota). También texto con tabulaciones para pegar en Excel.
 */
(function (global) {
  'use strict';
  const S = global.Store;
  const TEXT = 0, WRAP = 1, NUM = 2, DATE = 3, GRAY = 4, BOLD = 5, KINDS = 6;
  const HEADER_ROW = 4;

  const cell = (v, kind) => ({ v, kind });
  const levels = (id) => (id === S.ROOT ? [] : S.pathNames(id));
  const pad = (x) => String(x).padStart(2, '0');
  const fmtDate = (ms) => { const d = new Date(ms); return pad(d.getDate()) + '/' + pad(d.getMonth() + 1) + '/' + d.getFullYear() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);

  function baseLabel(base) { return base === S.ROOT ? 'Mis carpetas' : S.get(base).name; }
  function folders(base) { return (base === S.ROOT ? [] : [S.get(base)]).concat(S.walkFolders(base)); }
  function maxDepth(list) { return Math.max(1, ...list.map((d) => levels(d.id).length)); }

  function summary(base) {
    const all = [base].concat(S.walkFolders(base).map((d) => d.id));
    let photos = 0, notes = 0;
    for (const id of all) for (const p of S.listPhotos(id)) { photos++; if (p.note) notes++; }
    return 'Exportado el ' + fmtDate(Date.now()) + '   ·   ' + plural(folders(base).length, 'carpeta', 'carpetas') +
      '   ·   ' + plural(photos, 'foto', 'fotos') + '   ·   ' + plural(notes, 'foto con nota', 'fotos con nota');
  }

  function folderSheet(base) {
    const dirs = folders(base), depth = maxDepth(dirs);
    const s = { name: 'Carpetas', title: 'Registro fotográfico — Carpetas de «' + baseLabel(base) + '»', info: summary(base), headers: [], widths: [], rows: [], band: [] };
    const col = (h, w) => { s.headers.push(h); s.widths.push(w); };
    col('N°', 6);
    for (let i = 1; i <= depth; i++) col('Nivel ' + i, null);
    col('Notas de las fotos', 60);
    let n = 1, band = true, group = null;
    for (const d of dirs) {
      const lv = levels(d.id), g = lv[0] || '';
      if (g !== group) { band = !band; group = g; }
      const r = [cell(n++, NUM)];
      for (let i = 0; i < depth; i++) r.push(i < lv.length ? cell(lv[i], i === lv.length - 1 ? BOLD : GRAY) : cell('', TEXT));
      const notes = S.photosOldestFirst(d.id).map((p) => p.note).filter(Boolean).join('\n');
      r.push(cell(notes, WRAP));
      s.rows.push(r); s.band.push(band);
    }
    return s;
  }

  function photoSheet(base) {
    const dirs = [base].concat(S.walkFolders(base).map((d) => d.id));
    const depth = Math.max(1, ...dirs.map((id) => levels(id).length));
    const s = { name: 'Fotos y notas', title: 'Registro fotográfico — Fotos y notas de «' + baseLabel(base) + '»', info: summary(base), headers: [], widths: [], rows: [], band: [] };
    const col = (h, w) => { s.headers.push(h); s.widths.push(w); };
    col('N°', 6);
    for (let i = 1; i <= depth; i++) col('Nivel ' + i, null);
    col('Foto', null); col('Fecha', 17); col('Nota', 60);
    let n = 1, band = true;
    for (const id of dirs) {
      const photos = S.photosOldestFirst(id);
      if (!photos.length) continue;
      band = !band;
      const lv = levels(id);
      for (const p of photos) {
        const r = [cell(n++, NUM)];
        for (let i = 0; i < depth; i++) r.push(cell(lv[i] || '', TEXT));
        r.push(cell(p.name, TEXT), cell(new Date(p.created), DATE), cell(p.note || '', WRAP));
        s.rows.push(r); s.band.push(band);
      }
    }
    return s;
  }

  function toTsv(s) {
    const lines = [s.headers.join('\t')];
    for (const r of s.rows) {
      lines.push(r.map((c) => (c.v instanceof Date ? fmtDate(c.v.getTime()) : String(c.v))
        .replace(/\t/g, ' ').replace(/\r/g, '').replace(/\n/g, ' | ')).join('\t'));
    }
    return lines.join('\r\n') + '\r\n';
  }

  // ---------- .xlsx ----------

  const XF_HEADER = 1, XF_TITLE = 2, XF_INFO = 3, XF_BODY = 4;
  const bodyXf = (kind, band) => XF_BODY + kind + (band ? KINDS : 0);
  const head = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';

  function esc(s) {
    return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿\r]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function colName(i) {
    let s = ''; i++;
    while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); }
    return s;
  }
  function textCell(ref, text, xf) {
    if (text === '') return '<c r="' + ref + '" s="' + xf + '"/>';
    return '<c r="' + ref + '" s="' + xf + '" t="inlineStr"><is><t xml:space="preserve">' + esc(text) + '</t></is></c>';
  }

  function stylesXml() {
    const border = 'borderId="1" applyBorder="1" applyAlignment="1"';
    const kinds = [
      ['0', '0', '<alignment vertical="top"/>'],
      ['0', '0', '<alignment vertical="top" wrapText="1"/>'],
      ['0', '0', '<alignment horizontal="center" vertical="top"/>'],
      ['0', '164', '<alignment horizontal="center" vertical="top"/>'],
      ['4', '0', '<alignment vertical="top"/>'],
      ['5', '0', '<alignment vertical="top"/>'],
    ];
    let body = '';
    for (let band = 0; band < 2; band++) {
      for (const k of kinds) {
        body += '<xf numFmtId="' + k[1] + '" fontId="' + k[0] + '" fillId="' + (band ? 3 : 0) + '" ' + border + ' applyFont="1"' +
          (band ? ' applyFill="1"' : '') + (k[1] === '0' ? '' : ' applyNumberFormat="1"') + ' xfId="0">' + k[2] + '</xf>';
      }
    }
    return head + '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<numFmts count="1"><numFmt numFmtId="164" formatCode="dd/mm/yyyy hh:mm"/></numFmts>' +
      '<fonts count="6">' +
      '<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="15"/><color rgb="FF1E6F5C"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><i/><sz val="10"/><color rgb="FF6B7780"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><sz val="11"/><color rgb="FF8A969C"/><name val="Calibri"/><family val="2"/></font>' +
      '<font><b/><sz val="11"/><color rgb="FF1F2A30"/><name val="Calibri"/><family val="2"/></font>' +
      '</fonts><fills count="4">' +
      '<fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FF1E6F5C"/><bgColor indexed="64"/></patternFill></fill>' +
      '<fill><patternFill patternType="solid"><fgColor rgb="FFEEF5F2"/><bgColor indexed="64"/></patternFill></fill>' +
      '</fills><borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border>' +
      '<border><left style="thin"><color rgb="FFC9D2D8"/></left><right style="thin"><color rgb="FFC9D2D8"/></right>' +
      '<top style="thin"><color rgb="FFC9D2D8"/></top><bottom style="thin"><color rgb="FFC9D2D8"/></bottom><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="' + (XF_BODY + 2 * KINDS) + '">' +
      '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
      '<xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>' +
      '<xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      '<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
      body + '</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>';
  }

  function widths(s) {
    return s.headers.map((h, c) => {
      if (s.widths[c] != null) return s.widths[c];
      let len = h.length;
      for (const r of s.rows) if (c < r.length) len = Math.max(len, String(r[c].v).length);
      return Math.min(45, Math.max(10, len + 3));
    });
  }
  function rowHeight(r, w) {
    let lines = 1;
    r.forEach((c, i) => {
      if (c.kind !== WRAP) return;
      const per = Math.max(10, Math.floor(w[i] * 1.05));
      const l = String(c.v).split('\n').reduce((s, part) => s + Math.max(1, Math.ceil(part.length / per)), 0);
      lines = Math.max(lines, l);
    });
    return Math.min(409, lines * 15 + 3);
  }

  function sheetXml(s) {
    const w = widths(s), nCols = s.headers.length, last = HEADER_ROW + s.rows.length;
    let x = head + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:' + colName(nCols - 1) + last + '"/>' +
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="' + HEADER_ROW + '" topLeftCell="A' + (HEADER_ROW + 1) +
      '" activePane="bottomLeft" state="frozen"/><selection pane="bottomLeft" activeCell="A' + (HEADER_ROW + 1) +
      '" sqref="A' + (HEADER_ROW + 1) + '"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols>';
    w.forEach((v, c) => { x += '<col min="' + (c + 1) + '" max="' + (c + 1) + '" width="' + v + '" customWidth="1"/>'; });
    x += '</cols><sheetData>';
    x += '<row r="1" ht="24" customHeight="1">' + textCell('A1', s.title, XF_TITLE) + '</row>';
    x += '<row r="2">' + textCell('A2', s.info, XF_INFO) + '</row>';
    x += '<row r="' + HEADER_ROW + '" ht="22" customHeight="1">' + s.headers.map((h, c) => textCell(colName(c) + HEADER_ROW, h, XF_HEADER)).join('') + '</row>';
    s.rows.forEach((r, i) => {
      const rn = HEADER_ROW + 1 + i, ht = rowHeight(r, w);
      x += '<row r="' + rn + '"' + (ht > 18 ? ' ht="' + ht + '" customHeight="1"' : '') + '>';
      r.forEach((c, j) => {
        const ref = colName(j) + rn, xf = bodyXf(c.kind, s.band[i]);
        if (typeof c.v === 'number') x += '<c r="' + ref + '" s="' + xf + '"><v>' + c.v + '</v></c>';
        else if (c.v instanceof Date) {
          const ms = c.v.getTime() - c.v.getTimezoneOffset() * 60000;
          x += '<c r="' + ref + '" s="' + xf + '"><v>' + (ms / 86400000 + 25569).toFixed(6) + '</v></c>';
        } else x += textCell(ref, String(c.v), xf);
      });
      x += '</row>';
    });
    x += '</sheetData><autoFilter ref="A' + HEADER_ROW + ':' + colName(nCols - 1) + last + '"/>' +
      '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.5" header="0.3" footer="0.3"/>' +
      '<pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>';
    return x;
  }

  async function workbook(sheets) {
    const n = sheets.length;
    let ct = head + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>';
    for (let i = 1; i <= n; i++) ct += '<Override PartName="/xl/worksheets/sheet' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>';
    ct += '</Types>';
    let wb = head + '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>';
    sheets.forEach((s, i) => { wb += '<sheet name="' + esc(s.name) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; });
    wb += '</sheets><definedNames>';
    sheets.forEach((s, i) => {
      const q = "'" + esc(s.name.replace(/'/g, "''")) + "'!";
      wb += '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">' + q + '$A$' + HEADER_ROW + ':$' +
        colName(s.headers.length - 1) + '$' + (HEADER_ROW + s.rows.length) + '</definedName>';
      wb += '<definedName name="_xlnm.Print_Titles" localSheetId="' + i + '">' + q + '$' + HEADER_ROW + ':$' + HEADER_ROW + '</definedName>';
    });
    wb += '</definedNames></workbook>';
    let rels = head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">';
    for (let i = 1; i <= n; i++) rels += '<Relationship Id="rId' + i + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + i + '.xml"/>';
    rels += '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
    const entries = [
      { name: '[Content_Types].xml', data: ct },
      { name: '_rels/.rels', data: head + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>' },
      { name: 'xl/workbook.xml', data: wb },
      { name: 'xl/_rels/workbook.xml.rels', data: rels },
      { name: 'xl/styles.xml', data: stylesXml() },
    ];
    sheets.forEach((s, i) => entries.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', data: sheetXml(s) }));
    const blob = await global.Zip.build(entries);
    return new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  global.Xlsx = { folderSheet, photoSheet, toTsv, workbook, baseLabel };
})(self);
