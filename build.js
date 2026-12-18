import { build } from "esbuild";
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
const api = process.env.DBATSF_API || "";
if (api && (new URL(api).origin !== api || !api.startsWith("https://")))
  throw Error("Set DBATSF_API to an HTTPS Worker origin");
await mkdir("dist", { recursive: true });
await cp("public", "dist", { recursive: true });
const html = await readFile("public/index.html", "utf8");
await writeFile("dist/index.html", html.replace("WORKER_ORIGIN", api));
const result = await build({
  metafile: true,
  entryPoints: ["src/app.js"],
  bundle: true,
  minify: true,
  outfile: "dist/app.js",
  define: { API_ORIGIN: JSON.stringify(api) },
});
const packages = new Set(
  Object.keys(result.metafile.inputs)
    .map((name) => name.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)?.[0])
    .filter(Boolean),
);
const notices = [];
for (const dir of packages) {
  const pkg = JSON.parse(await readFile(dir + "/package.json", "utf8"));
  const license = await readFile(dir + "/LICENSE", "utf8").catch(() =>
    readFile(dir + "/LICENSE.md", "utf8"),
  );
  notices.push(pkg.name + " " + pkg.version + "\n" + license);
}
await writeFile("dist/third-party.txt", notices.join("\n\n"));
await writeFile("dist/.nojekyll", "");
