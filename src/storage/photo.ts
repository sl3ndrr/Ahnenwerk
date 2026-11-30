import type { PersonId, Portrait } from '../domain/model'
import { DocumentError } from '../domain/schema'

const maxBytes = 32 * 1024
const maxSide = 320

export function portraitUrl(portrait: Portrait): string {
  return `data:${portrait.mime};base64,${portrait.base64}`
}

function jpegBytes(base64: string, field: string): Uint8Array<ArrayBuffer> {
  const invalid = () => new DocumentError(field, 'Ungültiges JPEG oder Base64')
  if (base64.length > 4 * Math.ceil(maxBytes / 3) || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) throw invalid()
  let binary: string
  try { binary = atob(base64) } catch { throw invalid() }
  if (btoa(binary) !== base64 || binary.length > maxBytes || binary.length < 5) throw invalid()
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes[2] !== 255 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217) throw invalid()
  return bytes
}

function jpegDimensions(bytes: Uint8Array): { width: number; height: number } | undefined {
  let offset = 2
  while (offset + 3 < bytes.length && bytes[offset++] === 255) {
    while (bytes[offset] === 255) offset++
    const marker = bytes[offset++]
    if (marker === 0xda || marker === 0xd9) return
    const length = (bytes[offset] << 8) | bytes[offset + 1]
    if (length < 2 || offset + length > bytes.length) return
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (length < 8) return
      return { width: (bytes[offset + 5] << 8) | bytes[offset + 6], height: (bytes[offset + 3] << 8) | bytes[offset + 4] }
    }
    offset += length
  }
}

export async function verifyPortrait(portrait: Portrait): Promise<void> {
  const field = `portraits[${portrait.personId}]`
  const bytes = jpegBytes(portrait.base64, `${field}.base64`)
  const bounds = jpegDimensions(bytes)
  if (!bounds) throw new DocumentError(`${field}.base64`, 'JPEG hat keine gültigen Bildmaße')
  const validSize = (width: number, height: number) =>
    width === portrait.width && height === portrait.height && width === height && width >= 1 && width <= maxSide
  if (!validSize(bounds.width, bounds.height)) {
    throw new DocumentError(field, 'JPEG-Maße stimmen nicht mit dem quadratischen Porträt überein (max. 320 px)')
  }
  let image: ImageBitmap
  try { image = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }), { imageOrientation: 'none' }) }
  catch { throw new DocumentError(`${field}.base64`, 'JPEG kann nicht dekodiert werden') }
  try {
    if (!validSize(image.width, image.height)) {
      throw new DocumentError(field, 'JPEG-Maße stimmen nicht mit dem quadratischen Porträt überein (max. 320 px)')
    }
  } finally { image.close() }
}

export async function preparePortrait(file: File, personId: PersonId): Promise<Portrait> {
  const signature = new Uint8Array(await file.slice(0, 12).arrayBuffer())
  const letters = String.fromCharCode(...signature)
  const jpeg = signature[0] === 255 && signature[1] === 216 && signature[2] === 255
  const png = letters.startsWith('\x89PNG\r\n\x1a\n')
  const webp = letters.startsWith('RIFF') && letters.slice(8) === 'WEBP'
  if (!jpeg && !png && !webp) throw new Error('Bitte wähle ein JPEG-, PNG- oder WebP-Bild.')
  let image: ImageBitmap
  try { image = await createImageBitmap(file, { imageOrientation: 'from-image' }) }
  catch { throw new Error('Das gewählte Bild kann nicht dekodiert werden.') }
  try {
    const crop = Math.min(image.width, image.height)
    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Das Bild kann nicht verarbeitet werden.')
    for (let side = Math.min(maxSide, crop); side >= 1; side = Math.floor(side / 2)) {
      canvas.width = canvas.height = side
      context.fillStyle = '#fff'
      context.fillRect(0, 0, side, side)
      context.drawImage(image, (image.width - crop) / 2, (image.height - crop) / 2, crop, crop, 0, 0, side, side)
      for (const quality of [0.76, 0.62, 0.48]) {
        const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality))
        if (blob?.type !== 'image/jpeg' || blob.size > maxBytes) continue
        const bytes = new Uint8Array(await blob.arrayBuffer())
        return { personId, mime: 'image/jpeg', width: side, height: side, base64: btoa(String.fromCharCode(...bytes)) }
      }
    }
    throw new Error('Das Porträt konnte nicht als JPEG gespeichert werden.')
  } finally { image.close() }
}
