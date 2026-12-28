import crypto from "crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;

function deriveEncryptionKey(): Buffer {
  const raw = process.env.COUNCIL_ENCRYPTION_KEY;
  if (raw && raw.length > 0) {
    // Support 64-char hex keys directly, otherwise SHA-256 derive 32 bytes
    if (/^[0-9a-fA-F]{64}$/.test(raw)) {
      return Buffer.from(raw, "hex");
    }
    return crypto.createHash("sha256").update(raw).digest();
  }

  // Ephemeral process-local fallback for local dev without env var configured.
  // Never logs secrets and never persists plaintext keys.
  const globalForKey = globalThis as unknown as { __councilDevKey?: Buffer };
  if (!globalForKey.__councilDevKey) {
    globalForKey.__councilDevKey = crypto.randomBytes(32);
  }
  return globalForKey.__councilDevKey;
}

export function encryptSecret(plaintext: string): string {
  if (!plaintext) throw new Error("Cannot encrypt empty secret");
  const key = deriveEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  const encrypted = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(":");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted credential payload");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = deriveEncryptionKey();
  const iv = Buffer.from(ivB64, "base64");
  const tag = Buffer.from(tagB64, "base64");
  const encrypted = Buffer.from(dataB64, "base64");
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([
    decipher.update(encrypted),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function getKeyLast4(key: string): string {
  if (!key || key.length < 4) return "••••";
  return key.slice(-4);
}
