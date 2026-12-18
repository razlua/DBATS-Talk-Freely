// Private development preview. Miniflare runs the same Worker without the Wrangler debug routes.
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
const host = process.env.CODEX_PREVIEW_HOST;
const origin = host ? "https://" + host : "http://localhost:3000";
const bundle = await build({
  entryPoints: ["worker/index.js"],
  bundle: true,
  format: "esm",
  write: false,
});
const mf = new Miniflare({
  ...convertV4MiniflareOptions({
    modules: true,
    script: bundle.outputFiles[0].text,
    compatibilityDate: "2025-12-01",
    bindings: { APP_ORIGIN: origin },
    d1Databases: ["DB"],
  }),
  resourcePersistencePath: ".wrangler/preview-db",
  cf: false,
});
const db = await mf.getD1Database("DB");
const schema = await readFile("worker/schema.sql", "utf8");
await db.exec(
  schema.replace(/CREATE TRIGGER[^]*?END;/, (s) => s.replaceAll("\n", " ")),
);
const types = new Map([
  ["index.html", "text/html"],
  ["terms.html", "text/html"],
  ["privacy.html", "text/html"],
  ["style.css", "text/css"],
  ["app.js", "text/javascript"],
  ["bat.svg", "image/svg+xml"],
  ["third-party.txt", "text/plain"],
]);
createServer(async (req, res) => {
  try {
    if (req.url === "/api" && req.method === "POST") {
      if (req.headers.origin !== origin) return res.writeHead(403).end();
      const chunks = [];
      let size = 0;
      for await (const part of req) {
        size += part.length;
        if (size > 100000) return res.writeHead(413).end();
        chunks.push(part);
      }
      const response = await mf.dispatchFetch(origin + "/api", {
        method: "POST",
        body: Buffer.concat(chunks),
        headers: {
          "Content-Type": req.headers["content-type"] || "",
          Origin: origin,
          "CF-Connecting-IP": req.socket.remoteAddress,
        },
      });
      res
        .writeHead(response.status, {
          "Content-Type": "application/json",
          "Cache-Control": "no-store",
        })
        .end(await response.text());
      return;
    }
    const file = req.url === "/" ? "index.html" : req.url.slice(1);
    if (!types.has(file) || req.method !== "GET")
      return res.writeHead(404).end();
    const data = await readFile("dist/" + file);
    res
      .writeHead(200, {
        "Content-Type": types.get(file) + "; charset=utf-8",
        "Cache-Control": "no-store",
      })
      .end(data);
  } catch {
    res.writeHead(500).end();
  }
}).listen(3000, host ? "0.0.0.0" : "127.0.0.1");
