import { mkdir, open, readFile, realpath, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { publicExampleWork } from "../web/app/api/buyer-preview.ts";
import { isRepositoryPath } from "../web/lib/repository.ts";

const vercel = process.argv[2] === "--vercel";
const [apiOrigin, destination, previewOrigin, ...extra] = process.argv.slice(vercel ? 3 : 2);
const api = URL.parse(apiOrigin ?? "");
if (extra.length || !destination || !api || api.origin !== apiOrigin ||
  !/^https:\/\/[a-z\d.-]+(?::\d{1,5})?$/.test(apiOrigin) ||
  (previewOrigin !== undefined && (!vercel || !/^https:\/\/[a-z\d](?:[a-z\d-]*[a-z\d])?\.vercel\.app$/.test(previewOrigin)))) {
  throw new Error("Pass a buyer HTTPS origin and a new folder outside the checkout. For a Vercel preview, add the public Vercel origin.");
}

const requested = resolve(destination);
const output = join(await realpath(dirname(requested)), basename(requested));
if (isRepositoryPath(output)) throw new Error("Choose an output folder outside the repository.");

const source = new URL("../web/app/", import.meta.url);
const [html, style, script, favicon] = await Promise.all([
  readFile(new URL("index.html", source), "utf8"),
  readFile(new URL("globals.css", source)),
  readFile(new URL("app.js", source)),
  readFile(new URL("favicon.svg", source)),
]);
const marker = '<meta name="routemill-buyer-api" content="">';
if (!html.includes(marker)) throw new Error("The workspace template is missing its buyer API setting.");
let page = html.replace(marker, '<meta name="routemill-buyer-api" content="' + api.origin + '">');
const previewDir = join(output, "api");
if (previewOrigin) {
  const previewMarker = '<meta name="routemill-public-preview" content="">';
  if (!page.includes(previewMarker)) throw new Error("The workspace template is missing its public preview setting.");
  page = page.replace(previewMarker, '<meta name="routemill-public-preview" content="/api/preview">');
}

const site = vercel ? join(output, "public") : output;
const files: [string, string | Buffer][] = [
  [join(site, "app.js"), script],
  [join(site, "styles.css"), style],
  [join(site, "index.html"), page],
  [join(site, "favicon.svg"), favicon],
];
if (vercel) {
  const contentSecurityPolicy = [
    "default-src 'none'",
    "script-src 'self'",
    "img-src 'self'",
    "style-src 'self' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "connect-src " + (previewOrigin ? "'self' " : "") + api.origin,
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const config = {
    framework: null,
    buildCommand: "",
    installCommand: "",
    outputDirectory: "public",
    headers: [{ source: "/(.*)", headers: [
      { key: "Content-Security-Policy", value: contentSecurityPolicy },
      { key: "Referrer-Policy", value: "no-referrer" },
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Robots-Tag", value: "noindex" },
    ] }],
  };
  files.push([join(output, "vercel.json"), JSON.stringify(config, null, 2) + "\n"]);
}
if (previewOrigin) {
  const preview = await readFile(new URL("api/buyer-preview.ts", source), "utf8");
  const { workCommitment } = await import("../web/lib/work.ts");
  files.push([join(previewDir, "preview.ts"), preview + "\nexport default createBuyerPreview(" +
    JSON.stringify(api.origin) + ", " + JSON.stringify(previewOrigin) + ", process.env.ROUTEMILL_PREVIEW_TOKEN, " +
    JSON.stringify(workCommitment(publicExampleWork)) + ");\n"]);
}
const created: string[] = [];
await mkdir(output);
try {
  if (vercel) await mkdir(site);
  if (previewOrigin) await mkdir(previewDir);
  for (const [path, content] of files) {
    const file = await open(path, "wx");
    created.push(path);
    try {
      await file.writeFile(content);
    } finally {
      await file.close();
    }
  }
} catch (error) {
  await Promise.allSettled(created.map((path) => unlink(path)));
  if (previewOrigin) await rmdir(previewDir).catch(() => {});
  if (vercel) await rmdir(site).catch(() => {});
  await rmdir(output).catch(() => {});
  throw error;
}
console.log((vercel ? "Vercel" : "DeWEB") + " website folder ready at " + output);
