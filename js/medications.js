import {change, log, snapshot, snapshotScope, transaction, uid} from './database.js';
import {clean, keyFor} from './model.js';

function readCSV(text, divider) {
  const rows = [];
  let row = [], cell = '', quoted = false, closed = false, invalid = false;
  for (let index = 0; index <= text.length; index++) {
    const ch = text[index] ?? '\n';
    if (quoted) {
      if (ch === '"' && text[index + 1] === '"') { cell += '"'; index++; }
      else if (ch === '"') { quoted = false; closed = true; }
      else if (index === text.length) rows.push({cells: [...row, cell], invalid: true});
      else cell += ch;
      continue;
    }
    if (ch === '"' && !cell.trim() && !closed) { quoted = true; cell = ''; continue; }
    if (ch === divider || ch === '\n' || ch === '\r') {
      row.push(cell.trim());
      cell = '';
      closed = false;
      if (ch === divider) continue;
      if (ch === '\r' && text[index + 1] === '\n') index++;
      rows.push({cells: row, invalid});
      row = [];
      invalid = false;
      continue;
    }
    if ((closed && ch.trim()) || ch === '"') invalid = true;
    cell += ch;
  }
  return rows.filter(r => r.invalid || r.cells.some(Boolean));
}

const isHeader = name => /^(nombre(?: del medicamento)?|medicamentos?|medicaci[oó]n|f[aá]rmacos?)$/i.test(name);
const validName = name => name && name.length <= 160 && !/[\x00-\x1f\x7f\ufffd]/.test(name);
export function previewCatalog(text, csv, existing) {
  text = text.replace(/^\ufeff/, '');
  const seen = new Set(existing.map(m => m.key));
  let rows = text.split(/\r\n|\n|\r/).filter(s => s.trim()).map(s => ({cells: [s.trim()]}));
  if (csv) {
    const variants = [readCSV(text, ','), readCSV(text, ';')];
    rows = variants.find(list => list[0]?.cells.length > 1 && list[0].cells.some(isHeader))
      || variants.find(list => list[0]?.cells.length > 1) || variants[0];
  }
  const header = rows[0]?.cells.findIndex(isHeader) ?? -1;
  const hasHeader = header >= 0 && !rows[0].invalid;
  let duplicate = 0, invalid = 0;
  const names = [], rejected = [];
  for (const [index, row] of rows.entries()) {
    if (index === 0 && hasHeader) continue;
    const name = row.cells[hasHeader ? header : 0];
    if (row.invalid || !validName(name) || (!hasHeader && row.cells.length > 1 && row.cells.slice(1).some(Boolean))) {
      invalid++; rejected.push(index + 1); continue;
    }
    const key = keyFor(name);
    if (seen.has(key)) duplicate++;
    else { seen.add(key); names.push(name); }
  }
  return {names, duplicate, invalid, rejected};
}

export function importCatalog(names) {
  return transaction(snapshotScope, 'readwrite', async tx => {
    const existing = new Set((await tx.all('medications')).map(m => m.key));
    const newRows = [];
    for (const name of names) {
      if (!validName(name)) continue;
      const key = keyFor(name);
      if (existing.has(key)) continue;
      existing.add(key);
      newRows.push({id:uid(), name, key, active:true});
    }
    if (!newRows.length) return 0;
    await snapshot(tx, 'Antes de importar el catálogo');
    for (const row of newRows) await tx.add('medications', row);
    await log(tx, 'Importar catálogo', {count:newRows.length});
    return newRows.length;
  });
}

export function saveMedication(value, id, active = true) {
  const name = clean(value, 160);
  if (!validName(name)) throw new Error('Introduce un nombre de medicamento válido.');
  const key = keyFor(name);
  return change(['medications'], async tx => {
    if (id && !(await tx.get('medications', id))) throw new Error('El medicamento ya no está disponible.');
    if ((await tx.all('medications', 'key', key)).some(row => row.id !== id)) throw new Error('Ese medicamento ya existe en el catálogo, incluidos los desactivados.');
    await tx.put('medications', {id: id || uid(), key, name, active});
    await log(tx, active ? 'Guardar medicamento' : 'Desactivar medicamento');
  });
}

export function exportCatalog(rows) {
  return '\ufeffNombre\r\n' + rows.filter(row => row.active).map(({name}) => {
    const safe = /^[=+@\-]/.test(name) ? "'" + name : name;
    return '"' + safe.replaceAll('"', '""') + '"';
  }).join('\r\n');
}
