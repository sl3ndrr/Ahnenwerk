import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { pathToFileURL } from 'node:url'

const prefix = '/Ahnenwerk/'
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.ttf': 'font/ttf', '.png': 'image/png', '.json': 'application/json',
}

export async function startSite(directory = 'dist', port = 0) {
  let root = resolve(directory)
  const server = createServer(async (request, response) => {
    try {
      const url = new URL(request.url, 'http://localhost')
      if (!url.pathname.startsWith(prefix)) return response.writeHead(404).end()
      const path = resolve(root, decodeURIComponent(url.pathname.slice(prefix.length)) || 'index.html')
      if (!path.startsWith(root + sep)) return response.writeHead(404).end()
      const file = await readFile(path)
      response.writeHead(200, {
        'Content-Type': types[extname(path)] ?? 'application/octet-stream', 'Cache-Control': 'no-store',
      }).end(file)
    } catch { response.writeHead(404).end() }
  })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, '127.0.0.1', resolve)
  })
  return {
    url: `http://127.0.0.1:${server.address().port}${prefix}`,
    switchBuild: directory => { root = resolve(directory) },
    close: () => new Promise((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve())
      server.closeAllConnections()
    }),
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const site = await startSite(process.argv[2] ?? 'dist', 4173)
  console.log(site.url)
}
