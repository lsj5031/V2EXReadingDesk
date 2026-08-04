import { readFileSync, writeFileSync } from "node:fs";

const { version } = JSON.parse(readFileSync("package.json", "utf8"));

const userScriptPath = "v2ex-reading-desk.user.js";
const userScript = readFileSync(userScriptPath, "utf8");
const versionMetadata = /^(\/\/ @version\s+).*$/m;
if (!versionMetadata.test(userScript)) {
  throw new Error(`Could not find @version metadata in ${userScriptPath}`);
}
const updatedUserScript = userScript.replace(versionMetadata, `$1${version}`);
writeFileSync(userScriptPath, updatedUserScript);

const manifestPath = "preview/manifest.json";
const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
manifest.version = version;
writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

console.log(`Synchronized version ${version}`);
