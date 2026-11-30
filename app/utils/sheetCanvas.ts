// Draws a printed QR sheet on a canvas (office#40). One drawing for the
// preview, the print, the PDF and the PNG, so what staff see is what they
// print. Always light: printed on white paper.
import { drawBrandQr, drawSymbol } from './brandQr'
import type { ExtraLang, SheetKind, SheetSize } from './printSheet'
import { SHEET_HINT, SHEET_KIND_LABEL, SHEET_LINE, SHEET_SIZES, rgbaToRgb, deflate, imagePdf, wrapLines } from './printSheet'
import brand from '../assets/brand/colors.json'

export interface SheetSpec {
  kind: SheetKind
  size: SheetSize
  /** The link in the QR code (with ?src=). */
  url: string
  /** The address printed under the QR code. */
  address: string
  /** Route or stop name, Japanese (or the first language that has one). */
  name: string
  /** The name in English, if it differs. */
  nameEn?: string | null
  operatorName: string
  /** The operator's logo, loaded (CORS) or null. */
  logo?: CanvasImageSource & { width: number, height: number } | null
  extraLangs?: readonly ExtraLang[]
  /** Small print at the bottom for staff: where it hangs, printed when. */
  footnote?: string
}

const DARK = brand.light.text
const MUTED = '#4A5666'
const ASAGI = brand.brand.tile

// System fonts: route and stop names can hold any kanji, which the web
// font subset of the console does not have. Chinese and Korean lines put
// their own fonts first, so their glyphs are not drawn in Japanese forms.
const FONT_JA = '"Hiragino Sans", "Hiragino Kaku Gothic ProN", "Yu Gothic", YuGothic, Meiryo, "Noto Sans CJK JP", "Noto Sans JP", sans-serif'
const FONT_BY_LANG: Record<string, string> = {
  'zh-Hans': `"PingFang SC", "Microsoft YaHei", "Noto Sans CJK SC", "Noto Sans SC", ${FONT_JA}`,
  'zh-Hant': `"PingFang TC", "Microsoft JhengHei", "Noto Sans CJK TC", "Noto Sans TC", ${FONT_JA}`,
  'ko': `"Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans CJK KR", "Noto Sans KR", ${FONT_JA}`,
}

interface TextBlock { text: string, size: number, weight: number, color: string, font: string, maxLines: number, gapAfter: number, shrink?: boolean }

/** The QR code gets at least this share of the content width. */
const MIN_QR = 0.6

/**
 * Draws [spec] on [ctx] at [pxPerMm] pixels per millimetre (the canvas must
 * be SHEET_SIZES[size] × pxPerMm large).
 */
