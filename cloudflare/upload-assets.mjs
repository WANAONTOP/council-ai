import fs from "node:fs";
import path from "node:path";

const accountId = "623a33c021d3b723317ebf1a69937139";
const uploadJwt = process.argv[2];
if (!uploadJwt) {
  console.error("Usage: node upload-assets.mjs <uploadJwt>");
  process.exit(1);
}

const manifest = JSON.parse(
  fs.readFileSync(path.join(process.cwd(), "cloudflare", "asset-manifest.json"), "utf8")
);
const mimes = {
  "/style.css": "text/css",
  "/index.html": "text/html",
  "/app.js": "application/javascript",
};

let completionJwt = "";
for (const [route, meta] of Object.entries(manifest)) {
  const buf = fs.readFileSync(path.join(process.cwd(), "cloudflare", "public", route.slice(1)));
  const form = new FormData();
  form.append(meta.hash, new Blob([buf.toString("base64")], { type: mimes[route] }), meta.hash);
  const res = await fetch(
    `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/assets/upload?base64=true`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${uploadJwt}` },
      body: form,
    }
  );
  const data = await res.json();
  if (!res.ok || !data.success) {
    console.error("Upload failed for", route, JSON.stringify(data));
    process.exit(1);
  }
  console.log("Uploaded:", route, "jwt?", Boolean(data.result?.jwt));
  if (data.result?.jwt) completionJwt = data.result.jwt;
}

fs.writeFileSync(path.join(process.cwd(), "cloudflare", ".completion-jwt"), completionJwt, "utf8");
console.log("Completion JWT saved.");
