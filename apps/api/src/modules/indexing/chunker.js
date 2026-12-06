import crypto from 'node:crypto';

export const MAX_CHUNK_LINES = 40;
export const OVERLAP_LINES = 4;
const MAX_CHUNK_CHARS = 4000; // guards against minified or very long lines
const GAP_NAME = '(top-level code)';

// Qdrant point IDs must be UUIDs or integers. Same input always gives the same ID,
// so re-indexing overwrites instead of duplicating (idempotent).
export function chunkPointId(repositoryId, path, startLine, endLine) {
  const h = crypto.createHash('sha256').update(`${repositoryId}\n${path}\n${startLine}\n${endLine}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20, 32)}`;
}

// Splits a line range into windows of at most `max` lines that overlap by `overlap` lines
export function splitIntoWindows(start, end, max = MAX_CHUNK_LINES, overlap = OVERLAP_LINES) {
  const windows = [];
  let s = start;
  while (s <= end) {
    const e = Math.min(end, s + max - 1);
    windows.push({ startLine: s, endLine: e });
    if (e === end) break;
    s = e - overlap + 1;
  }
  return windows;
}

function makeChunk(lines, { path, language, startLine, endLine, symbolName, kind }) {
  let text = lines.slice(startLine - 1, endLine).join('\n');
  if (text.trim() === '') return null;
  const truncated = text.length > MAX_CHUNK_CHARS;
  if (truncated) text = text.slice(0, MAX_CHUNK_CHARS);
  return { path, language, startLine, endLine, symbolName, kind, text, truncated };
}

// Turns a line range into one or more chunks (more if it is longer than MAX_CHUNK_LINES)
function emitRange(chunks, lines, base) {
  const windows = splitIntoWindows(base.startLine, base.endLine);
  windows.forEach((w, i) => {
    const symbolName = windows.length > 1 ? `${base.symbolName} (part ${i + 1}/${windows.length})` : base.symbolName;
    const chunk = makeChunk(lines, { ...base, ...w, symbolName });
    if (chunk) chunks.push(chunk);
  });
}

// Top-level functions and classes as non-overlapping, sorted ranges.
// Methods are skipped because their class range already covers them.
function symbolRanges(symbols, lineCount) {
  const raw = [];
  for (const c of symbols.classes ?? []) {
    raw.push({ name: c.name, kind: 'class', startLine: c.startLine, endLine: c.endLine });
  }
  for (const f of symbols.functions ?? []) {
    if (f.className) continue;
    raw.push({ name: f.name, kind: f.kind, startLine: f.startLine, endLine: f.endLine });
  }
  raw.sort((a, b) => a.startLine - b.startLine || b.endLine - a.endLine);

  const ranges = [];
  let lastEnd = 0;
  for (const r of raw) {
    const startLine = Math.max(1, r.startLine, lastEnd + 1);
    const endLine = Math.min(lineCount, r.endLine);
    if (startLine > endLine) continue; // fully inside a previous range
    ranges.push({ ...r, startLine, endLine });
    lastEnd = endLine;
  }
  return ranges;
}

// Code between symbols (imports, setup, inline callbacks). Blank edges are trimmed.
function emitGap(chunks, lines, base, from, to) {
  let start = from;
  let end = to;
  while (start <= end && lines[start - 1].trim() === '') start++;
  while (end >= start && lines[end - 1].trim() === '') end--;
  if (start > end) return;
  emitRange(chunks, lines, { ...base, startLine: start, endLine: end, symbolName: GAP_NAME, kind: 'gap' });
}

/**
 * Pure function. `symbols` = { functions, classes } from Stage 3 for code files, or null for text/config files.
 * Returns chunks: { path, language, startLine, endLine, symbolName, kind, text, truncated }
 * Every non-blank line of the file ends up in at least one chunk.
 */
export function chunkFile({ path, language, text, symbols }) {
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').split('\n');
  const chunks = [];
  const base = { path, language };

  if (!symbols) {
    emitRange(chunks, lines, { ...base, startLine: 1, endLine: lines.length, symbolName: path, kind: 'text' });
    return chunks;
  }

  let cursor = 1;
  for (const r of symbolRanges(symbols, lines.length)) {
    if (r.startLine > cursor) emitGap(chunks, lines, base, cursor, r.startLine - 1);
    emitRange(chunks, lines, { ...base, startLine: r.startLine, endLine: r.endLine, symbolName: r.name, kind: r.kind });
    cursor = r.endLine + 1;
  }
  if (cursor <= lines.length) emitGap(chunks, lines, base, cursor, lines.length);
  return chunks;
}

// The text that gets embedded: a small header helps the model connect questions to file names
export function toEmbeddingText(chunk) {
  return `File: ${chunk.path}\nSymbol: ${chunk.symbolName}\n\n${chunk.text}`;
}