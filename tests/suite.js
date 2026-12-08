import {change, openDB, readData, snapshotScope, transaction} from '../js/database.js';
import {savePatient, saveTasks, setTaskStatus, transitionAdmission} from '../js/model.js';
import {previewCatalog, saveMedication, importCatalog} from '../js/medications.js';
import {localDay, moveDay, overdue} from '../js/time.js';
import {photoBlob, processPhoto, savePhoto} from '../js/photos.js';
import {decodeBackup, exportBackup, restoreBackup} from '../js/backup.js';
import {discoverLegacy, prepareLegacy, migrateLegacy} from '../js/migrations.js';

const results = document.querySelector('#results');
const status = document.querySelector('#result');
const resultsData = [];
const assert = (condition, message) => { if (!condition) throw new Error(message); };
const equals = (actual, expected) => assert(actual === expected,`Esperado ${expected}, obtenido ${actual}`);
const rejects = async action => {
  let rejected = false;
  try { await action(); } catch { rejected = true; }
  assert(rejected,'La operación debía rechazarse.');
};
async function check(name, run) {
  let result;
  try { await run(); result='OK'; } catch (error) {result='FALLO · ' + error.message;}
  resultsData.push({name,result});
  const li = document.createElement('li');
  li.textContent = result + ' · ' + name;
  results.append(li);
}
const wait = async (probe, timeout = 12000) => {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const value = probe();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve,70));
  }
  throw new Error('No llegó el resultado esperado.');
};

