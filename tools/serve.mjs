import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const mime = {'.html':'text/html','.js':'text/javascript','.css':'text/css','.webmanifest':'application/manifest+json',
  '.png':'image/png','.csv':'text/csv','.json':'application/json','.md':'text/plain'};
const port = Number(process.env.ATV_PORT || 8080);
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url,'http://127.0.0.1');
    if (url.pathname === '/') { res.writeHead(302,{Location:'/atv/'}).end(); return; }
    if (!url.pathname.startsWith('/atv/')) throw new Error('Ruta desconocida');
    const relative = decodeURIComponent(url.pathname.slice(5)) || 'index.html';
    const target = path.resolve(root,relative);
    if (!target.startsWith(root + path.sep)) throw new Error('Ruta fuera del proyecto');
    const content = await readFile(target);
    res.writeHead(200,{'Content-Type':mime[path.extname(target)] || 'application/octet-stream','Cache-Control':'no-store'});
    res.end(content);
  } catch { res.writeHead(404).end('No encontrado'); }
});
server.listen(port,'127.0.0.1',() => console.log(`ATV · http://127.0.0.1:${port}/atv/`));
