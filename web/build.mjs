// Compile l'application React en un seul fichier : ../cockpit.html
import { build } from "esbuild";
import { readFileSync, writeFileSync } from "node:fs";
const r = await build({ entryPoints: ["src/App.jsx"], bundle: true, minify: true, write: false, format: "iife",
  define: { "process.env.NODE_ENV": '"production"' }, legalComments: "none" });
const js = r.outputFiles[0].text.replace(/<\/script/g, "<\\/script");
const css = readFileSync("src/style.css", "utf8");
writeFileSync("../cockpit.html", `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>Cockpit risque de crédit IFRS 9</title>
<style>${css}</style></head><body><div id="root"></div><script>${js}</script></body></html>`);
