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
  const raw = block?.mimeType ?? block?.attachment?.mimeType ?? block?.mediaType
  if (typeof raw === 'string' && raw.startsWith('image/')) return raw.toLowerCase()
  const ext = extname(String(hostPath || block?.attachment?.name || '')).toLowerCase()
  return MIME_BY_EXT[ext] ?? 'image/png'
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
    const mimeType = dataUrl ? dataUrl[1].toLowerCase() : inferMimeType(block)
    const base64 = (dataUrl ? dataUrl[2] : inline).replace(/\s+/g, '')
    if (Math.floor((base64.length * 3) / 4) > limitBytes) {
      return { type: 'text', text: `[Image omitted: exceeds ${Math.round(limitBytes / 1048576)}MB limit]` }
    }
    return { type: 'image', data: base64, mimeType }
  }

  const ref = block?.attachment ?? block?.ref ?? block
  const hostPath = typeof attachments?.imageHostPath === 'function' ? await attachments.imageHostPath(ref) : null
  if (typeof hostPath !== 'string' || !hostPath) {
    return { type: 'text', text: '[Image omitted: attachment path unavailable]' }
  }
  try {
    const info = await stat(hostPath)
    if (info.size > limitBytes) {
      return { type: 'text', text: `[Image omitted: ${hostPath} exceeds ${Math.round(limitBytes / 1048576)}MB limit]` }
    }
    const bytes = await readFile(hostPath)
    return { type: 'image', data: bytes.toString('base64'), mimeType: inferMimeType(block, hostPath) }
  } catch (err) {
    return { type: 'text', text: `[Image omitted: ${err?.code || 'unreadable'}]` }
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
