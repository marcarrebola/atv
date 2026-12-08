import {log, snapshot, snapshotScope, transaction} from './database.js';

let buffersRequired = false;
export const photoBlob = image => image instanceof Blob ? image : new Blob([image], {type:'image/jpeg'});

// Some WebKit storage contexts reject native Blob cloning in IndexedDB.
export async function writePhotos(rows, commit) {
  const asBuffers = async () => {
    const converted = [];
    for (const row of rows) {
      converted.push({...row,image:await photoBlob(row.image).arrayBuffer(),thumbnail:await photoBlob(row.thumbnail).arrayBuffer()});
    }
    return commit(converted);
  };
  if (!rows.length) return commit(rows);
  if (buffersRequired) return asBuffers();
  try { return await commit(rows); }
  catch (error) {
    if (error?.name !== 'UnknownError' || !/preparing blob\/file/i.test(error.message)) throw error;
    buffersRequired = true;
    return asBuffers();
  }
}

function decode(url) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const finish = error => {
      clearTimeout(timer);
      img.onload = img.onerror = null;
      if (error) {
        img.removeAttribute('src');
        reject(error);
      } else resolve(img);
    };
    const timer = setTimeout(() => finish(new Error('Se agotó el tiempo de lectura de la foto.')), 12000);
    img.onload = () => finish();
    img.onerror = () => finish(new Error('Este navegador no pudo leer la foto. Prueba con JPEG o PNG.'));
    img.src = url;
  });
}

function compress(img, longest, quality) {
  const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
  if (!Number.isFinite(scale)) throw new Error('La imagen está vacía.');
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
  const context = canvas.getContext('2d');
  if (!context) throw new Error('El navegador no pudo preparar la imagen.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(img, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('La compresión no terminó.')), 12000);
    canvas.toBlob(blob => {
      clearTimeout(timer);
      canvas.width = canvas.height = 1;
      if (blob?.type === 'image/jpeg' && blob.size) resolve(blob);
      else reject(new Error('La foto no se pudo comprimir.'));
    }, 'image/jpeg', quality);
  });
}

export async function processPhoto(file) {
  if (!file?.size || file.size > 40 * 1024 * 1024) throw new Error('Selecciona una foto de hasta 40 MB.');
  if (file.type === 'image/svg+xml' || /\.svgz?$/i.test(file.name || '')) throw new Error('Selecciona una fotografía JPEG, PNG, HEIC u otro formato raster.');
  const url = URL.createObjectURL(file);
  try {
    const img = await decode(url);
    if (img.naturalWidth * img.naturalHeight > 65000000) throw new Error('La resolución de esta foto es demasiado alta.');
    const [image, thumbnail] = await Promise.all([compress(img, 896, .8), compress(img, 144, .72)]);
    return {image, thumbnail};
  } finally { URL.revokeObjectURL(url); }
}

export function savePhoto(id, photo) {
  return writePhotos(photo ? [{...photo,id}] : [], rows => transaction(snapshotScope,'readwrite',async tx => {
    if (!(await tx.get('patients', id))) throw new Error('El paciente ya no está disponible.');
    if (await tx.get('photos',id)) await snapshot(tx,photo ? 'Antes de sustituir una foto' : 'Antes de quitar una foto');
    if (photo) await tx.put('photos', rows[0]);
    else await tx.remove('photos', id);
    await log(tx, photo ? 'Guardar foto' : 'Quitar foto', {patientId: id});
  }));
}
