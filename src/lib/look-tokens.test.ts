/**
 * Guards the new-look tokens in src/index.css (OL-107, #310): Classic tokens
 * are untouched by the new look, and normal text reaches 4.5:1 contrast.
 */
import { describe, expect, it } from 'vitest'
import css from '../index.css?raw'

function newLookTokens(): Record<string, string> {
  const block = /\[data-look='new'\]\s*\{([^}]*)\}/.exec(css)
  if (!block) throw new Error("no [data-look='new'] block in index.css")
  const tokens: Record<string, string> = {}
  for (const m of (block[1] ?? '').matchAll(/(--nl-[\w-]+)\s*:\s*([^;]+);/g)) {
    if (m[1] && m[2]) tokens[m[1]] = m[2].trim()
  }
  return tokens
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex)
  if (!m) throw new Error(`not a 6-digit hex colour: ${hex}`)
  const digits = m[1] ?? ''
  const channel = (i: number) => {
    const v = parseInt(digits.slice(i, i + 2), 16) / 255
    return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(0) + 0.7152 * channel(2) + 0.0722 * channel(4)
}

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05)
}

const t = newLookTokens()

function token(name: string): string {
  const value = t[name]
  if (value === undefined) throw new Error(`${name} is not defined under [data-look='new']`)
  return value
}

describe('new-look tokens', () => {
  it('use the colours from the issue', () => {
    expect(t['--nl-page']).toBe('#0c0e11')
    expect(t['--nl-panel']).toBe('#15181c')
    expect(t['--nl-button']).toBe('#20252a')
    expect(t['--nl-accent-fill']).toBe('#7c3aed')
    expect(t['--nl-accent']).toBe('#8b5cf6')
    expect(t['--nl-on-air']).toBe('#e0261b')
    expect(t['--nl-next']).toBe('#0f8a3c')
    expect(t['--nl-radius-panel']).toBe('10px')
  })

  it('are only defined under [data-look=new], never in Classic @theme or :root', () => {
    const outside = css.replace(/\[data-look='new'\][^{]*\{[^}]*\}/g, '')
    expect(outside).not.toMatch(/--nl-[\w-]+\s*:/)
  })

  it('keep Classic tokens as they were', () => {
    expect(css).toMatch(/--color-accent:\s*#f97316;/)
    expect(css).toMatch(/--color-surface-1:\s*#111111;/)
    expect(css).toMatch(/--color-pgm:\s*#ff0000;/)
  })

  const textPairs: [string, string][] = [
    ['--nl-text', '--nl-page'],
    ['--nl-text', '--nl-panel'],
    ['--nl-text', '--nl-button'],
    ['--nl-text', '--nl-button-hover'],
    ['--nl-text', '--nl-popover'],
    ['--nl-text-muted', '--nl-page'],
    ['--nl-text-muted', '--nl-panel'],
    ['--nl-text-muted', '--nl-button'],
    ['--nl-text-muted', '--nl-button-hover'],
    ['--nl-accent-text', '--nl-panel'],
    ['--nl-accent-text', '--nl-accent-tint'],
    ['--nl-text-on-fill', '--nl-accent-fill'],
    ['--nl-text-on-fill', '--nl-accent-fill-hover'],
    ['--nl-text-on-fill', '--nl-accent-tint'],
    ['--nl-text-on-fill', '--nl-on-air'],
    ['--nl-text-on-fill', '--nl-on-air-hover'],
    ['--nl-text-on-fill', '--nl-next-fill'],
    ['--nl-text-on-fill', '--nl-next-fill-hover'],
    ['--nl-warning-ink', '--nl-warning'],
  ]

  it.each(textPairs)('%s on %s has at least 4.5:1 contrast', (fg, bg) => {
    expect(contrast(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5)
  })

  it.each([['--nl-page'], ['--nl-panel'], ['--nl-button']])('the focus colour has at least 3:1 against %s', (bg) => {
    expect(contrast(token('--nl-accent'), token(bg))).toBeGreaterThanOrEqual(3)
  })

  describe('audio strip name bars (OL-126c)', () => {
    /** Hue (0–360) and saturation (0–1, HSL) of a #rrggbb colour. */
    function hueSat(hex: string): { hue: number; sat: number } {
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number]
      const max = Math.max(r, g, b)
      const min = Math.min(r, g, b)
      const d = max - min
      const l = (max + min) / 2
      const sat = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1))
      let hue = 0
      if (d !== 0) {
        if (max === r) hue = 60 * (((g - b) / d) % 6)
        else if (max === g) hue = 60 * ((b - r) / d + 2)
        else hue = 60 * ((r - g) / d + 4)
      }
      return { hue: (hue + 360) % 360, sat }
    }
    const hueOf = (name: string) => hueSat(token(name)).hue

    it('sources are blue, groups teal, Main purple (the accent) and MON / AUX grey', () => {
      expect(hueOf('--nl-strip-source')).toBeGreaterThan(200)
      expect(hueOf('--nl-strip-source')).toBeLessThan(235)
      expect(hueOf('--nl-strip-group')).toBeGreaterThan(165)
      expect(hueOf('--nl-strip-group')).toBeLessThan(190)
      expect(token('--nl-strip-main')).toBe(token('--nl-accent'))
      expect(hueSat(token('--nl-strip-bus')).sat).toBeLessThan(0.15)
    })

    it.each([['--nl-strip-source'], ['--nl-strip-group'], ['--nl-strip-main'], ['--nl-strip-bus']])('%s is not red, green or yellow', (name) => {
      const { hue, sat } = hueSat(token(name))
      if (sat < 0.15) return // grey
      const red = hue < 20 || hue > 340
      const yellow = hue >= 35 && hue <= 70
      const green = hue >= 80 && hue <= 160
      expect({ red, yellow, green }).toEqual({ red: false, yellow: false, green: false })
    })

    it.each([['--nl-strip-source'], ['--nl-strip-group'], ['--nl-strip-main'], ['--nl-strip-bus']])('%s stands out (3:1) on the panel', (name) => {
      expect(contrast(token(name), token('--nl-panel'))).toBeGreaterThanOrEqual(3)
    })
  })
})
