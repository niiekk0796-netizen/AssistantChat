import {readFile, readdir, access} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
async function files(directory) {
  const entries = await readdir(directory, {withFileTypes: true});
  return (await Promise.all(entries.map(entry => entry.isDirectory()
    ? files(path.join(directory, entry.name)) : path.join(directory, entry.name)))).flat();
}
for (const browser of ['chromium', 'firefox']) {
  const directory = path.join(root, 'dist', browser);
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  const resources = [manifest.background.service_worker || manifest.background.page,
    manifest.action.default_popup, ...Object.values(manifest.icons),
    ...manifest.content_scripts.flatMap(script => script.js)];
  for (const resource of resources) await access(path.join(directory, resource));
  for (const file of await files(path.join(directory, 'src'))) {
    const source = await readFile(file, 'utf8');
    const references = file.endsWith('.html')
      ? [...source.matchAll(/(?:src|href)="([^"]+)"/g)]
      : [...source.matchAll(/(?:from\s+|import\s*)['"](\.[^'"]+)['"]/g)];
    for (const match of references) {
      if (/^(?:https?:|#)/.test(match[1])) continue;
      await access(path.resolve(path.dirname(file), match[1]));
    }
  }
  if (browser === 'firefox' && (manifest.permissions.includes('offscreen') || manifest.background.service_worker)) {
    throw new Error('Firefox manifest contains Chromium-only entries');
  }
  console.log(`Checked ${browser}: resource paths`);
}
