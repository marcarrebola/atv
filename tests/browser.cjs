const {createServer} = require('node:http');
const {readFile} = require('node:fs/promises');
const path = require('node:path');
const assert = require('node:assert/strict');
const playwright = require('playwright');

const root = path.resolve(__dirname,'..');
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css',
  '.webmanifest':'application/manifest+json','.png':'image/png','.csv':'text/csv'};
const engine = process.argv[2] || 'chromium';
let serveUpdate = false;
let networkPaused = false;
const server = createServer(async (req,res) => {
  try {
    if (networkPaused) { req.socket.destroy(); return; }
    const url = new URL(req.url,'http://127.0.0.1');
    if (!url.pathname.startsWith('/atv/')) throw new Error('Ruta desconocida');
    const target = path.resolve(root,decodeURIComponent(url.pathname.slice(5)) || 'index.html');
    if (!target.startsWith(root + path.sep)) throw new Error('Ruta desconocida');
    let data = await readFile(target);
    if (serveUpdate && target === path.join(root,'sw.js')) {
      data = data.toString('utf8').replace(/const release = '([^']+)';/,"const release = '$1-qa';");
    }
    res.writeHead(200,{'Content-Type':mime[path.extname(target)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(data);
  } catch { res.writeHead(404).end(); }
});

async function main() {
  await new Promise((resolve,reject) => {server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const url = `http://127.0.0.1:${server.address().port}/atv/`;
  const options = engine === 'chromium' && process.env.ATV_CHROME
    ? {executablePath:process.env.ATV_CHROME,args:['--disable-gpu','--disable-software-rasterizer','--disable-gpu-sandbox']}
    : {};
  const browser = await playwright[engine].launch(options);
  try {
    const context = await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,locale:'es-ES',timezoneId:'Europe/Madrid'});
    await context.addInitScript(() => {
      if (!navigator.storage) return;
      Object.defineProperty(navigator.storage,'persisted',{value:async () => false});
      Object.defineProperty(navigator.storage,'persist',{value:async () => false});
    });
    const suite = await context.newPage();
    suite.on('pageerror',error => console.error(error.message));
    await suite.goto(url + 'tests/index.html');
    try { await suite.locator('#result[data-done=true]').waitFor({timeout:45000}); }
    catch (error) { console.error(await suite.locator('body').innerText()); throw error; }
    const results = await suite.locator('#results li').allTextContents();
    for (const result of results) console.log(result);
    console.log(await suite.locator('#result').textContent());
    assert(results.length && results.every(result => result.startsWith('OK')), 'Fallos en la suite de navegador');
    await suite.close();

    const page = await context.newPage();
    const jsErrors = [];
    page.on('pageerror',error => jsErrors.push(error.message));
    const offline = page.locator('#offline');
    const ready = () => offline.filter({hasText:/Preparada|Sin conexión · agenda disponible/}).waitFor();
    await page.goto(url);
    await ready();
    await page.getByRole('button',{name:'+ Paciente',exact:true}).click();
    await page.getByLabel('Nombre',{exact:true}).fill('Paciente de formulario QA');
    await page.getByLabel('Box / jaula').fill('12');
    await page.getByLabel('Elegir desde la galería').setInputFiles({
      name:'foto.heic',mimeType:'image/heic',buffer:Buffer.from('Imagen de prueba incompatible')
    });
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await page.locator('#notice').filter({hasText:/Ficha guardada.*foto/i}).waitFor();
    assert.equal(await page.locator('#heading').textContent(),'Paciente de formulario QA');
    await page.getByRole('button',{name:'Editar ficha y foto'}).click();
    await page.getByLabel('Elegir desde la galería').setInputFiles(path.join(root,'icons','icon-192.png'));
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await page.getByRole('img',{name:'Foto de Paciente de formulario QA'}).waitFor();
    console.log('OK · Formulario móvil guarda sin imagen compatible y permite añadir una foto después');

    await page.getByRole('button',{name:'Ajustes',exact:true}).click();
    await page.getByText('Persistencia concedida',{exact:true}).waitFor();
    const request = page.getByRole('button',{name:'Solicitar almacenamiento persistente'});
    if (await request.isEnabled()) {
      await request.click();
      await page.locator('#notice').filter({hasText:'no ha concedido'}).waitFor();
      console.log('OK · Storage API denegada con agenda operativa');
    } else {
      await page.getByText('No disponible',{exact:true}).first().waitFor();
      console.log('OK · Solicitud de Storage API indisponible con agenda operativa');
    }
    await page.getByRole('button',{name:'Pegar lista'}).click();
    await page.getByLabel('Un medicamento por línea').fill('Medicación sintética de formulario');
    await page.getByRole('button',{name:'Revisar lista'}).click();
    await page.getByRole('button',{name:'Confirmar importación'}).click();
    await page.locator('#notice').filter({hasText:'medicamentos añadidos'}).waitFor();
    await page.getByRole('button',{name:'Agenda',exact:true}).click();
    await page.getByRole('button',{name:'+ Añadir tarea'}).click();
    await page.locator('#modal').getByLabel('Paciente',{exact:true}).selectOption({label:'Paciente de formulario QA · Box 12'});
    await page.getByLabel('Buscar medicamento').fill('sintética de formulario');
    await page.getByLabel('Medicamento',{exact:true}).selectOption({label:'Medicación sintética de formulario'});
    await page.getByLabel('Dosis prescrita').fill('Dosis manual QA');
    const hour = page.getByLabel('Hora programada',{exact:true});
    await hour.fill('08:00');
    await page.getByRole('button',{name:'+ Añadir otra hora'}).click();
    await hour.nth(1).fill('14:00');
    await page.getByRole('button',{name:'+ Añadir otra hora'}).click();
    await hour.nth(2).fill('20:00');
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await page.locator('#notice').filter({hasText:'Tareas guardadas: 3'}).waitFor();
    const med = page.locator('.task-card').filter({hasText:'Medicación sintética de formulario'});
    assert.equal(await med.count(),3);
    await med.first().getByRole('button',{name:'Registrar'}).click();
    await page.getByLabel('Confirmo la realización en el paciente indicado').check();
    await page.getByRole('button',{name:'Confirmar realización'}).click();
    await page.locator('#notice').filter({hasText:'Realización guardada'}).waitFor();
    assert.equal(await med.locator('.state-realizada').count(),1);
    if (process.env.ATV_SCREENSHOT) await page.screenshot({path:process.env.ATV_SCREENSHOT});
    console.log('OK · Búsqueda móvil, dosis manual y realización independiente de tres horarios');

    // Servidor inaccesible en ambos motores; pérdida de conexión emulada además en Chromium.
    networkPaused = true;
    if (engine === 'chromium') await context.setOffline(true);
    const coldStart = async () => {
      await page.goto('about:blank');
      await page.goto(url);
    };
    await coldStart();
    await ready();
    await page.getByRole('button',{name:'+ Paciente',exact:true}).click();
    await page.getByLabel('Nombre',{exact:true}).fill('Paciente sin red QA');
    await page.getByRole('button',{name:'Guardar',exact:true}).click();
    await page.locator('#heading').filter({hasText:'Paciente sin red QA'}).waitFor();
    await coldStart();
    await ready();
    await page.getByRole('button',{name:'Pacientes',exact:true}).click();
    await page.getByRole('button',{name:/Paciente sin red QA/}).waitFor();
    await context.setOffline(false);
    networkPaused = false;
    console.log('OK · Arranque, escritura y segunda apertura con el servidor inaccesible');

    await page.getByRole('button',{name:'Ajustes',exact:true}).click();
    await page.getByRole('button',{name:'Exportar copia completa'}).click();
    const secret='Contraseña de formulario QA';
    await page.getByLabel('Contraseña (mínimo 10 caracteres)',{exact:true}).fill(secret);
    await page.getByLabel('Repite la contraseña').fill(secret);
    await page.getByRole('button',{name:'Preparar archivo'}).click();
    const [download] = await Promise.all([page.waitForEvent('download'),page.getByRole('button',{name:'Descargar archivo'}).click()]);
    const file = await readFile(await download.path());
    await page.getByLabel('Confirmo que he guardado el archivo en un lugar seguro').check();
    await page.getByRole('button',{name:'Registrar copia guardada'}).click();
    await page.locator('#notice').filter({hasText:'Copia externa anotada'}).waitFor();
    await page.getByLabel('Importar copia de ATV o JSON v1.4').setInputFiles({
      name:'ATV_BACKUP_QA.atvbackup',mimeType:'application/octet-stream',buffer:file
    });
    await page.getByLabel('Contraseña',{exact:true}).fill('incorrecta');
    await page.getByRole('button',{name:'Validar copia'}).click();
    await page.locator('#modal').getByRole('alert').filter({hasText:'Contraseña incorrecta'}).waitFor();
    await page.getByLabel('Contraseña',{exact:true}).fill(secret);
    await page.getByRole('button',{name:'Validar copia'}).click();
    await page.getByLabel('Confirmo el reemplazo de los datos activos').check();
    await page.getByRole('button',{name:'Restaurar datos'}).click();
    await page.locator('#notice').filter({hasText:'Copia restaurada'}).waitFor();
    await page.getByRole('button',{name:'Hoy',exact:true}).click();
    console.log('OK · Exportación de archivo cifrado, contraseña errónea y restauración desde el selector de archivos');

    const extra = await context.newPage();
    await extra.goto(url);
    await extra.getByRole('heading',{name:'Mi jornada'}).waitFor();
    const scopePrefix='ATV-Agenda-Veterinaria:' + url + ':';
    const originalCache = await page.evaluate(async prefix => (await caches.keys()).find(key => key.startsWith(prefix)),scopePrefix);
    assert(originalCache,'Falta la caché inicial.');
    serveUpdate = true;
    await page.evaluate(async () => (await navigator.serviceWorker.getRegistration()).update().then(() => {}));
    const update = page.getByRole('button',{name:'Actualizar ahora'});
    await update.waitFor();
    await page.evaluate(() => {
      document.querySelectorAll('.patient-card')[0].click();
      Array.from(document.querySelectorAll('#content button')).find(b => b.textContent === 'Editar ficha y foto').click();
      document.querySelector('#modal input[name=name]').value = 'Formulario abierto QA';
      document.querySelector('#apply-update').click();
    });
    assert.equal(await page.locator('#modal').evaluate(node => node.open),true);
    assert.match(await page.locator('#notice').textContent(),/Termina el formulario/);
    await page.getByRole('button',{name:'Cancelar',exact:true}).click();
    await update.click();
    await page.locator('#notice').filter({hasText:'Cierra las otras ventanas'}).waitFor();
    await extra.close();
    await Promise.all([page.waitForNavigation(),update.click()]);
    await ready();
    await page.getByRole('button',{name:'Pacientes',exact:true}).click();
    await page.getByRole('button',{name:/Paciente sin red QA/}).waitFor();
    assert(await page.evaluate(async () => (await caches.keys()).some(key => /-qa$/.test(key))));
    assert(!await page.evaluate(async key => (await caches.keys()).includes(key),originalCache));
    console.log('OK · Actualización espera el formulario y las otras ventanas, cambia de caché y conserva IndexedDB');

    await page.evaluate(() => new Promise((resolve,reject) => {
      const request = indexedDB.open('ATV_Agenda_Veterinaria_DB',2);
      request.onupgradeneeded = () => request.result.createObjectStore('qaUpgrade');
      request.onerror = () => reject(request.error);
      request.onsuccess = () => { request.result.close(); resolve(true); };
    }));
    await page.locator('#db-status').filter({hasText:'La base de datos ha cambiado'}).waitFor();
    assert(await page.evaluate(() => new Promise((resolve,reject) => {
      const request = indexedDB.open('ATV_Agenda_Veterinaria_DB',2);
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const db = request.result;
        const row = db.transaction('patients').objectStore('patients').getAll();
        row.onsuccess = () => {db.close();resolve(row.result.some(p => p.name === 'Paciente sin red QA'));};
        row.onerror = () => {db.close();reject(row.error);};
      };
    })));
    assert.deepEqual(jsErrors,[]);
    console.log('OK · Cambio de versión de IndexedDB, cierre de conexión antigua y datos conservados');
    console.log(`APROBADO · ${engine} ${browser.version()}`);
  } finally { await browser.close(); }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
}).finally(() => server.close());