if (!['127.0.0.1','localhost'].includes(location.hostname)) {
  status.textContent = 'Las pruebas solo se ejecutan en localhost.';
} else {
  await openDB(() => {});
  const future = moveDay(localDay(),1);
  const state = {};
  const records = name => transaction([name],'readonly',tx => tx.all(name));
  const patient = {name:'Paciente sintético',species:'Gato',ref:'QA-ATV',box:'9',notes:'<b>Texto de QA</b>'};
  const task = {patientId:null,type:'med',medicationId:null,title:'Medicamento QA',day:future,detail:'Texto manual de QA'};
  const frame = document.createElement('iframe');
  frame.title = 'ATV en pruebas';
  frame.width = '390';
  frame.height = '844';

  await check('Crear, editar y releer un paciente sin fotografía',async () => {
    const existing = (await records('patients')).find(p => p.ref === patient.ref);
    state.patient = await savePatient(patient,existing?.id);
    await savePatient({...patient,name:'Paciente QA editado'},state.patient);
    equals((await records('patients')).find(p => p.id === state.patient).name,'Paciente QA editado');
  });
  await check('Galería JPEG, miniatura Blob, cambio y eliminación independientes',async () => {
    const canvas = document.createElement('canvas');
    canvas.width=480; canvas.height=300;
    const context=canvas.getContext('2d'); context.fillStyle='#5945ba'; context.fillRect(0,0,480,300);
    const blob = await new Promise(resolve => canvas.toBlob(resolve,'image/png'));
    const photo=await processPhoto(blob);
    assert(photo.image.size > photo.thumbnail.size,'La miniatura debe ser más ligera.');
    await savePhoto(state.patient,photo);
    await savePhoto(state.patient,photo);
    const savedImage = (await records('photos')).find(p => p.id === state.patient).image;
    equals(photoBlob(savedImage).type,'image/jpeg');
    state.photoMode = savedImage instanceof Blob ? 'Blob nativo' : 'ArrayBuffer de compatibilidad';
    await savePhoto(state.patient,null);
    assert(!(await records('photos')).some(p => p.id === state.patient),'No se quitó la foto.');
    await rejects(() => processPhoto(new Blob(['imagen inválida'],{type:'image/heic'})));
    assert((await records('patients')).some(p => p.id === state.patient),'Falta la ficha tras el error.');
    await savePhoto(state.patient,photo);
  });
  await check('CSV y TXT, comas, punto y coma, BOM, caracteres y duplicados',async () => {
    const csv = previewCatalog('\ufeffCódigo;Nombre\r\n1;"Ácido, QA"\r\n2;"Ácido, QA"\r\n3;\r\n4;Otro',true,[]);
    equals(csv.names.length,2); equals(csv.duplicate,1); equals(csv.invalid,1);
    equals(previewCatalog('Nombre,Código\n"Nombre; QA",1',true,[]).names[0],'Nombre; QA');
    const txt = previewCatalog('Medicamento QA\nÁcido, QA',false,[]);
    assert(txt.names.includes('Ácido, QA'),'El TXT perdió los caracteres.');
    await importCatalog(txt.names);
    state.medicine = (await records('medications')).find(m => m.name === 'Medicamento QA');
    assert(state.medicine,'Falta el medicamento.');
    if (!state.medicine.active) await saveMedication(state.medicine.name,state.medicine.id,true);
  });
  await check('Tres administraciones, duplicados, realización independiente y edición de pendientes',async () => {
    const planned={...task,patientId:state.patient,medicationId:state.medicine.id};
    await rejects(() => saveTasks(planned,['08:00','08:00']));
    await saveTasks(planned,['08:00','14:00','20:00'],null,false,true);
    const first = (await records('tasks')).filter(t => t.patientId === state.patient && t.time === '08:00' && t.status === 'pending').at(-1);
    const siblings = async () => (await records('tasks')).filter(t => t.scheduleId === first.scheduleId).sort((a,b) => a.time.localeCompare(b.time));
    equals((await siblings()).length,3);
    await rejects(() => saveTasks(planned,['08:00']));
    await setTaskStatus(first.id,first,'done',{executionNotes:'Registro QA'});
    const [,second] = await siblings();
    await saveTasks({...planned,detail:'Dosis editada QA'},['14:15'],second,true,true);
    const checked=await siblings();
    equals(checked[0].status,'done'); equals(checked[0].detail,'Texto manual de QA');
    equals(checked[1].time,'14:15'); equals(checked[2].status,'pending');
    equals(checked[2].detail,'Dosis editada QA');
    await saveMedication(state.medicine.name,state.medicine.id,false);
    equals((await siblings())[0].title,'Medicamento QA');
    await setTaskStatus(checked[0].id,checked[0],'pending',{reason:'Corrección QA'});
  });
  await check('Alimentación, paseos, control sin hora, resultado y fechas civiles',async () => {
    for (const [type,title,times] of [['food','Alimento QA',['07:00','16:00']],['walk','Salida QA',['07:30','16:30']],['task','Output QA',['']]]) {
      await saveTasks({patientId:state.patient,day:future,type,title,detail:'Detalle QA'},times,null,false,true);
    }
    const control=(await records('tasks')).find(t => t.title === 'Output QA' && t.status === 'pending');
    await setTaskStatus(control.id,control,'done',{result:'42',unit:'ml'});
    equals((await records('tasks')).find(t => t.id === control.id).unit,'ml');
    assert(overdue({day:moveDay(localDay(),-1),time:'',status:'pending'}),'No detectó una tarea anterior.');
    equals(moveDay('2026-03-29',1),'2026-03-30');
    equals(moveDay('2026-10-25',1),'2026-10-26');
  });
  await check('Alta cancela pendientes futuras y el reingreso crea otro episodio',async () => {
    const before=(await records('patients')).find(p => p.id === state.patient);
    await transitionAdmission(state.patient,before.activeAdmissionId,'Alta QA');
    const old=(await records('tasks')).filter(t => t.admissionId === before.activeAdmissionId);
    assert(old.some(t => t.status === 'cancelled' && t.reason === 'Alta QA'),'Faltan cancelaciones.');
    assert(old.some(t => t.status === 'done'),'Se perdió el historial.');
    equals((await records('patients')).find(p => p.id === state.patient).activeAdmissionId,null);
    await transitionAdmission(state.patient,null);
    assert((await records('patients')).find(p => p.id === state.patient).activeAdmissionId !== before.activeAdmissionId,'El ingreso se reutilizó.');
  });
  await check('Abortar una escritura y simular cuota con datos anteriores intactos',async () => {
    const marker='qa-rollback';
    await rejects(() => change(['patients'],async tx => {
      await tx.add('patients',{id:marker});
      throw new DOMException('Cuota simulada','QuotaExceededError');
    }));
    assert(!(await records('patients')).some(p => p.id === marker),'La escritura se confirmó pese al aborto.');
    assert((await records('patients')).some(p => p.id === state.patient),'Se perdió un paciente previo.');
  });
  await check('Copia cifrada con foto, contraseña incorrecta, corrupción y restauración',async () => {
    const password='contraseña de QA 2026';
    const {file}=await exportBackup(password);
    const container=JSON.parse(await file.text());
    await rejects(() => decodeBackup(container,'incorrecta'));
    await rejects(() => decodeBackup({...container,contents:'AAAA'},password));
    const decoded=await decodeBackup(container,password);
    assert(decoded.photos.some(row => row.id === state.patient && row.image instanceof Blob),'La copia perdió la foto.');
    await rejects(() => restoreBackup({...decoded,tasks:[{id:'rota'}]},'Prueba dañada'));
    assert((await records('patients')).some(p => p.id === state.patient),'El fallo de restauración modificó el estado.');
    await savePhoto(state.patient,null);
    await restoreBackup(decoded,'Prueba automatizada');
    assert((await records('photos')).some(row => row.id === state.patient),'La foto no se restauró.');
    const plain=JSON.parse(await (await exportBackup('')).file.text());
    assert((await decodeBackup(plain,'')).patients.length > 0,'La copia sin cifrar no se pudo abrir.');
  });
  await check('JSON v1.4 conserva IDs, fecha de alta, foto e historial; evita reimportar',async () => {
    const fixture={patients:[{id:'legacyqa',name:'Paciente legado QA',ref:'LEG-QA',species:'Perro',box:'3',notes:'',archived:true,dischargeDate:'2026-10-05',photo:''}],
      meds:['Nombre histórico QA'],tasks:[
        {id:'legacyqadone',patient:'legacyqa',type:'med',title:'Nombre histórico QA',detail:'texto manual',day:'2026-10-04',time:'09:00',notes:'',done:'2026-10-04T07:01:00.000Z',result:'Resultado QA'},
        {id:'legacyqafuture',patient:'legacyqa',type:'walk',title:'Paseo legado QA',detail:'',day:'2026-10-07',time:'12:00',notes:'',done:null,result:''}]};
    const originalPhoto=photoBlob((await records('photos')).find(row => row.id === state.patient)?.image);
    fixture.patients[0].photo=await new Promise((ok,no)=>{const reader=new FileReader();reader.onload=()=>ok(reader.result);reader.onerror=no;reader.readAsDataURL(originalPhoto);});
    localStorage.setItem('atv-v1',JSON.stringify(fixture));
    const legacy = discoverLegacy();
    assert(legacy.readable && legacy.raw,'No se detectó la clave original.');
    localStorage.removeItem('atv-v1');
    const plan=await prepareLegacy(JSON.parse(legacy.raw));
    equals(plan.data.admissions[0].dischargedDay,'2026-10-05');
    equals(plan.data.tasks[0].id,'legacyqadone');
    equals(plan.data.tasks[0].result,'Resultado QA');
    equals(plan.data.tasks[1].status,'cancelled');
    equals(plan.data.photos[0].id,'legacyqa');
    await migrateLegacy(plan);
    assert((await migrateLegacy(plan)).duplicate,'Se importó el mismo archivo dos veces.');
    assert((await records('patients')).some(row => row.id === 'legacyqa'),'No se importó el paciente.');
  });
  await check('Interfaz real a 390 px, ficha, filtro y recarga',async () => {
    frame.src='../';
    document.body.append(frame);
    const doc=await wait(() => frame.contentDocument?.querySelector('#content[aria-busy=false]') ? frame.contentDocument : null);
    const click = selector => {
      const el=doc.querySelector(selector);
      assert(el,'No se encontró ' + selector);
      el.click();
    };
    click('[data-page=patients]');
    await wait(() => doc.querySelector('.patient-card'));
    doc.querySelector('.patient-card').click();
    assert(doc.querySelectorAll('details').length >= 1,'Falta historial de ingresos.');
    click('[data-page=hours]');
    const date=doc.querySelector('input[type=date]');
    date.value=future; date.dispatchEvent(new Event('change'));
    const select=doc.querySelector('select[name=status]');
    select.value='cancelled'; select.dispatchEvent(new Event('change'));
    assert([...doc.querySelectorAll('.task-card')].every(node => node.textContent.includes('Cancelada')),'El filtro de estado falló.');
    assert(doc.documentElement.scrollWidth <= doc.documentElement.clientWidth,'Hay desbordamiento horizontal.');
    frame.contentWindow.location.reload();
    await wait(() => frame.contentDocument?.querySelector('#content[aria-busy=false]'));
    assert((await readData(['patients'])).patients.some(p=>p.id === state.patient),'La recarga no conservó la ficha.');
  });
  await check('Service Worker y manifest con scope de subruta, caché completa',async () => {
    await wait(() => frame.contentDocument?.querySelector('#offline')?.textContent.includes('Preparada'));
    const app = frame.contentWindow;
    const registration = await app.navigator.serviceWorker.getRegistration(app.location.href);
    assert(registration?.active && app.navigator.serviceWorker.controller,'Falta un Service Worker activo para la página.');
    assert(registration.scope.endsWith('/atv/'),'Scope incorrecto.');
    const manifest = await (await fetch('../manifest.webmanifest')).json();
    equals(manifest.scope,'./'); equals(manifest.display,'standalone');
    const cache = (await caches.keys()).find(key => key.startsWith('ATV-Agenda-Veterinaria:' + registration.scope + ':'));
    assert(cache,'No se encontró la versión de caché.');
    const assets=await (await caches.open(cache)).keys();
    assert(assets.length >= 20 && assets.every(r => !/backup\d|patient-photos/.test(r.url)),'Caché incompleta.');
  });
  status.textContent = resultsData.filter(row => row.result === 'OK').length + '/' + resultsData.length + ' pruebas correctas'
    + (state.photoMode ? ' · ' + state.photoMode : '');
  status.dataset.done = 'true';
}
