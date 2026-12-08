export const stores = ['patients', 'admissions', 'medications', 'schedules', 'tasks', 'photos', 'settings', 'auditLog', 'metadata'];
export const schema = 1;
const snapshots = 'backupSnapshots';
const indexes = {
  admissions: ['patientId'], schedules: ['admissionId'],
  tasks: ['day', 'patientId', 'admissionId', 'scheduleId'],
  medications: ['key']
};
let connection;
export let writes = 0;

export function openDB(report) {
  if (connection) return connection;
  connection = new Promise((resolve, reject) => {
    const request = indexedDB.open('ATV_Agenda_Veterinaria_DB', schema);
    request.onupgradeneeded = () => {
      for (const name of [...stores, snapshots]) {
        if (request.result.objectStoreNames.contains(name)) continue;
        const store = request.result.createObjectStore(name, {keyPath: 'id'});
        for (const key of indexes[name] || []) {
          store.createIndex(key, key, {unique: name === 'medications'});
        }
      }
    };
    request.onblocked = () => report('Cierra las otras ventanas de ATV para abrir la base de datos.');
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        report('La base de datos ha cambiado. Recarga ATV antes de continuar.');
      };
      db.onclose = () => report('La base de datos se cerró. Vuelve a abrir ATV para continuar.');
      report('');
      resolve(db);
    };
  });
  return connection;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function transaction(names, mode, action) {
  const writing = mode === 'readwrite';
  if (writing) writes++;
  try {
    const db = await connection;
    const tx = db.transaction(names, mode);
    const completion = new Promise((resolve, reject) => {
      tx.oncomplete = resolve;
      tx.onabort = () => reject(tx.error || new Error('La transacción se ha cancelado.'));
    });
    completion.catch(() => {});
    const store = name => tx.objectStore(name);
    const api = {
      get: (name, id) => requestResult(store(name).get(id)),
      all: (name, index, key) => requestResult(index ? store(name).index(index).getAll(key) : store(name).getAll()),
      put: (name, row) => requestResult(store(name).put(row)),
      add: (name, row) => requestResult(store(name).add(row)),
      remove: (name, id) => requestResult(store(name).delete(id)),
      clear: name => requestResult(store(name).clear())
    };
    try {
      const result = await action(api);
      await completion;
      return result;
    } catch (error) {
      try { tx.abort(); } catch { /* La transacción ya terminó. */ }
      await completion.catch(() => {});
      throw error;
    }
  } finally {
    if (writing) writes--;
  }
}

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), x => x.toString(16).padStart(2, '0')).join('');
}

export async function readStores(tx, names = stores) {
  return Object.fromEntries(await Promise.all(names.map(async name => [name, await tx.all(name)])));
}

export function readData(names = stores) {
  return transaction(names, 'readonly', tx => readStores(tx, names));
}

export async function log(tx, action, details = {}) {
  const at = new Date().toISOString();
  await tx.add('auditLog', {id: uid(), at, action, details});
  await tx.put('metadata', {id: 'changed', at});
}

export function change(names, action) {
  return transaction([...new Set([...names, 'auditLog', 'metadata'])], 'readwrite', action);
}

const retention = 3;
export async function snapshot(tx, reason, onlyIfDue = false) {
  const now = new Date();
  const existing = (await tx.all(snapshots)).sort((a, b) => b.at.localeCompare(a.at));
  if (onlyIfDue) {
    const changed = await tx.get('metadata', 'changed');
    if (!changed || (existing[0] && (existing[0].at >= changed.at || now - new Date(existing[0].at) < 86400000))) return;
  }
  const data = await readStores(tx);
  await tx.add(snapshots, {id: uid(), at: now.toISOString(), reason, data});
  for (const row of existing.slice(retention - 1)) await tx.remove(snapshots, row.id);
}

export const snapshotScope = [...stores, snapshots];
export const periodicSnapshot = () => transaction(snapshotScope, 'readwrite', tx => snapshot(tx, 'Copia periódica', true));
export const listSnapshots = () => transaction([snapshots], 'readonly', async tx =>
  (await tx.all(snapshots)).map(({id, at, reason}) => ({id, at, reason})).sort((a, b) => b.at.localeCompare(a.at)));
export const readSnapshot = id => transaction([snapshots], 'readonly', tx => tx.get(snapshots, id));