export function drawSheet(ctx: CanvasRenderingContext2D, spec: SheetSpec, pxPerMm: number) {
  const { w, h } = SHEET_SIZES[spec.size]
  ctx.save()
  ctx.scale(pxPerMm, pxPerMm)
  ctx.fillStyle = '#FFFFFF'
  ctx.fillRect(0, 0, w, h)
  ctx.textBaseline = 'alphabetic'

  const m = w * 0.08
  const cw = w - 2 * m
  const u = w / 100 // one hundredth of the width: sizes scale with the paper
  type Laid = { b: TextBlock, lines: string[], size: number }
  const widthAt = (b: TextBlock, size: number) => (str: string) => {
    ctx.font = `${b.weight} ${size}px ${b.font}`
    return ctx.measureText(str).width
  }
  // A block that may shrink first tries one line down to 80 % of its size,
  // then wraps at its full size (no word or phrase cut in an odd place).
  const lay = (b: TextBlock): Laid => {
    if (b.shrink) {
      const one = widthAt(b, b.size)(b.text)
      if (one > cw && one * 0.8 <= cw) return { b, lines: [b.text], size: b.size * (cw / one) }
    }
    const all = wrapLines(b.text, cw, widthAt(b, b.size))
    const lines = all.slice(0, b.maxLines)
    if (all.length > lines.length) {
      // Too long even so: the last line ends with an ellipsis.
      widthAt(b, b.size)('')
      lines[lines.length - 1] = fitText(ctx, `${lines[lines.length - 1]}…`, cw)
    }
    return { b, lines, size: b.size }
  }
  const height = (ms: Laid[]) => ms.reduce((sum, { b, lines, size }) => sum + lines.length * size * 1.3 + b.gapAfter, 0)

  // Header: logo or symbol, operator name, a thin asagi rule.
  let y = m * 0.8
  const headH = 9 * u
  let x = m
  if (spec.logo && spec.logo.width > 0 && spec.logo.height > 0) {
    const lw = Math.min(headH * (spec.logo.width / spec.logo.height), cw * 0.4)
    const lh = lw * (spec.logo.height / spec.logo.width)
    ctx.drawImage(spec.logo, x, y + (headH - lh) / 2, lw, lh)
    x += lw + 3 * u
  }
  const opSize = 4.6 * u
  ctx.font = `700 ${opSize}px ${FONT_JA}`
  ctx.fillStyle = DARK
  ctx.textAlign = 'left'
  ctx.fillText(fitText(ctx, spec.operatorName, m + cw - x), x, y + headH / 2 + opSize * 0.35)
  y += headH + 2.5 * u
  ctx.fillStyle = ASAGI
  ctx.fillRect(m, y, cw, 0.8 * u)
  y += 0.8 * u + 5 * u

  // Blocks above and below the QR code. Sizes are scaled down together (k)
  // until the QR code gets at least MIN_QR of the width: with three extra
  // languages on A6 the text gets smaller, never the code below that.
  const footH = 7 * u
  const blocksAt = (k: number) => {
    const top: TextBlock[] = [
      { text: SHEET_KIND_LABEL[spec.kind], size: 3.4 * u * k, weight: 600, color: MUTED, font: FONT_JA, maxLines: 1, gapAfter: 1.2 * u * k },
      { text: spec.name, size: 8.4 * u * k, weight: 800, color: DARK, font: FONT_JA, maxLines: 2, gapAfter: spec.nameEn ? 0.8 * u * k : 0, shrink: true },
    ]
    if (spec.nameEn) top.push({ text: spec.nameEn, size: 4.4 * u * k, weight: 600, color: DARK, font: FONT_JA, maxLines: 1, gapAfter: 0, shrink: true })
    const bottom: TextBlock[] = [
      { text: spec.address, size: 4.2 * u * k, weight: 700, color: DARK, font: FONT_JA, maxLines: 1, gapAfter: 3.5 * u * k, shrink: true },
      { text: SHEET_LINE.ja, size: 5 * u * k, weight: 800, color: DARK, font: FONT_JA, maxLines: 2, gapAfter: 1.2 * u * k, shrink: true },
      { text: SHEET_LINE.en, size: 4.2 * u * k, weight: 600, color: DARK, font: FONT_JA, maxLines: 2, gapAfter: 1.2 * u * k, shrink: true },
      ...(spec.extraLangs ?? []).map(l => ({ text: SHEET_LINE[l], size: 3.8 * u * k, weight: 600, color: DARK, font: FONT_BY_LANG[l] ?? FONT_JA, maxLines: 2, gapAfter: 1 * u * k, shrink: true })),
      { text: SHEET_HINT.ja, size: 3 * u * k, weight: 500, color: MUTED, font: FONT_JA, maxLines: 2, gapAfter: 0.4 * u * k, shrink: true },
      { text: SHEET_HINT.en, size: 3 * u * k, weight: 500, color: MUTED, font: FONT_JA, maxLines: 2, gapAfter: 0, shrink: true },
    ]
    const topLines = top.map(lay)
    const bottomLines = bottom.map(lay)
    const fixed = height(topLines) + height(bottomLines) + footH + 6 * u * k
    return { topLines, bottomLines, qr: Math.min(cw * 0.78, h - y - m - fixed), k }
  }
  let layout = blocksAt(1)
  for (let k = 0.95; layout.qr < cw * MIN_QR && k >= 0.6; k -= 0.05) layout = blocksAt(k)
  const qr = Math.max(layout.qr, cw * 0.3)

  const draw = (ms: Laid[]) => {
    for (const { b, lines, size } of ms) {
      ctx.font = `${b.weight} ${size}px ${b.font}`
      ctx.fillStyle = b.color
      ctx.textAlign = 'center'
      for (const line of lines) {
        y += size
        ctx.fillText(line, w / 2, y)
        y += size * 0.3
      }
      y += b.gapAfter
    }
  }
  draw(layout.topLines)
  y += 4 * u * layout.k
  drawBrandQr(ctx, spec.url, (w - qr) / 2, y, qr)
  y += qr + 2 * u * layout.k
  draw(layout.bottomLines)

  // Footer: Buspilot symbol and name, and the note for staff.
  const fy = h - m * 0.7 - 4 * u
  drawSymbol(ctx, m, fy, 4 * u)
  ctx.textAlign = 'left'
  ctx.fillStyle = MUTED
  ctx.font = `700 ${2.8 * u}px ${FONT_JA}`
  ctx.fillText('Buspilot', m + 5.2 * u, fy + 3 * u)
  if (spec.footnote) {
    ctx.textAlign = 'right'
    ctx.font = `500 ${2.5 * u}px ${FONT_JA}`
    ctx.fillText(fitText(ctx, spec.footnote, cw * 0.65), w - m, fy + 3 * u)
  }
  ctx.restore()
}

