/**
 * Turns an uploaded syllabus into plain text, entirely on this device.
 *
 * Supported: PDF (with a text layer), Word .docx, .txt / .md, and .rtf.
 * Not supported: old Word .doc files and scanned PDFs (images of text) —
 * those are kept as documents and the user is told plainly.
 */

export interface ExtractResult {
  text: string;
  method: 'text' | 'docx' | 'pdf' | 'rtf';
  /** Set when parsing worked only partly or not at all. */
  warning?: string;
}

export class UnsupportedFileError extends Error {}

const ext = (name: string) => name.toLowerCase().split('.').pop() ?? '';

export async function extractText(file: Blob & { name?: string }): Promise<ExtractResult> {
  const name = file.name ?? '';
  const type = file.type;
  const e = ext(name);
  if (type === 'application/pdf' || e === 'pdf') return extractPdf(file);
  if (e === 'docx' || type === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') return { text: await extractDocx(file), method: 'docx' };
  if (e === 'doc' || type === 'application/msword')
    throw new UnsupportedFileError('Older Word (.doc) files cannot be read here. Save it as .docx or PDF and try again — the original is still kept.');
  if (e === 'rtf' || type === 'application/rtf' || type === 'text/rtf') return { text: rtfToText(await file.text()), method: 'rtf' };
  if (type.startsWith('text/') || ['txt', 'md', 'markdown', 'text', 'csv'].includes(e)) return { text: await file.text(), method: 'text' };
  throw new UnsupportedFileError('This file type cannot be read for syllabus details. PDF, Word (.docx) and text files work.');
}

/* ───────────────────────── PDF (pdf.js, loaded only when needed) ───────────────────────── */

async function extractPdf(file: Blob): Promise<ExtractResult> {
  const pdfjs = await import('pdfjs-dist');
  const worker = await import('pdfjs-dist/build/pdf.worker.min.mjs?url');
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const pages: string[] = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const page = await doc.getPage(p);
    const content = await page.getTextContent();
    let line = '';
    const lines: string[] = [];
    let lastY: number | null = null;
    for (const item of content.items as { str?: string; hasEOL?: boolean; transform?: number[] }[]) {
      if (typeof item.str !== 'string') continue;
      const y = item.transform?.[5] ?? null;
      if (lastY != null && y != null && Math.abs(y - lastY) > 2 && line.trim()) {
        lines.push(line);
        line = '';
      }
      line += item.str;
      lastY = y;
      if (item.hasEOL) {
        lines.push(line);
        line = '';
      }
    }
    if (line.trim()) lines.push(line);
    pages.push(lines.join('\n'));
  }
  await doc.cleanup?.();
  const text = pages.join('\n\n');
  return {
    text,
    method: 'pdf',
    warning: text.replace(/\s/g, '').length < 40 ? 'Very little text was found. This PDF may be a scanned image, which cannot be read here.' : undefined,
  };
}

/* ───────────────────────── Word .docx (a zip of XML) ───────────────────────── */

export async function extractDocx(file: Blob): Promise<string> {
  const xml = await readZipEntry(new Uint8Array(await file.arrayBuffer()), 'word/document.xml');
  if (!xml) throw new UnsupportedFileError('This does not look like a Word document.');
  return docxXmlToText(xml);
}

export function docxXmlToText(xml: string): string {
  return decodeXml(
    xml
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<\/w:tc>/g, '\t')
      .replace(/<[^>]+>/g, ''),
  )
    .split('\n')
    .map((l) => l.replace(/\t+$/, '').trimEnd())
    .join('\n');
}

const decodeXml = (s: string) =>
  s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&amp;/g, '&');

/** Minimal zip reader: finds one entry through the central directory and inflates it. */
export async function readZipEntry(bytes: Uint8Array, wanted: string): Promise<string | null> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65_557); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = view.getUint16(eocd + 10, true);
  let p = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let n = 0; n < count && p + 46 <= bytes.length; n++) {
    if (view.getUint32(p, true) !== 0x02014b50) return null;
    const method = view.getUint16(p + 10, true);
    const compSize = view.getUint32(p + 20, true);
    const nameLen = view.getUint16(p + 28, true);
    const extraLen = view.getUint16(p + 30, true);
    const commentLen = view.getUint16(p + 32, true);
    const localOffset = view.getUint32(p + 42, true);
    const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (name !== wanted) continue;
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    const data = bytes.subarray(start, start + compSize);
    if (method === 0) return dec.decode(data);
    if (method === 8) return dec.decode(await inflateRaw(data));
    return null;
  }
  return null;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/* ───────────────────────── RTF ───────────────────────── */

export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\par[d]?\b ?/g, '\n')
    .replace(/\\line\b ?/g, '\n')
    .replace(/\\tab\b ?/g, '\t')
    .replace(/\\'([0-9a-f]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\{\\\*[^{}]*\}/g, '')
    .replace(/\\[a-z]+-?\d* ?/gi, '')
    .replace(/[{}]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
