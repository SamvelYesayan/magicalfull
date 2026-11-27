// Uploaded files of the sales platform: portfolio media (public, /media/portfolio/...) and order attachments
// (private: only through the admin API or the customer's signed tracking link). The real format is detected from the
// first bytes (the declared Content-Type and the file name are not trusted); files get random names.
import { createReadStream, mkdirSync, statSync } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { resolve, sep } from 'node:path';
import { HttpError } from '../http.js';

export const MIME = {
  jpg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', mp4: 'video/mp4', webm: 'video/webm',
  pdf: 'application/pdf', zip: 'application/zip',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
};
export const PORTFOLIO_IMAGE = new Set(['jpg', 'png', 'webp', 'avif']);
export const PORTFOLIO_VIDEO = new Set(['mp4', 'webm']);
export const ATTACHMENT_EXT = new Set(['pdf', 'jpg', 'png', 'webp', 'zip', 'docx', 'xlsx', 'pptx']);
export const PUBLIC_NAME = /^[a-z0-9]{24}\.(jpg|png|webp|avif|mp4|webm)$/;
export const PRIVATE_NAME = /^[a-z0-9]{24}\.(pdf|jpg|png|webp|zip|docx|xlsx|pptx)$/;

/** Detects the format from the first bytes. `originalName` only chooses between zip-based Office formats. */
export function sniffFile(buf, originalName = '') {
  if (!buf || buf.length < 12) return null;
  const s = (a, b) => String.fromCharCode(...buf.subarray(a, b));
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x89 && s(1, 4) === 'PNG') return 'png';
  if (s(0, 4) === 'RIFF' && s(8, 12) === 'WEBP') return 'webp';
  if (s(4, 8) === 'ftyp') {
    const brand = s(8, 12);
    if (/^avi[fs]$/.test(brand)) return 'avif';
    if (/^(M4A |M4B |M4P )$/.test(brand)) return null; // audio only
    return 'mp4';
  }
  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) return 'webm';
  if (s(0, 5) === '%PDF-') return 'pdf';
  if (s(0, 4) === 'PK\u0003\u0004') {
    const ext = String(originalName).toLowerCase().split('.').pop();
    return ['docx', 'xlsx', 'pptx'].includes(ext) ? ext : 'zip';
  }
  return null;
}

/** Reads a raw request body up to `limit` bytes. */
export async function readRaw(req, limit) {
  const tooBig = () => new HttpError(413, 'too_large', `Ֆայլը չափազանց մեծ է (առավելագույնը ${Math.round(limit / 1048576)} ՄԲ)։`);
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) throw tooBig();
  const chunks = []; let size = 0;
  for await (const c of req) { size += c.length; if (size > limit) throw tooBig(); chunks.push(c); }
  if (!size) throw new HttpError(422, 'validation_failed', 'Ֆայլը դատարկ է։');
  return Buffer.concat(chunks, size);
}

export const originalNameOf = (req) => {
  try { return decodeURIComponent(String(req.headers['x-file-name'] || '')).replace(/[\u0000-\u001f\u007f/\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200); } catch { return ''; }
};

/** Image size from the header bytes (JPEG/PNG/WebP); null when unknown. Used for layout (no resizing on the server). */
export function imageSize(buf, ext) {
  try {
    if (ext === 'png') return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
    if (ext === 'webp') {
      const kind = buf.toString('ascii', 12, 16);
      if (kind === 'VP8X') return { width: 1 + buf.readUIntLE(24, 3), height: 1 + buf.readUIntLE(27, 3) };
      if (kind === 'VP8 ') return { width: buf.readUInt16LE(26) & 0x3fff, height: buf.readUInt16LE(28) & 0x3fff };
      if (kind === 'VP8L') { const b = buf.readUInt32LE(21); return { width: 1 + (b & 0x3fff), height: 1 + ((b >> 14) & 0x3fff) }; }
    }
    if (ext === 'jpg') {
      let i = 2;
      while (i < buf.length - 9) {
        if (buf[i] !== 0xff) { i++; continue; }
        const m = buf[i + 1], len = buf.readUInt16BE(i + 2);
        if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: buf.readUInt16BE(i + 7), height: buf.readUInt16BE(i + 5) };
        i += 2 + len;
      }
    }
  } catch { /* unknown */ }
  return null;
}

export class FileStore {
  constructor(dir) { this.dir = dir; }
  async save(buf, ext) {
    mkdirSync(this.dir, { recursive: true });
    const name = randomBytes(12).toString('hex') + '.' + ext;
    await writeFile(resolve(this.dir, name), buf, { flag: 'wx', mode: 0o644 });
    return name;
  }
  remove(name) {
    if (!PUBLIC_NAME.test(name) && !PRIVATE_NAME.test(name)) return Promise.resolve();
    return unlink(resolve(this.dir, name)).catch((e) => { if (e.code !== 'ENOENT') console.error('[sales] could not delete file:', e.code); });
  }
  /** Streams a stored file (with HTTP Range support for video). */
  send(req, res, name, { download = null, cache = 'public, max-age=31536000, immutable' } = {}) {
    const file = resolve(this.dir, name);
    if (!file.startsWith(resolve(this.dir) + sep)) return false;
    let st; try { st = statSync(file); } catch { return false; }
    if (!st.isFile()) return false;
    const ext = name.split('.').pop();
    const headers = { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Accept-Ranges': 'bytes', 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff' };
    if (download) headers['Content-Disposition'] = `attachment; filename="file.${ext}"; filename*=UTF-8''${encodeURIComponent(download)}`;
    const range = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
    if (range && (range[1] || range[2])) {
      let start = range[1] ? Number(range[1]) : st.size - Number(range[2]);
      let end = range[1] && range[2] ? Number(range[2]) : st.size - 1;
      start = Math.max(0, start); end = Math.min(end, st.size - 1);
      if (start > end || start >= st.size) { res.writeHead(416, { 'Content-Range': `bytes */${st.size}` }); res.end(); return true; }
      res.writeHead(206, { ...headers, 'Content-Range': `bytes ${start}-${end}/${st.size}`, 'Content-Length': end - start + 1 });
      if (req.method === 'HEAD') return res.end(), true;
      createReadStream(file, { start, end }).pipe(res);
      return true;
    }
    res.writeHead(200, { ...headers, 'Content-Length': st.size });
    if (req.method === 'HEAD') return res.end(), true;
    createReadStream(file).pipe(res);
    return true;
  }
}