/** [text], cut with an ellipsis to fit [maxWidth] in the current font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text
  const chars = [...text]
  while (chars.length > 1 && ctx.measureText(`${chars.join('')}…`).width > maxWidth) chars.pop()
  return `${chars.join('')}…`
}

/** A canvas with the sheet at [dpi]. */
export function sheetCanvas(spec: SheetSpec, dpi: number): HTMLCanvasElement {
  const { w, h } = SHEET_SIZES[spec.size]
  const pxPerMm = dpi / 25.4
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * pxPerMm)
  canvas.height = Math.round(h * pxPerMm)
  drawSheet(canvas.getContext('2d')!, spec, pxPerMm)
  return canvas
}

/** Print resolution. */
export const PRINT_DPI = 300

/** The sheet as a one-page PDF at print resolution. */
export async function sheetPdf(spec: SheetSpec, title: string): Promise<Blob> {
  const canvas = sheetCanvas(spec, PRINT_DPI)
  const { w, h } = SHEET_SIZES[spec.size]
  const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data
  const deflated = await deflate(rgbaToRgb(pixels))
  const pdf = imagePdf({ pageWidthMm: w, pageHeightMm: h, pixelWidth: canvas.width, pixelHeight: canvas.height, deflated, title })
  return new Blob([pdf as BlobPart], { type: 'application/pdf' })
}

/** The sheet as a PNG at print resolution (for the print view). */
export function sheetPng(spec: SheetSpec): Promise<Blob> {
  return canvasPng(sheetCanvas(spec, PRINT_DPI))
}

/** The QR code alone as a PNG, [side] pixels (quiet zone included). */
export function qrPng(url: string, side = 1200): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = side
  canvas.height = side
  drawBrandQr(canvas.getContext('2d')!, url, 0, 0, side)
  return canvasPng(canvas)
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG failed'))), 'image/png'))
}

/** Loads an image for the canvas with CORS (so the canvas can still be saved); null if it fails. */
export function loadImage(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return Promise.resolve(null)
  return new Promise((resolve) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => resolve(img)
    img.onerror = () => resolve(null)
    img.src = url
  })
}

/** Saves [blob] as [name] through a temporary link. */
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}
