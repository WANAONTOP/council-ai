import { v4 as uuidv4 } from "uuid";
import { fenceUntrustedContent } from "./security";
import type { SourceCitation, UploadedDocument } from "./types";

const CHUNK_SIZE = 1000;
const CHUNK_OVERLAP = 150;

export function chunkText(
  text: string,
  filename: string
): UploadedDocument["chunks"] {
  const normalized = text.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  // Detect form-feed page breaks if present
  const pages = normalized.split("\f");
  const chunks: UploadedDocument["chunks"] = [];
  let globalIndex = 0;

  for (let p = 0; p < pages.length; p++) {
    const pageText = pages[p].trim();
    if (!pageText) continue;
    let cursor = 0;
    while (cursor < pageText.length) {
      const slice = pageText.slice(cursor, cursor + CHUNK_SIZE).trim();
      if (slice.length > 0) {
        chunks.push({
          id: `${filename.slice(0, 12)}-${uuidv4().slice(0, 8)}`,
          index: globalIndex++,
          pageNumber: pages.length > 1 ? p + 1 : undefined,
          content: slice,
        });
      }
      if (cursor + CHUNK_SIZE >= pageText.length) break;
      cursor += CHUNK_SIZE - CHUNK_OVERLAP;
    }
  }
  return chunks;
}

function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2);
}

function scoreChunk(queryTokens: string[], chunkContent: string): number {
  if (queryTokens.length === 0) return 0;
  const chunkTokens = tokenize(chunkContent);
  if (chunkTokens.length === 0) return 0;
  const freq = new Map<string, number>();
  for (const t of chunkTokens) {
    freq.set(t, (freq.get(t) ?? 0) + 1);
  }
  let score = 0;
  for (const qt of queryTokens) {
    const count = freq.get(qt) ?? 0;
    if (count > 0) score += 1 + Math.log(1 + count);
  }
  return score / Math.sqrt(chunkTokens.length);
}

export function retrieveRelevantChunks(
  documents: UploadedDocument[],
  query: string,
  topK = 5
): {
  contextText: string;
  citations: SourceCitation[];
} {
  if (!documents.length) {
    return { contextText: "", citations: [] };
  }

  const queryTokens = Array.from(new Set(tokenize(query)));
  const scored: Array<{
    doc: UploadedDocument;
    chunk: UploadedDocument["chunks"][number];
    score: number;
  }> = [];

  for (const doc of documents) {
    for (const chunk of doc.chunks) {
      scored.push({
        doc,
        chunk,
        score: scoreChunk(queryTokens, chunk.content),
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  const selected = scored.slice(0, topK);
  if (!selected.length) return { contextText: "", citations: [] };

  const blocks = selected.map((item, i) => {
    const pageLabel = item.chunk.pageNumber ? ` (p. ${item.chunk.pageNumber})` : "";
    return `[Doc ${i + 1}: ${item.doc.filename}${pageLabel}]\n${item.chunk.content}`;
  });

  const citations: SourceCitation[] = selected.map((item, i) => ({
    id: `doc-cit-${i}-${uuidv4().slice(0, 6)}`,
    title: `${item.doc.filename}${item.chunk.pageNumber ? ` (p. ${item.chunk.pageNumber})` : ""}`,
    snippet: item.chunk.content.slice(0, 220),
    sourceType: "document",
    verificationStatus: "verified",
    pageNumber: item.chunk.pageNumber,
  }));

  return {
    contextText: fenceUntrustedContent("uploaded_documents", blocks.join("\n\n")),
    citations,
  };
}
