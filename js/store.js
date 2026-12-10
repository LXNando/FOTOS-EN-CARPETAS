/*
 * Almacenamiento local (IndexedDB) de carpetas, fotos y notas. Todo queda en el teléfono.
 * - nodes: {id, parent, type:'folder'|'photo', name, created, note?, ambiente?}
 * - files: {id, blob, thumb}
 * Los datos de las carpetas se mantienen también en memoria para que la app sea rápida.
 */
(function (global) {
  'use strict';

  const ROOT = 'root';
  const GENERALES = 'Fotos generales';
  let db = null;
  const nodes = new Map();        // id → node
  const kids = new Map();         // parentId → Set(id)

  function req(r) {
    return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  }
  function txDone(t) {
    return new Promise((res, rej) => { t.oncomplete = () => res(); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error); });
  }

  async function open() {
    db = await new Promise((res, rej) => {
      const r = indexedDB.open('fotocarpetas', 1);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('nodes')) d.createObjectStore('nodes', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('files')) d.createObjectStore('files', { keyPath: 'id' });
      };
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    });
    const all = await req(db.transaction('nodes').objectStore('nodes').getAll());
    nodes.clear(); kids.clear();
    for (const n of all) index(n);
  }

  function index(n) {
    nodes.set(n.id, n);
    if (!kids.has(n.parent)) kids.set(n.parent, new Set());
    kids.get(n.parent).add(n.id);
  }
  function unindex(n) {
    nodes.delete(n.id);
    const s = kids.get(n.parent);
    if (s) s.delete(n.id);
  }

  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true });
  /** Clave para comparar nombres: sin mayúsculas, tildes ni espacios. */
  function key(s) {
    return String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, '');
  }

  function get(id) { return nodes.get(id) || null; }
  function childIds(parent) { return Array.from(kids.get(parent) || []); }
  function listDirs(parent) {
    return childIds(parent).map(get).filter((n) => n.type === 'folder').sort((a, b) => collator.compare(a.name, b.name));
  }
  /** Fotos de la carpeta, de la más reciente a la más antigua (como en Android). */
  function listPhotos(parent) {
    return childIds(parent).map(get).filter((n) => n.type === 'photo')
      .sort((a, b) => (b.created - a.created) || collator.compare(b.name, a.name));
  }
  function photosOldestFirst(parent) {
    return listPhotos(parent).reverse();
  }
  function quickCount(id) {
    let d = 0, p = 0;
    for (const c of childIds(id)) { const n = get(c); if (n.type === 'folder') d++; else p++; }
    return { dirs: d, photos: p };
  }
  function deepCount(id) {
    let d = 0, p = 0;
    for (const c of childIds(id)) {
      const n = get(c);
      if (n.type === 'folder') { d++; const x = deepCount(c); d += x.dirs; p += x.photos; } else p++;
    }
    return { dirs: d, photos: p };
  }
  function directNotes(id) {
    let n = 0;
    for (const c of childIds(id)) { const x = get(c); if (x.type === 'photo' && x.note) n++; }
    return n;
  }
  function collectPhotos(id, out = []) {
    for (const d of listDirs(id)) collectPhotos(d.id, out);
    out.push(...photosOldestFirst(id));
    return out;
  }
  /** Carpetas en orden de árbol (sin incluir la carpeta inicial). */
  function walkFolders(id, out = []) {
    for (const d of listDirs(id)) { out.push(d); walkFolders(d.id, out); }
    return out;
  }
  function ancestors(id) {
    const out = [];
    let n = get(id);
    while (n) { out.unshift(n); n = get(n.parent); }
    return out;
  }
  function pathNames(id) { return ancestors(id).map((n) => n.name); }
  function isInside(id, ancestorId) {
    if (ancestorId === ROOT) return true;
    let n = get(id);
    while (n) { if (n.id === ancestorId) return true; n = get(n.parent); }
    return false;
  }
  function findChild(parent, name) {
    const k = key(name);
    return listDirs(parent).find((d) => key(d.name) === k) || null;
  }
  function nameTaken(parent, name, exceptId) {
    const k = String(name).toLowerCase();
    return childIds(parent).some((c) => c !== exceptId && get(c).name.toLowerCase() === k);
  }
  function uniqueName(parent, name, isFolder) {
    let base = name, ext = '';
    if (!isFolder) { const dot = name.lastIndexOf('.'); if (dot > 0) { base = name.slice(0, dot); ext = name.slice(dot); } }
    let t = name, n = 2;
    while (nameTaken(parent, t)) t = base + ' (' + (n++) + ')' + ext;
    return t;
  }

  /** Devuelve un mensaje de error, o null si el nombre es válido (mismas reglas que Android). */
  function validateName(s) {
    if (!s) return 'Escribe un nombre';
    if (s.length > 80) return 'El nombre es demasiado largo';
    if (s.startsWith('.')) return 'El nombre no puede empezar con un punto';
    if (/[\/\\:*?"<>|\u0000-\u001f]/.test(s)) return 'No uses estos caracteres:  / \\ : * ? " < > |';
    return null;
  }

  async function putNode(n) {
    const t = db.transaction('nodes', 'readwrite');
    t.objectStore('nodes').put(n);
    await txDone(t);
    const old = nodes.get(n.id);
    if (old) unindex(old);
    index(n);
    return n;
  }

  async function createFolder(parent, name) {
    const err = validateName(name);
    if (err) throw new Error(err);
    if (nameTaken(parent, name)) throw new Error('Ya existe una carpeta con ese nombre');
    return putNode({ id: uid(), parent, type: 'folder', name, created: Date.now() });
  }
  async function ensureFolder(parent, name) {
    return findChild(parent, name) || createFolder(parent, name);
  }

  function stamp(d) {
    const p = (x) => String(x).padStart(2, '0');
    return d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate()) + '_' + p(d.getHours()) + p(d.getMinutes()) + p(d.getSeconds());
  }

  /** Miniatura cuadrada (para la cuadrícula) a partir de la foto. */
  async function makeThumb(blob, size = 320) {
    const img = await loadImage(blob);
    const s = Math.min(img.width, img.height);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, size, size);
    if (img.close) img.close();
    return { thumb: await canvasBlob(c, 'image/jpeg', 0.8), w: img.width, h: img.height };
  }
  async function loadImage(blob) {
    if (global.createImageBitmap) {
      try { return await createImageBitmap(blob, { imageOrientation: 'from-image' }); } catch (e) { /* se usa <img> */ }
    }
    const url = URL.createObjectURL(blob);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  function canvasBlob(c, type, q) {
    return new Promise((res) => c.toBlob(res, type, q));
  }

  async function addPhoto(parent, blob, when) {
    const d = when || new Date();
    const ext = /png/i.test(blob.type) ? '.png' : '.jpg';
    const name = uniqueName(parent, 'IMG_' + stamp(d) + ext, false);
    const { thumb, w, h } = await makeThumb(blob);
    const n = { id: uid(), parent, type: 'photo', name, created: d.getTime(), note: '', size: blob.size, w, h, mime: blob.type || 'image/jpeg' };
    const t = db.transaction(['nodes', 'files'], 'readwrite');
    t.objectStore('files').put({ id: n.id, blob, thumb });
    t.objectStore('nodes').put(n);
    await txDone(t);
    index(n);
    return n;
  }

  async function getFile(id) {
    return req(db.transaction('files').objectStore('files').get(id));
  }

  async function rename(id, newName) {
    const n = get(id);
    const err = validateName(newName);
    if (err) throw new Error(err);
    let name = newName;
    if (n.type === 'photo') {
      const dot = n.name.lastIndexOf('.');
      if (dot > 0) name = newName + n.name.slice(dot);
    }
    if (name === n.name) return n;
    if (nameTaken(n.parent, name, id)) throw new Error('Ya existe un elemento con ese nombre');
    return putNode(Object.assign({}, n, { name }));
  }

  async function setNote(id, text) {
    const n = get(id);
    return putNode(Object.assign({}, n, { note: String(text || '').trim() }));
  }

  async function markAmbiente(id) {
    const n = get(id);
    if (!n || n.type !== 'folder' || n.ambiente) return;
    await putNode(Object.assign({}, n, { ambiente: true }));
  }

  async function remove(id) {
    const all = [];
    (function walk(x) { all.push(x); for (const c of childIds(x)) walk(c); })(id);
    const t = db.transaction(['nodes', 'files'], 'readwrite');
    for (const x of all) { t.objectStore('nodes').delete(x); t.objectStore('files').delete(x); }
    await txDone(t);
    for (const x of all.reverse()) { const n = get(x); if (n) unindex(n); }
  }

  /** Mueve dentro de destId; si el nombre ya existe lo renombra «Nombre (2)». Devuelve el nodo movido o null. */
  async function moveInto(id, destId) {
    const n = get(id);
    if (!n) return null;
    if (n.parent === destId) return n;
    if (n.type === 'folder' && (destId === id || isInside(destId, id))) return null;
    const name = uniqueName(destId, n.name, n.type === 'folder');
    return putNode(Object.assign({}, n, { parent: destId, name }));
  }

  /** Pide al navegador que no borre los datos aunque falte espacio. */
  async function persist() {
    try { if (navigator.storage && navigator.storage.persist) return await navigator.storage.persist(); } catch (e) { /* */ }
    return false;
  }

  global.Store = {
    ROOT, GENERALES, open, get, childIds, listDirs, listPhotos, photosOldestFirst, quickCount, deepCount, directNotes,
    collectPhotos, walkFolders, ancestors, pathNames, isInside, findChild, uniqueName, validateName, key,
    createFolder, ensureFolder, addPhoto, getFile, rename, setNote, markAmbiente, remove, moveInto, persist,
    loadImage, canvasBlob, stamp,
  };
})(self);
