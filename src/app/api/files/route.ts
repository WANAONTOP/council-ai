import { NextRequest, NextResponse } from "next/server";
import { v4 as uuidv4 } from "uuid";
import { chunkText } from "@/lib/rag";
import { redactErrorMessage } from "@/lib/security";
import { listDocuments, saveDocument } from "@/lib/store";
import type { UploadedDocument } from "@/lib/types";

export const runtime = "nodejs";

const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8 MB
const ALLOWED_EXTENSIONS = [
  ".txt",
  ".md",
  ".csv",
  ".json",
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".py",
  ".go",
  ".rs",
  ".sql",
  ".yaml",
  ".yml",
  ".pdf",
  ".docx",
  ".png",
  ".jpg",
  ".jpeg",
  ".webp",
];

function extractReadableText(buffer: Buffer, filename: string, mimeType: string): string {
  const lower = filename.toLowerCase();
  if (mimeType.startsWith("image/")) {
    return `[Image attachment: ${filename} (${Math.round(buffer.length / 1024)} KB). Attach a vision-capable model to analyze visual contents.]`;
  }
  if (lower.endsWith(".pdf")) {
    // Lightweight text-stream extraction without native bindings
    const raw = buffer.toString("latin1");
    const strings: string[] = [];
    const matches = raw.match(/\(([^()]{3,200})\)\s*Tj/g) ?? [];
    for (const m of matches.slice(0, 400)) {
      const cleaned = m.replace(/^\(/, "").replace(/\)\s*Tj$/, "").replace(/\\[nrt]/g, " ");
      if (/[a-zA-Z0-9]{2,}/.test(cleaned)) strings.push(cleaned);
    }
    if (strings.length > 0) return strings.join("\n");
    return `[PDF uploaded: ${filename} (${Math.round(buffer.length / 1024)} KB). Note: scanned or compressed PDF text could not be extracted locally; paste key excerpts or convert to text/Markdown for full RAG fidelity.]`;
  }
  if (lower.endsWith(".docx")) {
    const raw = buffer.toString("utf8");
    const stripped = raw.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
    if (stripped.length > 100 && /[a-zA-Z]{4,}/.test(stripped.slice(0, 300))) {
      return stripped.slice(0, 40000);
    }
    return `[DOCX uploaded: ${filename} (${Math.round(buffer.length / 1024)} KB). For best fidelity on compressed DOCX archives, export key sections as Markdown or TXT.]`;
  }
  return buffer.toString("utf8").slice(0, 100_000);
}

export async function GET() {
  return NextResponse.json({
    documents: listDocuments().map((d) => ({
      id: d.id,
      filename: d.filename,
      mimeType: d.mimeType,
      sizeBytes: d.sizeBytes,
      chunkCount: d.chunkCount,
      charCount: d.charCount,
      createdAt: d.createdAt,
    })),
  });
}

export async function POST(req: NextRequest) {
  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "No file uploaded" }, { status: 400 });
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return NextResponse.json({ error: "File exceeds 8 MB limit" }, { status: 400 });
    }

    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120);
    const lower = safeName.toLowerCase();
    const allowed =
      ALLOWED_EXTENSIONS.some((ext) => lower.endsWith(ext)) ||
      file.type.startsWith("text/") ||
      file.type.startsWith("image/");
    if (!allowed) {
      return NextResponse.json(
        { error: "Unsupported file type. Upload TXT, MD, CSV, PDF, DOCX, image, or source code." },
        { status: 400 }
      );
    }

    const arrayBuffer = await file.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const extracted = extractReadableText(buffer, safeName, file.type);
    const chunks = chunkText(extracted, safeName);

    const doc: UploadedDocument = {
      id: `doc-${uuidv4().slice(0, 8)}`,
      filename: safeName,
      mimeType: file.type || "text/plain",
      sizeBytes: file.size,
      chunkCount: chunks.length,
      charCount: extracted.length,
      createdAt: new Date().toISOString(),
      chunks,
    };

    saveDocument(doc);
    return NextResponse.json({
      document: {
        id: doc.id,
        filename: doc.filename,
        mimeType: doc.mimeType,
        sizeBytes: doc.sizeBytes,
        chunkCount: doc.chunkCount,
        charCount: doc.charCount,
        createdAt: doc.createdAt,
      },
    });
  } catch (err) {
    return NextResponse.json({ error: redactErrorMessage(err) }, { status: 500 });
  }
}
