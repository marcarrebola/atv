import {log, readData, schema, snapshot, snapshotScope, stores, transaction} from './database.js';
import {keyFor, types} from './model.js';
import {photoBlob, writePhotos} from './photos.js';
import {localDay, localTime, validDay, validTime} from './time.js';

const utf8 = new TextEncoder();
const decode = new TextDecoder('utf-8', {fatal: true});
const iterations = 600000;
export const MAX_BACKUP = 160 * 1024 * 1024;
const encode = value => {
  const bytes = new Uint8Array(value);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(binary);
};
export const binary = value => {
  if (typeof value !== 'string' || value.length > MAX_BACKUP) throw new Error('Campo binario inválido.');
  return Uint8Array.from(atob(value), char => char.charCodeAt(0));
};
export const fingerprint = async value => encode(await crypto.subtle.digest('SHA-256', utf8.encode(value)));
const derive = async (password, salt) => {
  const material = await crypto.subtle.importKey('raw', utf8.encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2', hash:'SHA-256', salt, iterations}, material,
    {name:'AES-GCM', length:256}, false, ['encrypt', 'decrypt']);
};
const header = encrypted => ({format: 'ATV_BACKUP', version: 1, schema, encrypted});
const aad = utf8.encode(JSON.stringify(header(true)));

export async function exportBackup(password) {
  const data = await readData();
  const changedAt = data.metadata.find(row => row.id === 'changed')?.at || null;
  for (const row of data.photos) {
    row.image = encode(await photoBlob(row.image).arrayBuffer());
    row.thumbnail = encode(await photoBlob(row.thumbnail).arrayBuffer());
  }
  const payload = JSON.stringify(data);
  const contents = JSON.stringify({payload, checksum: await fingerprint(payload)});
  let container;
  if (password) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const cipher = await crypto.subtle.encrypt({name:'AES-GCM', iv, additionalData:aad}, await derive(password, salt), utf8.encode(contents));
    container = {...header(true), kdf:'PBKDF2-SHA-256', iterations, cipher:'AES-256-GCM', salt:encode(salt), iv:encode(iv), contents:encode(cipher)};
  } else container = {...header(false), contents};
  const now = new Date();
  const file = new File([JSON.stringify(container)], `ATV_BACKUP_${localDay(now)}_${localTime(now).replace(':','')}.atvbackup`,
    {type:'application/octet-stream'});
  if (file.size > MAX_BACKUP) throw new Error('La copia supera el límite de exportación de 160 MB.');
  return {file, changedAt};
}

export function inspectContainer(value) {
  if (value?.format !== 'ATV_BACKUP' || value.version !== 1 || value.schema !== schema
    || typeof value.encrypted !== 'boolean' || typeof value.contents !== 'string') {
    throw new Error('Formato o versión de copia de ATV incompatible.');
  }
  return value.encrypted;
}

function jpeg(value) {
  const data = binary(value);
  if (data.length < 4 || data.length > 4 * 1024 * 1024 || data[0] !== 255 || data[1] !== 216
    || data[data.length - 2] !== 255 || data[data.length - 1] !== 217) throw new Error('La copia contiene una fotografía inválida.');
  return new Blob([data], {type:'image/jpeg'});
}

const invalid = () => { throw new Error('La copia contiene registros inválidos o relaciones incompletas.'); };
const str = (value, limit = 4000) => typeof value === 'string' && value.length <= limit;
const id = value => str(value, 200) && /^[a-z\d][a-z\d:._-]*$/i.test(value);
const instant = value => str(value, 30) && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value) && Number.isFinite(Date.parse(value));
const either = (value, predicate) => value === null || predicate(value);
const allowedStatus = ['pending','done','cancelled'];

