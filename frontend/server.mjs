import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';

const port = Number(process.env.PORT || 3001);
const root = new URL('.', import.meta.url).pathname;
const apiOrigin = process.env.API_ORIGIN || 'http://localhost:8000';
const contentTypes = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };

createServer(async (req, res) => {
  try {
    if (req.url.startsWith('/api/')) {
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      const upstream=await fetch(`${apiOrigin}${req.url}`,{method:req.method,headers:{'content-type':req.headers['content-type']||'application/json'},body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
      res.writeHead(upstream.status,{'content-type':upstream.headers.get('content-type')||'application/json'});
      res.end(Buffer.from(await upstream.arrayBuffer()));
      return;
    }
    const pathname = new URL(req.url, 'http://localhost').pathname;
    const file = pathname === '/' ? 'index.html' : normalize(pathname).replace(/^[/\\]+/, '');
    const body = await readFile(join(root, file));
    res.writeHead(200, {'content-type':contentTypes[extname(file)] || 'application/octet-stream'});
    res.end(body);
  } catch (error) {
    if (req.url.startsWith('/api/')) {
      res.writeHead(502, {'content-type':'application/json; charset=utf-8'});
      res.end(JSON.stringify({detail:'Backend API is unavailable. Start the FastAPI service and try again.'}));
      return;
    }
    res.writeHead(404, {'content-type':'text/plain; charset=utf-8'});
    res.end('Not found');
  }
}).listen(port, '0.0.0.0', () => console.log(`Asset Desk frontend listening on ${port}`));
