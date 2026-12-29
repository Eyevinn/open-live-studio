import { describe, expect, it } from 'vitest'
// Read the serving configs as plain text (Vite `?raw`), so the test checks the
// exact files the Docker image (nginx) and `pnpm start` (serve) use.
import nginxTemplate from '../../nginx.conf.template?raw'
import serveJsonRaw from '../../serve.json?raw'
import packageJsonRaw from '../../package.json?raw'

// OL-125 (open-live-studio#366): index.html must be revalidated on every load,
// otherwise the browser can keep running an old Studio bundle after an update.

/** Returns the body of the first `location <matcher> { ... }` block (no nested blocks). */
function locationBlock(conf: string, matcher: string): string | undefined {
  const start = conf.indexOf(`location ${matcher} {`)
  if (start === -1) return undefined
  const end = conf.indexOf('}', start)
  return end === -1 ? undefined : conf.slice(start, end)
}

/** Server-level add_header lines (outside any location block). */
function serverLevelHeaders(conf: string): string[] {
  const firstLocation = conf.indexOf('location ')
  const serverPart = firstLocation === -1 ? conf : conf.slice(0, firstLocation)
  return serverPart
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('add_header '))
}

interface ServeHeaderRule {
  source: string
  headers: { key: string; value: string }[]
}

function serveHeaders(source: string): Record<string, string> {
  const parsed = JSON.parse(serveJsonRaw) as { headers: ServeHeaderRule[] }
  const rule = parsed.headers.find((r) => r.source === source)
  return Object.fromEntries((rule?.headers ?? []).map((h) => [h.key, h.value]))
}

describe('nginx.conf.template', () => {
  const securityHeaders = serverLevelHeaders(nginxTemplate)

  it('has the server-level security headers', () => {
    const names = securityHeaders.map((line) => line.split(/\s+/)[1])
    expect(names).toEqual(
      expect.arrayContaining([
        'X-Frame-Options',
        'X-Content-Type-Options',
        'Referrer-Policy',
        'Content-Security-Policy',
        'Permissions-Policy',
      ]),
    )
  })

  it('sends Cache-Control: no-cache for index.html', () => {
    const block = locationBlock(nginxTemplate, '= /index.html')
    expect(block).toBeDefined()
    expect(block).toContain('add_header Cache-Control "no-cache" always;')
  })

  it('repeats every server-level security header in the index.html block', () => {
    // nginx does not inherit server-level add_header into a location that sets its own.
    const block = locationBlock(nginxTemplate, '= /index.html') ?? ''
    expect(securityHeaders.length).toBeGreaterThan(0)
    for (const header of securityHeaders) {
      expect(block).toContain(header)
    }
  })

  it('keeps env-config.js no-store with every security header', () => {
    const block = locationBlock(nginxTemplate, '= /env-config.js') ?? ''
    expect(block).toContain('add_header Cache-Control "no-store, no-cache, must-revalidate" always;')
    for (const header of securityHeaders) {
      expect(block).toContain(header)
    }
  })

  it('keeps the SPA fallback to index.html', () => {
    const block = locationBlock(nginxTemplate, '/') ?? ''
    expect(block).toContain('try_files $uri $uri/ /index.html;')
  })
})

describe('serve.json (pnpm start)', () => {
  it('sends Cache-Control: no-cache for index.html', () => {
    expect(serveHeaders('/index.html')['Cache-Control']).toBe('no-cache')
  })

  it('keeps env-config.js no-store', () => {
    expect(serveHeaders('/env-config.js')['Cache-Control']).toBe('no-store, no-cache, must-revalidate')
  })

  it('keeps the security headers on every path', () => {
    const all = serveHeaders('**')
    expect(all['X-Frame-Options']).toBe('SAMEORIGIN')
    expect(all['X-Content-Type-Options']).toBe('nosniff')
    expect(all['Referrer-Policy']).toBe('strict-origin-when-cross-origin')
  })

  it('is actually loaded by the start script', () => {
    // serve resolves --config relative to the served directory (dist/), and
    // serve.json lives in the repo root, so the path must be ../serve.json.
    const pkg = JSON.parse(packageJsonRaw) as { scripts: Record<string, string> }
    expect(pkg.scripts.start).toMatch(/serve -s dist -c \.\.\/serve\.json\b/)
  })
})
