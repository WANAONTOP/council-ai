import fs from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const root = process.cwd();
const src = fs.readFileSync(path.join(root, "cloudflare", "worker.ts"), "utf8");
const out = ts.transpileModule(src, {
  compilerOptions: {
    module: ts.ModuleKind.ESNext,
    target: ts.ScriptTarget.ES2022,
    removeComments: false,
  },
});

const outPath = path.join(root, "cloudflare", "worker.mjs");
fs.writeFileSync(outPath, out.outputText, "utf8");

const publicDir = path.join(root, "cloudflare", "public");
const files = ["index.html", "style.css", "app.js"];
const manifest = {};
for (const f of files) {
  const buf = fs.readFileSync(path.join(publicDir, f));
  const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 32);
  manifest[`/${f}`] = { hash, size: buf.length };
}

fs.writeFileSync(
  path.join(root, "cloudflare", "asset-manifest.json"),
  JSON.stringify(manifest, null, 2),
  "utf8"
);

console.log(`Built worker.mjs (${out.outputText.length} bytes)`);
console.log("Manifest:", JSON.stringify(manifest));
