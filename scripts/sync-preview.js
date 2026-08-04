import { readFileSync, writeFileSync } from "node:fs";

const sourcePath = "v2ex-reading-desk.user.js";
const previewPath = "preview/content.js";
const source = readFileSync(sourcePath, "utf8");
const metadataEnd = source.indexOf("// ==/UserScript==");

if (metadataEnd < 0) {
  throw new Error(`Could not find userscript metadata in ${sourcePath}`);
}

const bodyStart = source.indexOf("\n", metadataEnd) + 1;
writeFileSync(previewPath, source.slice(bodyStart));
console.log(`Synchronized ${previewPath}`);
