import {fingerprint, binary, validateData} from './backup.js';
import {log, snapshot, snapshotScope, stores, transaction} from './database.js';
import {keyFor, types} from './model.js';
import {processPhoto, writePhotos} from './photos.js';
import {validDay, validTime} from './time.js';

const legacyKey = 'atv-v1';
export function discoverLegacy() {
  try { return {raw:localStorage.getItem(legacyKey), readable:true}; }
  catch { return {raw:null, readable:false}; }
}
const oldId = id => typeof id === 'string' && /^[a-z0-9]{1,120}$/.test(id);
const text = (value, max = 4000) => {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > max) throw new Error('El JSON antiguo contiene un campo de texto inválido.');
  return value;
};
const bad = message => { throw new Error('Copia ATV v1.4: ' + message); };
const normalizedInstant = value => {
  if (!value) return null;
  if (typeof value !== 'string' || !Number.isFinite(Date.parse(value))) bad('fecha de realización inválida.');
  return new Date(value).toISOString();
};

export async function prepareLegacy(value) {
  if (!value || !['patients','meds','tasks'].every(name => Array.isArray(value[name]) && value[name].length <= 150000)) bad('faltan pacientes, medicamentos o tareas.');
  const data = Object.fromEntries(stores.map(name => [name, []]));
  const patients = new Map(), taskIds = new Set(), medicineKeys = new Set();
  const issues = [];
  for (const p of value.patients) {
    if (!oldId(p?.id) || patients.has(p.id) || !['Gato','Perro'].includes(p.species)
      || typeof p.archived !== 'boolean' || !text(p.name,120).trim()) bad('paciente inválido o identificador duplicado.');
    if (p.archived && !validDay(p.dischargeDate)) bad('hay un alta sin fecha válida.');
    const admission = {id:'legacy:' + p.id, patientId:p.id, enteredDay:null, enteredAt:null,
      dischargedDay:p.archived ? p.dischargeDate : null, dischargedAt:null};
    patients.set(p.id, admission);
    data.admissions.push(admission);
    data.patients.push({id:p.id, name:p.name, ref:text(p.ref,120), box:text(p.box,80), notes:text(p.notes), species:p.species,
      activeAdmissionId:p.archived ? null : admission.id});
    if (p.photo) {
      try {
        const [prefix, contents] = p.photo.split(',');
        if (prefix !== 'data:image/jpeg;base64' || !contents) throw new Error();
        const source = new Blob([binary(contents)], {type:'image/jpeg'});
        data.photos.push({id:p.id, ...await processPhoto(source)});
      } catch {
        issues.push('Foto ilegible del paciente ' + p.id + '. Se conserva el original en el archivo de origen.');
      }
    }
  }
  for (const name of value.meds) {
    const trimmed = text(name,160).trim();
    const key = keyFor(trimmed);
    if (!key || medicineKeys.has(key)) { issues.push('Nombre vacío o duplicado en el catálogo antiguo.'); continue; }
    medicineKeys.add(key);
    data.medications.push({id:'legacy:' + (await fingerprint(key)).replace(/[^a-zA-Z0-9]/g,'_'), name:trimmed, key, active:true});
  }
  for (const t of value.tasks) {
    if (!oldId(t?.id) || taskIds.has(t.id) || !patients.has(t.patient) || !Object.hasOwn(types, t.type)
      || !validDay(t.day) || !(t.time === '' || validTime(t.time)) || !text(t.title,160).trim()) bad('tarea inválida, duplicada o sin paciente.');
    taskIds.add(t.id);
    const a = patients.get(t.patient);
    const fields = {type:t.type, title:t.title, detail:text(t.detail), day:t.day, notes:text(t.notes), instructions:'', category:'', route:''};
    const scheduleId = 'legacy:' + t.id;
    const completedAt = normalizedInstant(t.done);
    const cancelled = !completedAt && a.dischargedDay && t.day >= a.dischargedDay;
    const updatedAt = completedAt || new Date().toISOString();
    data.schedules.push({id:scheduleId, admissionId:a.id, patientId:t.patient, createdAt:null, original:{...fields, times:[t.time]}});
    data.tasks.push({id:t.id, patientId:t.patient, admissionId:a.id, scheduleId, ...fields, time:t.time,
      completedAt, updatedAt, status:completedAt ? 'done' : cancelled ? 'cancelled' : 'pending',
      result:text(t.result), unit:'', executionNotes:'',
      ...(cancelled ? {reason:'Archivada por el alta registrada en ATV v1.4', cancelledAt:null} : {})});
  }
  return {data:validateData(data), issues, marker:'legacy-import:' + (await fingerprint(JSON.stringify(value))).replace(/[^a-zA-Z0-9]/g,'_')};
}

export function migrateLegacy({data, marker}) {
  return writePhotos(data.photos, photos => transaction(snapshotScope, 'readwrite', async tx => {
    if (await tx.get('metadata', marker)) return {duplicate:true};
    await snapshot(tx, 'Antes de importar ATV v1.4');
    const dropped = new Set();
    const counts = {patients:0, admissions:0, medications:0, schedules:0, tasks:0, photos:0};
    for (const row of data.patients) {
      if (await tx.get('patients', row.id)) dropped.add(row.id);
      else { await tx.add('patients', row); counts.patients++; }
    }
    for (const store of ['admissions','medications','schedules','tasks','photos']) {
      for (const row of store === 'photos' ? photos : data[store]) {
        if (dropped.has(row.patientId || (store === 'photos' ? row.id : null))) continue;
        if (store === 'medications' && (await tx.all(store, 'key', row.key)).length) continue;
        if (await tx.get(store, row.id)) {
          if (store === 'medications') continue;
          bad('hay un identificador en conflicto. La importación se ha cancelado por completo.');
        }
        await tx.add(store, row); counts[store]++;
      }
    }
    await tx.put('metadata', {id:marker, at:new Date().toISOString(), counts});
    await log(tx, 'Importar ATV v1.4', {counts, existingPatients:dropped.size});
    return {counts, existingPatients:dropped.size};
  }));
}
