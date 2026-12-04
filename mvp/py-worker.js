// Runs the Sales OS Python backend (FastAPI + SQLite) in the browser with Pyodide.
// Loaded as a module SharedWorker so every tab (agent app, student site, payment page) shares one database.
// Falls back to a per-tab Worker where SharedWorker isn't available.
import { loadPyodide } from 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/pyodide.mjs'

const PYODIDE = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/'

const ports = new Set()
const base = new URL('./', self.location.href).href

const ready = (async () => {
  const py = await loadPyodide({ indexURL: PYODIDE })
  await py.loadPackage(['fastapi'])
  const zip = await (await fetch(new URL('backend.zip', base))).arrayBuffer()
  py.unpackArchive(zip, 'zip', { extractDir: '/app' })
  py.globals.set('PUBLIC_BASE_URL', base + '#')
  py.runPython("import os, sys; os.environ['PUBLIC_BASE_URL'] = PUBLIC_BASE_URL; sys.path.insert(0, '/app')")
  const shim = py.pyimport('shim')
  shim._emit = (s) => ports.forEach((p) => p.postMessage({ event: s }))
  shim.ensure_seeded()
  return shim
})()

function attach(port) {
  ports.add(port)
  port.onmessage = async (e) => {
    const { id, method, path, body } = e.data || {}
    if (id === undefined) return
    try {
      const shim = await ready
      port.postMessage({ id, res: await shim.handle(method, path, body ?? null) })
    } catch (err) {
      port.postMessage({ id, error: String(err) })
    }
  }
  ready.then(() => port.postMessage({ ready: true }), (err) => port.postMessage({ fatal: String(err) }))
}

if (typeof SharedWorkerGlobalScope !== 'undefined' && self instanceof SharedWorkerGlobalScope) {
  self.onconnect = (e) => { const p = e.ports[0]; attach(p); p.start() }
} else {
  attach(self)
}