export function validateData(data) {
  const maps = {};
  for (const name of stores) {
    if (!Array.isArray(data?.[name]) || data[name].length > 150000) invalid();
    const rows = new Map();
    for (const row of data[name]) {
      if (!id(row?.id) || rows.has(row.id)) invalid();
      rows.set(row.id, row);
    }
    maps[name] = rows;
  }
  for (const p of data.patients) {
    if (!str(p.name, 120) || !p.name.trim() || !['Perro','Gato'].includes(p.species) || !str(p.ref,120)
      || !str(p.box,80) || !str(p.notes)) invalid();
    const active = maps.admissions.get(p.activeAdmissionId);
    if (p.activeAdmissionId !== null && (!active || active.patientId !== p.id || active.dischargedDay)) invalid();
  }
  for (const a of data.admissions) {
    const p = maps.patients.get(a.patientId);
    if (!p || !either(a.enteredDay, validDay) || !either(a.dischargedDay, validDay)
      || !either(a.enteredAt, instant) || !either(a.dischargedAt, instant)
      || (!a.dischargedDay && p.activeAdmissionId !== a.id)) invalid();
  }
  const keys = new Set();
  for (const m of data.medications) {
    if (!str(m.name,160) || !m.name.trim() || typeof m.active !== 'boolean' || m.key !== keyFor(m.name) || keys.has(m.key)) invalid();
    keys.add(m.key);
  }
  const planned = row => row && Object.hasOwn(types, row.type) && str(row.title,160) && row.title.trim() && validDay(row.day)
    && ['detail','notes','instructions','route','category'].every(field => str(row[field]));
  for (const s of data.schedules) {
    if (maps.admissions.get(s.admissionId)?.patientId !== s.patientId || !maps.patients.has(s.patientId)
      || !either(s.createdAt, instant) || !planned(s.original) || !Array.isArray(s.original.times)
      || !s.original.times.length || !s.original.times.every(t => t === '' || validTime(t))) invalid();
  }
  for (const t of data.tasks) {
    const s = maps.schedules.get(t.scheduleId);
    if (!planned(t) || !s || s.patientId !== t.patientId || s.admissionId !== t.admissionId
      || !(t.time === '' || validTime(t.time)) || !allowedStatus.includes(t.status) || !instant(t.updatedAt)
      || (t.revision !== undefined && !id(t.revision))
      || (t.status === 'done' ? !instant(t.completedAt) : t.completedAt !== null)
      || !['result','unit','executionNotes'].every(field => str(t[field]))
      || (t.status === 'cancelled' && (!str(t.reason) || !either(t.cancelledAt, instant)))) invalid();
  }
  for (const p of data.photos) {
    if (!maps.patients.has(p.id) || ![p.image, p.thumbnail].every(image => {
      if (!(image instanceof Blob || image instanceof ArrayBuffer)) return false;
      const {type,size} = photoBlob(image);
      return type === 'image/jpeg' && size > 0 && size <= 4 * 1024 * 1024;
    })) invalid();
  }
  for (const row of data.settings) {
    if (row.id === 'preferences' && (!Number.isInteger(row.days) || row.days < 1 || row.days > 365 || !validTime(row.end))) invalid();
  }
  for (const row of data.auditLog) if (!instant(row.at) || !str(row.action,200) || !row.details || typeof row.details !== 'object') invalid();
  for (const row of data.metadata) if ('at' in row && !instant(row.at)) invalid();
  return Object.fromEntries(stores.map(name => [name, data[name]]));
}

export async function decodeBackup(value, password) {
  let contents = value.contents;
  if (inspectContainer(value)) {
    const salt = binary(value.salt), iv = binary(value.iv);
    if (value.kdf !== 'PBKDF2-SHA-256' || value.iterations !== iterations || value.cipher !== 'AES-256-GCM'
      || salt.length !== 16 || iv.length !== 12 || !password) throw new Error('Introduce la contraseña de esta copia cifrada.');
    try {
      contents = decode.decode(await crypto.subtle.decrypt({name:'AES-GCM', iv, additionalData:aad},
        await derive(password, salt), binary(contents)));
    } catch { throw new Error('Contraseña incorrecta o copia cifrada dañada.'); }
  }
  const {payload, checksum} = JSON.parse(contents);
  if (typeof payload !== 'string' || checksum !== await fingerprint(payload)) throw new Error('La comprobación de integridad ha fallado.');
  const data = JSON.parse(payload);
  if (!Array.isArray(data.photos)) invalid();
  for (const row of data.photos) {
    row.image = jpeg(row.image);
    row.thumbnail = jpeg(row.thumbnail);
  }
  return validateData(data);
}

export function restoreBackup(candidate, source) {
  const data = validateData(candidate);
  return writePhotos(data.photos, photos => transaction(snapshotScope, 'readwrite', async tx => {
    await snapshot(tx, 'Antes de restaurar');
    for (const store of stores) {
      await tx.clear(store);
      for (const row of store === 'photos' ? photos : data[store]) await tx.add(store, row);
    }
    await log(tx, 'Restaurar datos', {source});
  }));
}
