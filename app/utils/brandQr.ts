// QR code in the Buspilot style (brand Brand-QR board, "The code"):
// - dark modules (#1B2633, brand `text`) on white only, never inverted;
// - rounded corner squares (finder patterns) with an asagi centre;
// - the Arrival symbol in the middle, error correction level H;
// - a white quiet zone of 4 modules on every side.
// Built on uqr's encoder; the drawing is ours. Everything happens in the
// browser: the content never leaves it.
import { encode, QrCodeDataType } from 'uqr'
import brand from '../assets/brand/colors.json'

const QUIET_ZONE = 4
const DARK = brand.light.text
const ASAGI = brand.brand.tile

/** Arrival symbol, 48 × 48 (brand logo/symbol.svg, the same as public/favicon.svg). */
const SYMBOL = '<rect width="48" height="48" rx="11" fill="#00777F"/><circle cx="24" cy="24" r="15" fill="none" stroke="#FFFFFF" stroke-opacity="0.28" stroke-width="5"/><path d="M9.9 29.13A15 15 0 0 1 31.5 11.01" fill="none" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round"/><circle cx="31.5" cy="11.01" r="5.5" fill="#F8B500" stroke="#00777F" stroke-width="2"/><circle cx="24" cy="24" r="5" fill="#FFFFFF"/>'

/** Rounded rectangle as a path (clockwise). */
function roundedRect(x: number, y: number, w: number, h: number, r: number): string {
  return `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${-(w - 2 * r)}a${r} ${r} 0 0 1 ${-r} ${-r}v${-(h - 2 * r)}a${r} ${r} 0 0 1 ${r} ${-r}z`
}

/** The drawing parts of a brand QR code, for SVG or a canvas (Path2D takes the same path data). */
export interface BrandQrParts {
  /** Modules per side, quiet zone included. */
  size: number
  /** Data, timing and alignment modules, dark. */
  modules: string
  /** Finder pattern rings, dark, even-odd fill. */
  rings: string
  /** Finder pattern centres, asagi. */
  centres: string
  /** Top left of the symbol, in modules. */
  logoStart: number
  /** Side of the area kept free for the symbol, in modules (0: no symbol). */
  logoModules: number
}

/** Arrival symbol as drawing commands on a 48 × 48 canvas grid (the same as SYMBOL). */
export function drawSymbol(ctx: CanvasRenderingContext2D, x: number, y: number, side: number) {
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(side / 48, side / 48)
  ctx.fillStyle = '#00777F'
  ctx.fill(new Path2D(roundedRect(0, 0, 48, 48, 11)))
  ctx.lineWidth = 5
  ctx.strokeStyle = 'rgba(255,255,255,0.28)'
  ctx.beginPath()
  ctx.arc(24, 24, 15, 0, 2 * Math.PI)
  ctx.stroke()
  ctx.strokeStyle = '#FFFFFF'
  ctx.lineCap = 'round'
  ctx.stroke(new Path2D('M9.9 29.13A15 15 0 0 1 31.5 11.01'))
  ctx.beginPath()
  ctx.arc(31.5, 11.01, 5.5, 0, 2 * Math.PI)
  ctx.fillStyle = '#F8B500'
  ctx.fill()
  ctx.lineWidth = 2
  ctx.strokeStyle = '#00777F'
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(24, 24, 5, 0, 2 * Math.PI)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()
}

/** Draws the brand QR code for [value] on a canvas, [side] wide, quiet zone included. */
export function drawBrandQr(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, side: number) {
  const p = brandQrParts(value)
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(side / p.size, side / p.size)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, p.size, p.size)
  ctx.fillStyle = DARK
  ctx.fill(new Path2D(p.modules))
  ctx.fill(new Path2D(p.rings), 'evenodd')
  ctx.fillStyle = ASAGI
  ctx.fill(new Path2D(p.centres))
  ctx.restore()
  if (p.logoModules > 0) {
    const unit = side / p.size
    drawSymbol(ctx, x + p.logoStart * unit, y + p.logoStart * unit, p.logoModules * unit)
  }
}

