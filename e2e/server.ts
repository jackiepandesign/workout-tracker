import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { extname, join, normalize } from 'node:path'

const DIST = join(import.meta.dirname, '../dist')
const TYPES: Record<string, string> = {
  '.css': 'text/css',
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.webmanifest': 'application/manifest+json',
}

/**
 * Serves the built app from a subfolder, as plain static hosting would. It can publish a new version and stop. The
 * first version is the same app unless an older build is given.
 */
export async function serveSubfolder(firstBuild = DIST) {
  const folder = '/workout-tracker/'
  let build = firstBuild
  let version = 1

  const server = createServer(async (request, response) => {
    const { pathname } = new URL(request.url!, 'http://localhost')
    try {
      if (!pathname.startsWith(folder)) throw new Error('Outside the folder')
      const name = normalize(pathname.slice(folder.length) || 'index.html')
      let body = await readFile(join(build, name))
      // Browsers take any change in this file for a new version.
      if (name === 'sw.js') body = Buffer.concat([body, Buffer.from(`\n// Version ${version}\n`)])
      response.writeHead(200, { 'Content-Type': TYPES[extname(name)] ?? 'application/octet-stream' })
      response.end(body)
    } catch {
      response.writeHead(404).end()
    }
  })
  await new Promise<void>((done) => server.listen(0, 'localhost', done))

  return {
    url: `http://localhost:${(server.address() as AddressInfo).port}${folder}`,
    publishNewVersion() {
      build = DIST
      version++
    },
    /** Safe to call again. */
    stop() {
      const stopped = new Promise((done) => server.close(done))
      server.closeAllConnections()
      return stopped
    },
  }
}
