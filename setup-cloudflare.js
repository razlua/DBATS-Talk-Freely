// Initial Cloudflare setup. Never overwrite an existing deployment configuration.
import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { randomBytes } from "node:crypto";
const path = "wrangler.prod.jsonc";
const cli = fileURLToPath(
  new URL("./node_modules/wrangler/bin/wrangler.js", import.meta.url),
);
const name = "dbatsf-" + randomBytes(5).toString("hex");
function wrangler(...args) {
  const step = spawnSync(process.execPath, [cli, ...args], {
    stdio: "inherit",
  });
  if (step.error) throw step.error;
  if (step.status !== 0) process.exit(step.status || 1);
}
const config = {
  name,
  main: "worker/index.js",
  compatibility_date: "2025-12-01",
  workers_dev: true,
  vars: { APP_ORIGIN: "https://razlua.github.io" },
};
try {
  writeFileSync(path, JSON.stringify(config, null, 2), { flag: "wx" });
} catch (e) {
  if (e.code !== "EEXIST") throw e;
  console.error(
    "Existing config preserved. Use DEPLOY.md to resume or update.",
  );
  process.exit(1);
}
console.log("Creating Cloudflare D1 and Worker", name);
wrangler(
  "d1",
  "create",
  name,
  "--config",
  path,
  "--binding",
  "DB",
  "--update-config",
);
wrangler(
  "d1",
  "execute",
  "DB",
  "--remote",
  "--config",
  path,
  "--file",
  "worker/schema.sql",
);
wrangler("deploy", "--config", path);
