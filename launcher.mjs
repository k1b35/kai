import { existsSync } from 'node:fs'
import { execFile } from 'node:child_process'
if (existsSync('.env')) process.loadEnvFile()
const port = Number(process.env.PORT || 4173)
const url = 'http://127.0.0.1:' + port
async function ready() {
  try {
    const result = await fetch(url + '/api/session', { signal: AbortSignal.timeout(1200) })
    return result.ok && typeof (await result.json()).ai === 'boolean'
  } catch {
    return false
  }
}
if (!(await ready())) {
  await import('./server.mjs')
  if (!(await ready())) throw Error('KAI did not start')
}
console.log(url)
if (process.platform === 'win32') execFile('explorer.exe', [url], { windowsHide: true }, () => {})