export interface BrandQr {
  /** The SVG markup. */
  svg: string
  /** Modules per side, quiet zone included. */
  size: number
  /** Side of the area kept free for the symbol, in modules (0: no symbol). */
  logoModules: number
}

/**
 * The QR code for [value] as SVG markup in the brand style. The symbol
 * hides only data modules: about 6–13 % of them, well within what level H
 * restores (30 %). Where it would cover a function pattern (the centre
 * alignment pattern from version 7, for values longer than about 55
 * characters, or format bits in versions 1–2), the code is drawn without
 * the symbol: error correction cannot restore function patterns.
 */
export function brandQr(value: string): BrandQr {
  const p = brandQrParts(value)
  const n = p.size
  const logo = p.logoModules
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges">`
    + `<rect width="${n}" height="${n}" fill="#FFFFFF"/>`
    + `<path d="${p.modules}" fill="${DARK}"/>`
    + `<path d="${p.rings}" fill="${DARK}" fill-rule="evenodd" shape-rendering="geometricPrecision"/>`
    + `<path d="${p.centres}" fill="${ASAGI}" shape-rendering="geometricPrecision"/>`
    + (logo > 0 ? `<svg x="${p.logoStart}" y="${p.logoStart}" width="${logo}" height="${logo}" viewBox="0 0 48 48" shape-rendering="geometricPrecision">${SYMBOL}</svg>` : '')
    + '</svg>'
  return { svg, size: n, logoModules: logo }
}

/** The parts of the brand QR code for [value]; see brandQr. */
export function brandQrParts(value: string): BrandQrParts {
  const qr = encode(value, { ecc: 'H', border: QUIET_ZONE })
  const n = qr.size
  const inner = n - 2 * QUIET_ZONE

  // Free square for the symbol: about 22 % of the code width, odd so that it
  // is centred on a module, plus the white margin around it.
  let logo = Math.round(inner * 0.22)
  if (logo % 2 === 0) logo += 1
  const logoStart = (n - logo) / 2
  const inBox = (x: number, y: number) =>
    x >= logoStart - 1 && x < logoStart + logo + 1 && y >= logoStart - 1 && y < logoStart + logo + 1
  let hidesFunction = false
  for (let y = 0; y < n && !hidesFunction; y++) {
    for (let x = 0; x < n; x++) {
      if (inBox(x, y) && qr.types[y]![x] !== QrCodeDataType.Data) {
        hidesFunction = true
        break
      }
    }
  }
  if (hidesFunction) logo = 0
  const inLogo = (x: number, y: number) => logo > 0 && inBox(x, y)

  // Data, timing and alignment modules: one path, one run per row segment.
  let modules = ''
  for (let y = 0; y < n; y++) {
    let x = 0
    while (x < n) {
      const dark = (cx: number) => qr.data[y]![cx] && qr.types[y]![cx] !== QrCodeDataType.Position && !inLogo(cx, y)
      if (!dark(x)) {
        x++
        continue
      }
      const start = x
      while (x < n && dark(x)) x++
      modules += `M${start} ${y}h${x - start}v1h${start - x}z`
    }
  }

  // Finder patterns: a rounded 7 × 7 ring and an asagi 3 × 3 centre.
  const corners = [
    [QUIET_ZONE, QUIET_ZONE],
    [n - QUIET_ZONE - 7, QUIET_ZONE],
    [QUIET_ZONE, n - QUIET_ZONE - 7],
  ] as const
  let rings = ''
  let centres = ''
  for (const [x, y] of corners) {
    rings += roundedRect(x, y, 7, 7, 2) + roundedRect(x + 1, y + 1, 5, 5, 1.2)
    centres += roundedRect(x + 2, y + 2, 3, 3, 0.9)
  }

  return { size: n, modules, rings, centres, logoStart, logoModules: logo }
}
