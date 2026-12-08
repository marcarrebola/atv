import {createHash} from 'node:crypto';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const files = ['index.html','manifest.webmanifest','css/styles.css','templates/medicamentos.csv'];
for (const dir of ['js','icons']) {
  for (const name of (await readdir(path.join(root,dir))).sort()) files.push(dir + '/' + name);
}
const hashes = {};
for (const file of files) hashes[file] = createHash('sha256').update(await readFile(path.join(root,file))).digest('hex');
const worker = path.join(root,'sw.js');
const previous = await readFile(worker,'utf8');
const next = previous.replace(/(\/\* precache:start \*\/ )[\s\S]*?( \/\* precache:end \*\/)/, '$1' + JSON.stringify(hashes,null,2) + '$2');
if (process.argv.includes('--check')) {
  if (previous !== next) throw new Error('Las huellas de precarga no coinciden. Ejecuta node tools/release.mjs.');
} else await writeFile(worker,next);
