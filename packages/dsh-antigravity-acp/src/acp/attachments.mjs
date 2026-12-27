import { readFile, stat } from 'node:fs/promises'
import { extname } from 'node:path'

const DEFAULT_MAX_BYTES = 20 * 1024 * 1024
const DATA_URL_RE = /^data:(image\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\r\n]+)$/i
const MIME_BY_EXT = Object.freeze({
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.svg': 'image/svg+xml',
})

function inferMimeType(block, hostPath) {
  const raw = block?.mimeType ?? block?.attachment?.mimeType ?? block?.attachment?.mediaType ?? block?.mediaType
  if (typeof raw === 'string' && raw.startsWith('image/')) return raw.toLowerCase()
  const ext = extname(String(hostPath || block?.attachment?.name || '')).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'image/png'
}

// Upload metadata (even a data URL or a .png host path) can describe the
// original image, not the bytes stored by DSH. ACP verifies the actual encoding.
function imageMime(bytes, fallback) {
  const head = bytes.toString('latin1', 0, 12)
  if (head.startsWith('RIFF') && head.slice(8) === 'WEBP') return 'image/webp'
  if (head.startsWith('\x89PNG\r\n\x1a\n')) return 'image/png'
  if (head.startsWith('\xff\xd8\xff')) return 'image/jpeg'
  if (head.startsWith('GIF87a') || head.startsWith('GIF89a')) return 'image/gif'
  if (head.startsWith('BM') && head.slice(6, 10) === '\0\0\0\0') return 'image/bmp'
  return fallback
}

async function resolveImageBlock(block, { attachments, supportsImage, limitBytes }) {
  if (!supportsImage) {
    return { type: 'text', text: '[Image omitted: active ACP route does not support image input]' }
  }
  const inline = typeof block?.data === 'string' && block.data.trim()
    ? block.data.trim()
    : typeof block?.url === 'string' && block.url.trim() ? block.url.trim() : null
  if (inline) {
    const dataUrl = DATA_URL_RE.exec(inline)
    const declared = dataUrl ? dataUrl[1].toLowerCase() : inferMimeType(block)
    const base64 = (dataUrl ? dataUrl[2] : inline).replace(/\s+/g, '')
    if (Buffer.byteLength(base64, 'base64') > limitBytes) {
      return { type: 'text', text: `[Image omitted: exceeds ${Math.round(limitBytes / 1048576)}MB limit]` }
    }
    // Sixteen base64 characters cover the entire 12-byte signature. Do not
    // decode/re-encode a potentially large image just to correct its MIME type.
    const head = Buffer.from(base64.slice(0, 16), 'base64')
    return { type: 'image', data: base64, mimeType: imageMime(head, declared) }
  }

  const ref = block?.attachment ?? block?.ref ?? block
  try {
    const hostPath = await attachments?.imageHostPath?.(ref)
    if (typeof hostPath !== 'string' || !hostPath) {
      return { type: 'text', text: '[Image omitted: attachment path unavailable]' }
    }
    const info = await stat(hostPath)
    const bytes = info.size <= limitBytes ? await readFile(hostPath) : null
    if (!bytes || bytes.length > limitBytes) {
      return { type: 'text', text: `[Image omitted: exceeds ${Math.round(limitBytes / 1048576)}MB limit]` }
    }
    return { type: 'image', data: bytes.toString('base64'), mimeType: imageMime(bytes, inferMimeType(block, hostPath)) }
  } catch {
    return { type: 'text', text: '[Image omitted: unreadable]' }
  }
}

/**
 * Convert DSH message content blocks (`text`, `image`) into ACP `ContentBlock[]`.
 * Safely guards image byte size and falls back cleanly on missing or unsupported images.
 */
export async function extractPromptBlocks(
  blocks,
  { attachments, supportsImage = true, maxBytes = DEFAULT_MAX_BYTES, maxImageBytes } = {},
) {
  const limitBytes = Number.isSafeInteger(maxImageBytes) && maxImageBytes > 0 ? maxImageBytes : maxBytes
  const list = Array.isArray(blocks) ? blocks : blocks != null ? [blocks] : []
  const out = []
  for (const block of list) {
    if (typeof block === 'string') {
      if (block) out.push({ type: 'text', text: block })
      continue
    }
    if (!block || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') {
      if (block.text) out.push({ type: 'text', text: block.text })
      continue
    }
    if (block.type === 'image') {
      out.push(await resolveImageBlock(block, { attachments, supportsImage, limitBytes }))
    }
  }
  return out
}
