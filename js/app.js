/* Fotos en Carpetas — versión web para iPhone (también funciona en Android y computadoras). */
(function () {
  'use strict';
  const S = window.Store;
  const ROOT = S.ROOT;
  const $ = (s) => document.querySelector(s);

  const FOLDER_SVG = '<svg class="ico" viewBox="0 0 24 24"><path fill="#E8A23A" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/><path fill="#F7C46C" d="M2 9h20v9c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2z"/></svg>';
  const FOLDER_NOTE_SVG = '<svg class="ico" viewBox="0 0 24 24"><path fill="#D9661F" d="M10 4H4c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h16c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2h-8l-2-2z"/><path fill="#F28C38" d="M2 9h20v9c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2z"/><rect x="7.2" y="10.5" width="9.6" height="7.6" rx=".8" fill="#fff"/><path fill="#D9661F" d="M9 12.3h6v.9H9zm0 1.9h6v.9H9zm0 1.9h4v.9H9z"/></svg>';

  const state = { current: ROOT, selecting: false, selected: new Set(), items: [] };
  const thumbs = new Map();   // id → objectURL

  // ---------- Utilidades ----------
  function el(tag, props, ...children) {
    const e = document.createElement(tag);
    if (props) for (const [k, v] of Object.entries(props)) {
      if (k === 'class') e.className = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
      else if (v === true) e.setAttribute(k, '');
      else if (v !== false && v != null) e.setAttribute(k, v);
    }
    for (const c of children.flat()) if (c != null && c !== false) e.append(c.nodeType ? c : String(c));
    return e;
  }
  const plural = (n, a, b) => n + ' ' + (n === 1 ? a : b);
  const pref = (k, d) => { try { const v = localStorage.getItem('fc.' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } };
  const setPref = (k, v) => { try { localStorage.setItem('fc.' + k, JSON.stringify(v)); } catch (e) { /* */ } };
  const displayName = (id) => (id === ROOT ? 'Mis carpetas' : S.get(id).name);
  const pathLabel = (id) => ['Mis carpetas'].concat(id === ROOT ? [] : S.pathNames(id)).join(' / ');
  const isStandalone = () => window.navigator.standalone === true || window.matchMedia('(display-mode: standalone)').matches;

  // ---------- Capas: diálogos, hojas, avisos ----------
  const layer = $('#layer');
  function overlay(node, { bottom = false, onDismiss } = {}) {
    $('#toast').hidden = true;   // que el aviso no tape los botones de la ventana
    const bd = el('div', { class: 'backdrop' + (bottom ? ' bottom' : '') }, node);
    bd.addEventListener('click', (e) => { if (e.target === bd) { close(); if (onDismiss) onDismiss(); } });
    layer.append(bd);
    function close() { bd.remove(); }
    return close;
  }

  /** Diálogo: buttons = [{label, kind, onClick → false para no cerrar}] */
  function dialog(title, body, buttons, opts = {}) {
    const box = el('div', { class: 'dialog', role: 'dialog' }, title ? el('h2', null, title) : null,
      el('div', { class: 'body' }, typeof body === 'string' ? el('p', null, body) : body));
    const bar = el('div', { class: 'buttons' });
    let close = null;
    for (const b of buttons) {
      bar.append(el('button', { class: b.kind || '', onclick: async () => { const keep = b.onClick ? await b.onClick() : undefined; if (keep !== false) close(); } }, b.label));
    }
    box.append(bar);
    close = overlay(box, { onDismiss: opts.onDismiss });
    return close;
  }
  function alertBox(title, msg) { return new Promise((res) => dialog(title, msg, [{ label: 'Entendido', kind: 'primary', onClick: res }], { onDismiss: res })); }
  function confirmBox(title, msg, yes, danger) {
    return new Promise((res) => dialog(title, msg, [
      { label: 'Cancelar', onClick: () => res(false) },
      { label: yes, kind: danger ? 'danger' : 'primary', onClick: () => res(true) },
    ], { onDismiss: () => res(false) }));
  }
  function sheet(title, items) {
    const box = el('div', { class: 'sheet' }, title ? el('div', { class: 'sheet-title' }, title) : null);
    let close = null;
    for (const it of items) box.append(el('button', { class: it.danger ? 'danger' : '', onclick: () => { close(); it.onClick(); } }, it.label));
    box.append(el('button', { class: 'cancel', onclick: () => close() }, 'Cancelar'));
    close = overlay(box, { bottom: true });
  }
  function progress(text) {
    const t = el('div', null, text);
    const close = overlay(el('div', { class: 'progress' }, el('div', { class: 'spinner' }), t));
    return { set: (x) => { t.textContent = x; }, close };
  }
  let toastTimer = null;
  function toast(msg, action, ms) {
    const t = $('#toast'), a = $('#toast-action');
    $('#toast-text').textContent = msg;
    a.hidden = !action;
    a.onclick = null;
    if (action) { a.textContent = action.label; a.onclick = () => { t.hidden = true; action.onClick(); }; }
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, ms || (action ? 6500 : 3200));
  }
  function field(label, value, opts = {}) {
    const input = opts.multiline ? el('textarea', { placeholder: opts.placeholder || '' }) :
      el('input', { type: 'text', class: opts.big ? 'big' : '', placeholder: opts.placeholder || '', autocapitalize: opts.caps ? 'characters' : 'sentences', autocomplete: 'off', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' });
    input.value = value || '';
    const err = el('div', { class: 'error', hidden: true });
    const wrap = el('div', { class: 'field' }, label ? el('label', null, label) : null, input, err);
    wrap.input = input;
    wrap.setError = (m) => { err.textContent = m || ''; err.hidden = !m; if (m) input.focus(); };
    return wrap;
  }
  function check(text, on) {
    const i = el('input', { type: 'checkbox' });
    i.checked = !!on;
    const l = el('label', { class: 'check' }, i, el('span', null, text));
    l.input = i;
    return l;
  }
  function askName(title, initial) {
    return new Promise((res) => {
      const f = field('Nombre', initial);
      const ok = () => {
        const v = f.input.value.trim();
        const err = S.validateName(v);
        if (err) { f.setError(err); return false; }
        res(v);
        return true;
      };
      let close = null;
      f.input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && ok()) close(); });
      close = dialog(title, f, [{ label: 'Cancelar', onClick: () => res(null) }, { label: 'Aceptar', kind: 'primary', onClick: ok }], { onDismiss: () => res(null) });
      setTimeout(() => { f.input.focus(); f.input.select(); }, 60);
    });
  }

  // ---------- Pantalla principal ----------
  function render() {
    if (state.current !== ROOT && !S.get(state.current)) state.current = ROOT;
    const cur = state.current, atRoot = cur === ROOT;
    const dirs = S.listDirs(cur), photos = S.listPhotos(cur);
    state.items = dirs.concat(photos);
    for (const id of Array.from(state.selected)) if (!S.get(id) || S.get(id).parent !== cur) state.selected.delete(id);
    if (!state.items.length) state.selecting = false;

    $('#btn-back').hidden = atRoot && !state.selecting;
    if (state.selecting) {
      $('#title').textContent = state.selected.size ? plural(state.selected.size, 'seleccionado', 'seleccionados') : 'Selecciona elementos';
      $('#subtitle').textContent = 'Toca carpetas o fotos para marcarlas';
    } else {
      $('#title').textContent = displayName(cur);
      $('#subtitle').textContent = atRoot ? '' : pathLabel(cur);
    }
    $('#btn-left').textContent = state.selecting ? '✕ Cancelar' : '📁 Carpeta';
    $('#btn-scan').hidden = state.selecting;
    $('#btn-right').textContent = state.selecting ? (state.selected.size ? '📂 Mover (' + state.selected.size + ')' : '📂 Mover') : '📷 Foto';
    $('#btn-right').disabled = state.selecting && !state.selected.size;

    const grid = $('#grid');
    grid.className = 'grid' + (state.selecting ? ' selecting' : '');
    grid.replaceChildren(...state.items.map(cell));
    const empty = $('#empty');
    empty.hidden = state.items.length > 0;
    empty.textContent = atRoot
      ? 'Aún no tienes carpetas.\n\nToca «🔍 Escanear» y fotografía la hoja del ambiente para crear su carpeta automáticamente, o «📁 Carpeta» para crearla a mano.'
      : 'Esta carpeta está vacía.\n\nToca «🔍 Escanear» y fotografía la placa de un equipo para crear sus carpetas de clave y serie, o «📷 Foto» para guardar fotos aquí.';
    loadThumbs();
  }

  function cell(n) {
    const sel = state.selected.has(n.id);
    let c;
    if (n.type === 'folder') {
      const q = S.quickCount(n.id), notes = S.directNotes(n.id);
      let meta = !q.dirs && !q.photos ? 'Vacía' : !q.dirs ? plural(q.photos, 'foto', 'fotos') : !q.photos ? plural(q.dirs, 'carpeta', 'carpetas') : q.photos + ' fotos · ' + q.dirs + ' carp.';
      if (notes) meta = plural(notes, 'foto con nota', 'fotos con nota');
      c = el('div', { class: 'cell folder' + (notes ? ' has-notes' : '') + (sel ? ' selected' : ''), html: notes ? FOLDER_NOTE_SVG : FOLDER_SVG },
        el('div', { class: 'name' }, n.name), el('div', { class: 'meta' }, meta), notes ? el('div', { class: 'badge-notes' }, '📝 ' + notes) : null);
    } else {
      c = el('div', { class: 'cell photo' + (sel ? ' selected' : '') }, el('img', { alt: '', 'data-id': n.id }), n.note ? el('div', { class: 'badge-note' }, '📝') : null);
    }
    c.append(el('div', { class: 'sel-check' }, sel ? '✓' : ''));
    c.dataset.id = n.id;
    return c;
  }

  async function loadThumbs() {
    const imgs = Array.from(document.querySelectorAll('#grid img[data-id]'));
    for (const img of imgs) {
      const id = img.dataset.id;
      if (!thumbs.has(id)) {
        const f = await S.getFile(id);
        if (!f) continue;
        thumbs.set(id, URL.createObjectURL(f.thumb || f.blob));
      }
      if (img.isConnected) img.src = thumbs.get(id);
    }
  }

  function navigate(id) {
    state.current = id;
    state.selecting = false;
    state.selected.clear();
    render();
    $('#content').scrollTop = 0;
  }
  function goUp() {
    if (state.selecting) { exitSelection(); return; }
    const n = S.get(state.current);
    navigate(n ? n.parent : ROOT);
  }

  // Toque y toque largo en la cuadrícula
  (function gridGestures() {
    const grid = $('#grid');
    let timer = null, startX = 0, startY = 0, longFired = false, target = null;
    grid.addEventListener('contextmenu', (e) => e.preventDefault());
    grid.addEventListener('pointerdown', (e) => {
      target = e.target.closest('.cell');
      if (!target) return;
      longFired = false; startX = e.clientX; startY = e.clientY;
      clearTimeout(timer);
      timer = setTimeout(() => {
        longFired = true;
        if (navigator.vibrate) navigator.vibrate(15);
        const n = S.get(target.dataset.id);
        if (!n) return;
        if (state.selecting) toggle(n.id); else showOptions(n);
      }, 480);
    });
    const cancel = () => clearTimeout(timer);
    grid.addEventListener('pointermove', (e) => { if (Math.abs(e.clientX - startX) > 10 || Math.abs(e.clientY - startY) > 10) cancel(); });
    grid.addEventListener('pointerup', cancel);
    grid.addEventListener('pointercancel', cancel);
    grid.addEventListener('click', (e) => {
      const c = e.target.closest('.cell');
      if (!c || longFired) { longFired = false; return; }
      const n = S.get(c.dataset.id);
      if (!n) return;
      if (state.selecting) toggle(n.id); else open(n);
    });
  })();

  function open(n) {
    if (n.type === 'folder') navigate(n.id);
    else openViewer(n.id);
  }

  // ---------- Carpetas ----------
  async function createFolder(parent = state.current) {
    const name = await askName('Nueva carpeta en «' + displayName(parent) + '»', '');
    if (!name) return;
    try {
      await S.createFolder(parent, name);
      render();
      toast('Carpeta «' + name + '» creada');
    } catch (e) { toast(e.message); }
  }

  function showOptions(n) {
    const dir = n.type === 'folder';
    const items = [{ label: dir ? 'Abrir' : 'Ver', onClick: () => open(n) }];
    if (dir) items.push({ label: '📷 Tomar foto aquí', onClick: () => { navigate(n.id); takePhoto(); } });
    else items.push({ label: n.note ? '📝 Editar nota' : '📝 Agregar nota', onClick: () => editNote(n.id) });
    items.push({ label: '📂 Mover a…', onClick: () => move([n.id]) });
    items.push({ label: '☑ Seleccionar varias', onClick: () => startSelection(n.id) });
    items.push({ label: 'Renombrar', onClick: () => rename(n) });
    if (dir) {
      items.push({ label: 'Compartir fotos', onClick: () => sharePhotos(S.photosOldestFirst(n.id)) });
      items.push({ label: '📊 Exportar a Excel', onClick: () => excelOptions(n.id) });
      items.push({ label: '🗜 Descargar como ZIP', onClick: () => exportZip(n.id) });
    } else {
      items.push({ label: 'Compartir / Guardar en Fotos', onClick: () => sharePhotos([n]) });
    }
    items.push({ label: 'Eliminar', danger: true, onClick: () => remove([n.id]) });
    sheet(n.name, items);
  }

  async function rename(n) {
    const dir = n.type === 'folder';
    const dot = n.name.lastIndexOf('.');
    const initial = dir || dot <= 0 ? n.name : n.name.slice(0, dot);
    const name = await askName(dir ? 'Renombrar carpeta' : 'Renombrar foto', initial);
    if (!name) return;
    try { await S.rename(n.id, name); render(); } catch (e) { toast(e.message); }
  }

  function describe(ids) {
    let d = 0, p = 0;
    for (const id of ids) { if (S.get(id).type === 'folder') d++; else p++; }
    if (!d) return plural(p, 'foto', 'fotos');
    if (!p) return plural(d, 'carpeta', 'carpetas');
    return plural(d, 'carpeta', 'carpetas') + ' y ' + plural(p, 'foto', 'fotos');
  }

  async function remove(ids) {
    let inner = 0, anyDir = false, notes = 0;
    for (const id of ids) {
      const n = S.get(id);
      if (n.type === 'folder') { anyDir = true; inner += S.deepCount(id).photos; } else if (n.note) notes++;
    }
    const msg = (anyDir && inner ? 'Las carpetas se borran con todo su contenido (' + plural(inner, 'foto', 'fotos') + ' dentro). ' : '') +
      (notes ? 'También se borrarán sus notas. ' : '') + 'Esta acción no se puede deshacer.';
    const title = ids.length === 1 ? '¿Eliminar «' + S.get(ids[0]).name + '»?' : '¿Eliminar ' + describe(ids) + '?';
    if (!(await confirmBox(title, msg, 'Eliminar', true))) return;
    for (const id of ids) { await S.remove(id); const u = thumbs.get(id); if (u) { URL.revokeObjectURL(u); thumbs.delete(id); } }
    state.selecting = false; state.selected.clear();
    render();
  }

  // ---------- Selección y mover ----------
  function startSelection(firstId) {
    state.selecting = true;
    state.selected.clear();
    if (firstId) state.selected.add(firstId);
    render();
  }
  function exitSelection() { state.selecting = false; state.selected.clear(); render(); }
  function toggle(id) { if (!state.selected.delete(id)) state.selected.add(id); render(); }

  /** Selector de carpeta. hidden = carpetas que no pueden ser destino. Devuelve el id elegido o null. */
  function pickFolder(title, okLabel, start, source, hidden = new Set()) {
    return new Promise((resolve) => {
      let dir = start && (start === ROOT || S.get(start)) ? start : ROOT;
      const path = el('div', { class: 'picker-path' });
      const hint = el('div', { class: 'picker-hint' });
      const list = el('div', { class: 'picker-list' });
      const body = el('div', null, path, hint, list);
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      const close = dialog(title, body, [
        { label: 'Nueva carpeta', kind: 'left', onClick: async () => {
          const name = await askName('Nueva carpeta en «' + displayName(dir) + '»', '');
          if (name) { try { dir = (await S.createFolder(dir, name)).id; refresh(); } catch (e) { toast(e.message); } }
          return false;
        } },
        { label: 'Cancelar', onClick: () => finish(null) },
        { label: okLabel, kind: 'primary', onClick: () => { if (dir === source) return false; finish(dir); } },
      ], { onDismiss: () => finish(null) });
      function refresh() {
        path.textContent = '📂  ' + pathLabel(dir);
        const rows = [];
        if (dir !== ROOT) {
          const up = S.get(dir).parent;
          rows.push(el('button', { onclick: () => { dir = up; refresh(); } }, '⬆   Subir a «' + displayName(up) + '»'));
        }
        const subs = S.listDirs(dir).filter((d) => !hidden.has(d.id));
        for (const d of subs) {
          const notes = S.directNotes(d.id), more = S.quickCount(d.id).dirs > 0;
          rows.push(el('button', { onclick: () => { dir = d.id; refresh(); } }, '📁   ' + d.name + (notes ? '   📝 ' + notes : '') + (more ? '   ›' : '')));
        }
        if (!subs.length) rows.push(el('div', { class: 'empty-row' }, 'No hay subcarpetas aquí.'));
        list.replaceChildren(...rows);
        const here = dir === source;
        const okBtn = body.closest('.dialog').querySelector('.buttons button.primary');
        okBtn.disabled = here;
        okBtn.style.opacity = here ? .4 : 1;
        hint.textContent = here ? 'Ya está en esta carpeta. Toca una carpeta para entrar en ella.'
          : subs.length ? 'Toca una carpeta para entrar, o «' + okLabel + '» para usar esta.' : 'Toca «' + okLabel + '» para usar esta carpeta.';
      }
      refresh();
      void close;
    });
  }

  async function move(ids) {
    if (!ids.length) { toast('Primero marca las carpetas o fotos que quieres mover'); return; }
    const title = ids.length === 1 ? 'Mover «' + S.get(ids[0]).name + '»' : 'Mover ' + describe(ids);
    const source = S.get(ids[0]).parent;
    const hidden = new Set(ids.filter((id) => S.get(id).type === 'folder'));
    const dest = await pickFolder(title, 'Mover aquí', source, source, hidden);
    if (dest == null) return;
    let ok = 0, renamed = 0, failed = 0;
    for (const id of ids) {
      const before = S.get(id).name;
      const m = await S.moveInto(id, dest);
      if (!m) failed++; else { ok++; if (m.name !== before) renamed++; }
    }
    state.selecting = false; state.selected.clear();
    render();
    let msg = ok ? (ok === 1 ? 'Se movió 1 elemento' : 'Se movieron ' + ok + ' elementos') + ' a «' + displayName(dest) + '».' : '';
    if (renamed) msg += ' ' + (renamed === 1 ? '1 se renombró' : renamed + ' se renombraron') + ' porque ya había uno con el mismo nombre.';
    if (failed) msg += ' ' + (failed === 1 ? '1 no se pudo mover.' : failed + ' no se pudieron mover.');
    toast(msg.trim());
  }

  // ---------- Fotos ----------
  function takePhoto() { $('#in-camera').value = ''; $('#in-camera').click(); }
  function addFromGallery() { $('#in-gallery').value = ''; $('#in-gallery').click(); }

  async function savePhotos(files, parent) {
    if (!files.length) return;
    const p = files.length > 1 ? progress('Guardando fotos…') : null;
    let n = 0;
    try {
      for (const f of files) {
        if (p) p.set('Guardando foto ' + (n + 1) + ' de ' + files.length + '…');
        await S.addPhoto(parent, f, files.length > 1 && f.lastModified ? new Date(f.lastModified) : new Date());
        n++;
      }
    } catch (e) {
      alertBox('No se pudo guardar la foto', 'Revisa que el teléfono tenga espacio libre. (' + (e.message || e) + ')');
    } finally { if (p) p.close(); }
    S.persist();
    render();
    if (n) toast((n === 1 ? 'Foto guardada' : n + ' fotos guardadas') + ' en «' + displayName(parent) + '»', { label: '📷 Otra foto', onClick: takePhoto });
  }

  for (const sel of ['#in-camera', '#in-gallery']) {
    $(sel).addEventListener('change', (e) => { const files = Array.from(e.target.files || []); e.target.value = ''; savePhotos(files, state.current); });
  }

  function editNote(id, onSaved) {
    const n = S.get(id);
    const f = field(null, n.note || '', { multiline: true, placeholder: 'Escribe una observación sobre esta foto…' });
    const buttons = [];
    if (n.note) buttons.push({ label: 'Borrar nota', kind: 'danger left', onClick: async () => {
      if (await confirmBox('¿Borrar la nota?', 'Se borrará solo la nota; la foto se conserva.', 'Borrar', true)) {
        await S.setNote(id, ''); render(); if (onSaved) onSaved(); toast('Nota borrada');
      }
    } });
    buttons.push({ label: 'Cancelar' }, { label: 'Guardar', kind: 'primary', onClick: async () => {
      await S.setNote(id, f.input.value); render(); if (onSaved) onSaved(); toast(f.input.value.trim() ? 'Nota guardada' : 'Nota borrada');
    } });
    dialog(n.note ? 'Editar nota' : 'Agregar nota', f, buttons);
    setTimeout(() => f.input.focus(), 60);
  }

  function fileFor(n, blob) { return new File([blob], n.name, { type: blob.type || n.mime || 'image/jpeg', lastModified: n.created }); }

  async function sharePhotos(list) {
    if (!list.length) { toast('No hay fotos para compartir'); return; }
    const files = [];
    for (const n of list) { const f = await S.getFile(n.id); if (f) files.push(fileFor(n, f.blob)); }
    const notes = list.filter((n) => n.note).map((n) => (list.length > 1 ? n.name + ':\n' : '') + n.note).join('\n\n');
    await shareFiles(files, notes, list.length === 1 ? list[0].name : 'Fotos');
  }

  /** Comparte (hoja de iOS: Guardar en Fotos/Archivos, WhatsApp, correo…) o descarga si no se puede. */
  async function shareFiles(files, text, title) {
    const data = { files, title };
    if (text) data.text = text;
    if (navigator.canShare && navigator.canShare({ files })) {
      try { await navigator.share(data); return; } catch (e) {
        if (e.name === 'AbortError') return;
        if (e.name === 'NotAllowedError') {   // se perdió el «toque»: se pide otro
          dialog('Listo para compartir', files.length === 1 ? files[0].name : plural(files.length, 'archivo', 'archivos'), [
            { label: 'Cancelar' }, { label: 'Compartir', kind: 'primary', onClick: () => navigator.share(data).catch(() => {}) }]);
          return;
        }
      }
    }
    for (const f of files) download(f, f.name);
  }
  function download(blob, name) {
    const a = el('a', { href: URL.createObjectURL(blob), download: name });
    document.body.append(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
  }
  /** Para archivos que tardan en prepararse: se ofrece compartir/descargar con un toque nuevo. */
  function offerFile(blob, name, what) {
    const file = new File([blob], name, { type: blob.type });
    const canShare = navigator.canShare && navigator.canShare({ files: [file] });
    const size = blob.size > 1048576 ? (blob.size / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(blob.size / 1024)) + ' KB';
    dialog(what + ' listo', '«' + name + '» (' + size + '). ' + (canShare ? 'Con «Compartir» puedes guardarlo en Archivos, enviarlo por WhatsApp o correo.' : ''), [
      { label: 'Descargar', onClick: () => download(file, name) },
      canShare ? { label: 'Compartir', kind: 'primary', onClick: () => navigator.share({ files: [file], title: name }).catch(() => {}) } : { label: 'Cerrar', kind: 'primary' },
    ]);
  }

  // ---------- Visor ----------
  function openViewer(photoId) {
    const folder = S.get(photoId).parent;
    let list = S.listPhotos(folder);
    let index = Math.max(0, list.findIndex((p) => p.id === photoId));
    let url = null, token = 0;
    const img = el('img', { alt: '' });
    const spin = el('div', { class: 'spinner' });
    const stage = el('div', { class: 'stage' }, img, spin);
    const t1 = el('div', { class: 't1' }), t2 = el('div', { class: 't2' });
    const note = el('div', { class: 'vnote' });
    const act = (e, label, fn) => el('button', { onclick: fn }, el('span', { class: 'e' }, e), label);
    const v = el('div', { class: 'viewer' },
      el('div', { class: 'vtop' }, el('button', { class: 'icon-btn', 'aria-label': 'Cerrar', onclick: () => close(), html: '<svg viewBox="0 0 24 24" style="fill:none;stroke:#fff;stroke-width:2.4;stroke-linecap:round;stroke-linejoin:round"><path d="M15.5 4.5 8 12l7.5 7.5"/></svg>' }),
        el('div', { class: 'titles' }, t1, t2)),
      stage,
      el('div', { class: 'vbottom' }, note, el('div', { class: 'vactions' },
        act('📝', 'Nota', () => editNote(list[index].id, show)),
        act('⬆️', 'Compartir', () => sharePhotos([list[index]])),
        act('📂', 'Mover', moveCurrent),
        act('🗑', 'Eliminar', deleteCurrent),
        act('ⓘ', 'Info', info))));
    layer.append(v);
    const close = () => { if (url) URL.revokeObjectURL(url); v.remove(); render(); };

    async function show(dir = 0) {
      list = S.listPhotos(folder);
      if (!list.length) { close(); return; }
      index = Math.min(index, list.length - 1);
      const n = list[index];
      t1.textContent = (index + 1) + ' de ' + list.length;
      t2.textContent = displayName(folder);
      note.textContent = n.note ? '📝  ' + n.note : '';
      note.hidden = !n.note;
      const my = ++token;
      spin.hidden = false;
      const f = await S.getFile(n.id);
      if (my !== token) return;
      if (url) URL.revokeObjectURL(url);
      url = f ? URL.createObjectURL(f.blob) : '';
      img.src = url;
      resetZoom();
      img.style.opacity = 0;
      img.onload = () => {
        spin.hidden = true;
        img.style.transition = 'opacity .18s';
        img.style.opacity = 1;
        if (dir) { img.animate([{ transform: 'translateX(' + (dir * 25) + '%)' }, { transform: 'none' }], { duration: 180, easing: 'ease-out' }); }
      };
    }
    async function moveCurrent() {
      const n = list[index];
      const dest = await pickFolder('Mover esta foto', 'Mover aquí', folder, folder);
      if (dest == null) return;
      const m = await S.moveInto(n.id, dest);
      if (!m) { toast('No se pudo mover la foto'); return; }
      toast('Foto movida a «' + displayName(dest) + '»');
      show();
    }
    async function deleteCurrent() {
      const n = list[index];
      if (!(await confirmBox('¿Eliminar esta foto?', (n.note ? 'También se borrará su nota. ' : '') + 'Esta acción no se puede deshacer.', 'Eliminar', true))) return;
      await S.remove(n.id);
      show();
    }
    function info() {
      const n = list[index];
      const d = new Date(n.created);
      alertBox(n.name, el('div', null,
        el('p', null, 'Fecha: ' + d.toLocaleString('es-PE', { dateStyle: 'long', timeStyle: 'short' })),
        el('p', null, 'Tamaño: ' + (n.w || '?') + ' × ' + (n.h || '?') + ' px (' + (n.size / 1048576).toFixed(1) + ' MB)'),
        el('p', null, 'Carpeta: ' + pathLabel(folder))));
    }

    // Gestos: deslizar, pellizcar, doble toque, tocar para ocultar barras
    let scale = 1, tx = 0, ty = 0;
    function apply() { img.style.transform = 'translate(' + tx + 'px,' + ty + 'px) scale(' + scale + ')'; }
    function resetZoom() { scale = 1; tx = 0; ty = 0; img.style.transform = ''; }
    function clamp() {
      const w = stage.clientWidth, h = stage.clientHeight;
      if (scale <= 1) { resetZoom(); return; }
      tx = Math.min(0, Math.max(w - w * scale, tx));
      ty = Math.min(0, Math.max(h - h * scale, ty));
      apply();
    }
    const pts = new Map();
    let start = null, lastTap = 0, moved = false;
    stage.addEventListener('pointerdown', (e) => {
      stage.setPointerCapture(e.pointerId);
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      moved = false;
      start = { pts: new Map(pts), scale, tx, ty, t: Date.now() };
    });
    stage.addEventListener('pointermove', (e) => {
      if (!pts.has(e.pointerId) || !start) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const rect = stage.getBoundingClientRect();
      if (pts.size >= 2 && start.pts.size >= 2) {
        const [a, b] = Array.from(pts.values()), [a0, b0] = Array.from(start.pts.values());
        const d = Math.hypot(a.x - b.x, a.y - b.y), d0 = Math.hypot(a0.x - b0.x, a0.y - b0.y) || 1;
        const ns = Math.max(1, Math.min(6, start.scale * d / d0));
        const cx = (a0.x + b0.x) / 2 - rect.left, cy = (a0.y + b0.y) / 2 - rect.top;
        const mx = (a.x + b.x) / 2 - rect.left, my = (a.y + b.y) / 2 - rect.top;
        scale = ns;
        tx = mx - (cx - start.tx) * ns / start.scale;
        ty = my - (cy - start.ty) * ns / start.scale;
        apply(); moved = true;
      } else if (pts.size === 1) {
        const p = pts.values().next().value, p0 = start.pts.values().next().value;
        const dx = p.x - p0.x, dy = p.y - p0.y;
        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) moved = true;
        if (scale > 1) { tx = start.tx + dx; ty = start.ty + dy; apply(); }
        else img.style.transform = 'translateX(' + dx * 0.6 + 'px)';
      }
    });
    const end = (e) => {
      if (!pts.has(e.pointerId)) return;
      const p = pts.get(e.pointerId), p0 = start && start.pts.get(e.pointerId);
      pts.delete(e.pointerId);
      if (pts.size > 0) { start = { pts: new Map(pts), scale, tx, ty, t: Date.now() }; return; }
      if (scale > 1) { clamp(); }
      else if (p0) {
        const dx = p.x - p0.x, dy = p.y - p0.y;
        img.style.transform = '';
        if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4 && start.pts.size === 1) {
          const next = index + (dx < 0 ? 1 : -1);
          if (next >= 0 && next < list.length) { index = next; show(dx < 0 ? 1 : -1); } else toast(dx < 0 ? 'Es la última foto' : 'Es la primera foto');
        }
      }
      if (!moved && start && start.pts.size === 1) {
        const now = Date.now();
        if (now - lastTap < 300) {   // doble toque: zoom
          lastTap = 0;
          const rect = stage.getBoundingClientRect();
          if (scale > 1) resetZoom(); else { scale = 2.5; tx = -(p.x - rect.left) * 1.5; ty = -(p.y - rect.top) * 1.5; clamp(); }
        } else {
          lastTap = now;
          setTimeout(() => { if (lastTap === now) v.classList.toggle('chrome-hidden'); }, 300);
        }
      }
      start = null;
    };
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    show();
  }

  // ---------- Escanear (hoja del ambiente / placa del equipo) ----------
  function looksLikeClave(name) { return /^[A-Z]{1,3}\s?-\s?\d{1,4}[A-Z]?$/.test(window.OcrParser.norm(name).trim()); }
  /** Busca hacia arriba la carpeta del ambiente; null si no hay indicios (igual que en Android). */
  function ambienteOf(current, clave) {
    const ck = S.key(clave);
    for (let d = S.get(current); d; d = S.get(d.parent)) {
      if (d.ambiente) return d.id;
      if (ck && S.key(d.name) === ck) return d.parent;
      if (looksLikeClave(d.name)) return d.parent;
      if (S.findChild(d.id, S.GENERALES)) return d.id;
      if (S.listDirs(d.id).some((c) => looksLikeClave(c.name))) return d.id;
    }
    return null;
  }
  function sheetBase(current) { const a = ambienteOf(current, ''); return a ? S.get(a).parent : current; }
  function plateAmbiente(current, clave) { return ambienteOf(current, clave) || current; }

  function startScan() { $('#in-scan').value = ''; $('#in-scan').click(); }
  $('#in-scan').addEventListener('change', async (e) => {
    const file = (e.target.files || [])[0];
    e.target.value = '';
    if (!file) return;
    const p = progress('Preparando el lector de texto…');
    let r = null;
    try {
      if (!window.Tesseract) throw new Error('El lector de texto aún no está listo');
      r = await window.Scanner.read(file, (t) => p.set(t));
    } catch (err) {
      console.error(err);
      toast('No se pudo leer el texto de la foto. Puedes escribir los datos a mano.');
    } finally { p.close(); }
    r = r || window.OcrParser.newResult();
    if (r.isSheet) showSheetDialog(r, file); else showPlateDialog(r, file);
  });

  function locRow(title, ref, onChange) {
    const p = el('div', { class: 'path' }, pathLabel(ref.id));
    const wrap = el('div', { class: 'field' }, el('label', null, title), el('div', { class: 'loc' }, p,
      el('button', { onclick: async () => {
        const d = await pickFolder('Elegir carpeta', 'Elegir esta', ref.id, null);
        if (d != null) { ref.id = d; p.textContent = pathLabel(d); if (onChange) onChange(); }
      } }, 'Cambiar')));
    return wrap;
  }
  function rawSection(raw) {
    if (!raw) return null;
    const body = el('div', { class: 'raw', hidden: true }, raw);
    const t = el('button', { class: 'raw-toggle', onclick: () => { body.hidden = !body.hidden; t.textContent = body.hidden ? 'Ver texto leído ▾' : 'Ocultar texto leído ▴'; } }, 'Ver texto leído ▾');
    return el('div', null, t, body);
  }

  function showSheetDialog(r, file) {
    const base = { id: sheetBase(state.current) };
    const code = field('Código del ambiente', r.ambiente, { big: true, caps: true });
    const extra = [r.ambienteNombre ? 'Ambiente: ' + r.ambienteNombre : '', r.upss ? 'UPSS: ' + r.upss : ''].filter(Boolean).join('\n');
    const upssName = r.upss ? 'UPSS ' + r.upss : '';
    const upssBox = upssName && base.id !== ROOT && S.key(S.get(base.id).name) === S.key(upssName) ? null
      : upssName ? check('Ponerlo dentro de la carpeta «' + upssName + '»', !!S.findChild(base.id, upssName)) : null;
    const saveBox = check('Guardar esta foto en «' + S.GENERALES + '»', pref('scanSaveSheet', true));
    const clavesBox = r.claves.length ? check('Crear también las carpetas de las claves de la tabla (' + r.claves.length + '): ' + r.claves.join(', '), false) : null;
    const body = el('div', null,
      r.ambiente ? null : el('p', { class: 'info' }, 'No se encontró el código del ambiente en la foto. Escríbelo:'),
      code, extra ? el('p', { class: 'info', style: 'white-space:pre-line' }, extra) : null,
      locRow('Se creará dentro de', base), upssBox, saveBox, clavesBox, rawSection(r.raw));
    dialog('📋  Hoja del ambiente', body, [
      { label: 'Es una placa', kind: 'left', onClick: () => { const x = window.OcrParser.newResult(); x.raw = r.raw; showPlateDialog(x, file); } },
      { label: 'Cancelar' },
      { label: 'Crear carpeta', kind: 'primary', onClick: async () => {
        const c = code.input.value.trim().toUpperCase();
        const err = S.validateName(c);
        if (err) { code.setError(err); return false; }
        let parent = base.id;
        if (upssBox && upssBox.input.checked) parent = (await S.ensureFolder(parent, upssName)).id;
        const existed = S.findChild(parent, c);
        const amb = existed || await S.createFolder(parent, c);
        await S.markAmbiente(amb.id);
        if (clavesBox && clavesBox.input.checked) for (const k of r.claves) await S.ensureFolder(amb.id, k);
        if (saveBox.input.checked) await S.addPhoto((await S.ensureFolder(amb.id, S.GENERALES)).id, file);
        setPref('scanSaveSheet', saveBox.input.checked);
        S.persist();
        navigate(amb.id);
        toast(existed ? 'El ambiente «' + amb.name + '» ya existía: se abrió.' : 'Ambiente «' + amb.name + '» creado.');
      } },
    ]);
  }

  function showPlateDialog(r, file) {
    const amb = { id: plateAmbiente(state.current, r.clave) };
    const msg = !r.clave && !r.serie ? 'No se pudo leer la clave ni la serie. Escríbelas, o cancela y toma la foto más de cerca y con buena luz.'
      : !r.clave || !r.serie ? 'Revisa los datos: no se pudo leer ' + (!r.clave ? 'la clave.' : 'la serie.') : 'Revisa que la clave y la serie estén bien leídas:';
    const clave = field('Clave (código del equipo)', r.clave, { big: true, caps: true });
    const serie = field('Serie', r.serie, { big: true, caps: true });
    const preview = el('div', { class: 'preview' });
    const upd = () => { preview.textContent = 'Se creará:  ' + pathLabel(amb.id) + '  /  ' + (clave.input.value.trim().toUpperCase() || '…') + '  /  ' + (serie.input.value.trim().toUpperCase() || '…'); };
    clave.input.addEventListener('input', upd);
    serie.input.addEventListener('input', upd);
    const saveBox = check('Guardar la foto de la placa en la carpeta de la serie', pref('scanSavePlate', true));
    const camBox = check('Luego fotografiar el equipo', pref('scanCamera', true));
    const body = el('div', null, el('p', { class: 'info' }, msg), clave, serie, locRow('Ambiente', amb, upd), preview, saveBox, camBox, rawSection(r.raw));
    upd();
    dialog('🏷️  Placa del equipo', body, [
      { label: 'Es una hoja', kind: 'left', onClick: () => { const x = window.OcrParser.newResult(); x.isSheet = true; x.raw = r.raw; showSheetDialog(x, file); } },
      { label: 'Cancelar' },
      { label: 'Crear carpetas', kind: 'primary', onClick: async () => {
        const c = clave.input.value.trim().toUpperCase(), s = serie.input.value.trim().toUpperCase();
        const e1 = S.validateName(c), e2 = S.validateName(s);
        if (e1) { clave.setError(e1); return false; }
        if (e2) { serie.setError(e2); return false; }
        const claveDir = await S.ensureFolder(amb.id, c);
        const existed = S.findChild(claveDir.id, s);
        const serieDir = existed || await S.createFolder(claveDir.id, s);
        if (amb.id !== ROOT) await S.markAmbiente(amb.id);
        if (saveBox.input.checked) await S.addPhoto(serieDir.id, file);
        setPref('scanSavePlate', saveBox.input.checked);
        setPref('scanCamera', camBox.input.checked);
        S.persist();
        navigate(serieDir.id);
        const txt = existed ? 'La serie «' + serieDir.name + '» ya existía: se abrió.' : 'Creado: ' + claveDir.name + ' / ' + serieDir.name;
        if (camBox.input.checked) {
          dialog('✅  ' + claveDir.name + ' / ' + serieDir.name, txt + '\n\nAhora toma las fotos del equipo; se guardarán en esta carpeta.', [
            { label: 'Ahora no' }, { label: '📷 Fotografiar el equipo', kind: 'primary', onClick: takePhoto }]);
        } else toast(txt);
      } },
    ]);
  }

  // ---------- Excel y ZIP ----------
  function excelOptions(base) {
    sheet('Exportar «' + displayName(base) + '» a Excel', [
      { label: '📋  Copiar lista de carpetas (para pegar en Excel)', onClick: () => copyForExcel(base, false) },
      { label: '📋  Copiar lista de fotos y notas', onClick: () => copyForExcel(base, true) },
      { label: '📊  Crear archivo Excel (.xlsx)', onClick: () => makeExcel(base) },
    ]);
  }
  async function copyForExcel(base, photos) {
    const s = photos ? window.Xlsx.photoSheet(base) : window.Xlsx.folderSheet(base);
    if (!s.rows.length) { toast(photos ? 'No hay fotos para copiar' : 'No hay carpetas para copiar'); return; }
    const tsv = window.Xlsx.toTsv(s);
    try {
      await navigator.clipboard.writeText(tsv);
    } catch (e) {
      const ta = el('textarea', { style: 'position:fixed;opacity:0' });
      ta.value = tsv; document.body.append(ta); ta.select();
      try { document.execCommand('copy'); } catch (x) { /* */ }
      ta.remove();
    }
    alertBox('Lista copiada', 'Se copiaron ' + plural(s.rows.length, photos ? 'foto' : 'carpeta', photos ? 'fotos' : 'carpetas') +
      ' con sus columnas (' + s.headers.slice(0, 3).join(', ') + '…).\n\nEn Excel, toca la celda donde quieres que empiece la tabla y pega. Cada dato se ubicará en su propia celda.');
  }
  async function makeExcel(base) {
    const p = progress('Creando el Excel…');
    try {
      const blob = await window.Xlsx.workbook([window.Xlsx.folderSheet(base), window.Xlsx.photoSheet(base)]);
      p.close();
      offerFile(blob, 'Carpetas - ' + displayName(base) + '.xlsx', 'Excel');
    } catch (e) { p.close(); toast('No se pudo crear el Excel'); }
  }

  async function exportZip(base) {
    const photos = S.collectPhotos(base);
    const folders = S.walkFolders(base);
    if (!photos.length && !folders.length) { toast('La carpeta está vacía'); return; }
    const rootName = displayName(base);
    const rel = (id) => {
      const names = id === ROOT ? [] : S.pathNames(id);
      const baseNames = base === ROOT ? [] : S.pathNames(base);
      return [rootName].concat(names.slice(baseNames.length)).join('/');
    };
    const entries = [{ name: rootName + '/' }];
    for (const f of folders) entries.push({ name: rel(f.id) + '/', date: new Date(f.created) });
    for (const n of photos) {
      entries.push({ name: rel(n.parent) + '/' + n.name, lazy: n.id, date: new Date(n.created) });
      if (n.note) entries.push({ name: rel(n.parent) + '/' + n.name.replace(/\.[^.]+$/, '') + '.txt', data: n.note, date: new Date(n.created) });
    }
    const p = progress('Creando ZIP…');
    try {
      for (const e of entries) if (e.lazy) { const f = await S.getFile(e.lazy); e.data = f ? f.blob : ''; }
      let i = 0;
      const blob = await window.Zip.build(entries, (d, t) => { if (++i % 5 === 0) p.set('Agregando ' + d + ' de ' + t + '…'); });
      p.close();
      offerFile(blob, rootName + '.zip', 'ZIP');
    } catch (e) { p.close(); alertBox('No se pudo crear el ZIP', 'Puede que no haya memoria suficiente para tantas fotos. Prueba con una carpeta más pequeña.'); }
  }

  // ---------- Menú ----------
  function showMenu() {
    if (state.selecting) {
      sheet(null, [
        { label: '📂 Mover a…', onClick: () => move(Array.from(state.selected)) },
        { label: state.selected.size === state.items.length ? 'Desmarcar todo' : 'Seleccionar todo', onClick: () => {
          if (state.selected.size === state.items.length) state.selected.clear(); else state.items.forEach((n) => state.selected.add(n.id));
          render();
        } },
        { label: 'Eliminar seleccionados', danger: true, onClick: () => { if (state.selected.size) remove(Array.from(state.selected)); } },
      ]);
      return;
    }
    const atRoot = state.current === ROOT;
    const items = [
      { label: '📁 Nueva carpeta', onClick: () => createFolder() },
      { label: '🖼 Agregar fotos de la galería', onClick: addFromGallery },
    ];
    if (state.items.length) items.push({ label: '☑ Seleccionar varias (mover)', onClick: () => startSelection(null) });
    items.push(
      { label: atRoot ? '📊 Exportar lista a Excel' : '📊 Exportar esta carpeta a Excel', onClick: () => excelOptions(state.current) },
      { label: atRoot ? '🗜 Respaldar todo en un ZIP' : '🗜 Descargar esta carpeta como ZIP', onClick: () => exportZip(state.current) },
      { label: 'ℹ️ ¿Dónde se guardan las fotos?', onClick: storageInfo });
    sheet(null, items);
  }

  async function storageInfo() {
    let used = '', persisted = false;
    try {
      const est = await navigator.storage.estimate();
      used = (est.usage / 1048576).toFixed(0) + ' MB usados de unos ' + (est.quota / 1073741824).toFixed(1) + ' GB disponibles para la app.';
      persisted = navigator.storage.persisted ? await navigator.storage.persisted() : false;
    } catch (e) { /* */ }
    const total = S.collectPhotos(ROOT).length;
    alertBox('¿Dónde se guardan las fotos?', el('div', null,
      el('p', null, 'Todo se guarda dentro de esta app, en tu teléfono. No usa internet ni sube nada a ningún servidor.'),
      el('p', null, plural(total, 'foto guardada', 'fotos guardadas') + '. ' + used),
      isStandalone() ? null : el('p', null, el('b', null, 'Importante: '), 'estás usando la app desde Safari. Instálala con Compartir › «Agregar a pantalla de inicio» y úsala siempre desde ese ícono: lo que guardes en Safari no aparece en la app instalada.'),
      el('p', null, 'Carpetas de color naranja con 📝: contienen directamente fotos con notas.'),
      el('p', null, el('b', null, 'Respaldo: '), 'si borras la app de la pantalla de inicio o los datos de Safari, se borran las fotos. Usa «Respaldar todo en un ZIP» de vez en cuando y guárdalo en Archivos o iCloud.' + (persisted ? ' (Almacenamiento protegido: activado.)' : ''))));
  }

  // ---------- Botones ----------
  $('#btn-back').addEventListener('click', goUp);
  $('#btn-menu').addEventListener('click', showMenu);
  $('#btn-left').addEventListener('click', () => (state.selecting ? exitSelection() : createFolder()));
  $('#btn-right').addEventListener('click', () => (state.selecting ? move(Array.from(state.selected)) : takePhoto()));
  $('#btn-scan').addEventListener('click', startScan);
  window.addEventListener('popstate', () => { /* sin historial propio */ });

  // ---------- Instalación y actualización ----------
  function setupInstallBanner() {
    const b = $('#install-banner');
    const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    b.hidden = isStandalone() || pref('installDismissed', false) || !isIOS;
    $('#install-close').addEventListener('click', () => { b.hidden = true; setPref('installDismissed', true); });
  }
  function setupServiceWorker() {
    if (!('serviceWorker' in navigator)) return;
    navigator.serviceWorker.register('sw.js').then((reg) => {
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        if (!w) return;
        w.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) {
            toast('Hay una versión nueva de la app', { label: 'Actualizar', onClick: () => { updating = true; w.postMessage('skipWaiting'); } }, 15000);
          }
        });
      });
    }).catch(() => { /* sin modo sin conexión */ });
    // Solo se recarga cuando la persona eligió «Actualizar» (no en la primera visita).
    let updating = false, reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => { if (updating && !reloaded) { reloaded = true; location.reload(); } });
  }

  async function init() {
    try {
      await S.open();
    } catch (e) {
      document.body.innerHTML = '<p style="padding:24px">No se pudo abrir el almacenamiento de la app. Si estás en modo privado de Safari, ábrela en modo normal.</p>';
      return;
    }
    render();
    setupInstallBanner();
    setupServiceWorker();
  }
  window.__app = { state, render, navigate, ambienteOf, sheetBase, plateAmbiente };
  init();
})();
