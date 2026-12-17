import {cp, mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';

const root = fileURLToPath(new URL('../', import.meta.url));
const base = JSON.parse(await readFile(path.join(root, 'manifest.json'), 'utf8'));
for (const browser of ['chromium', 'firefox']) {
  const destination = path.join(root, 'dist', browser);
  await rm(destination, {recursive: true, force: true});
  await mkdir(destination, {recursive: true});
  for (const directory of ['src', 'assets']) {
    await cp(path.join(root, directory), path.join(destination, directory), {recursive: true});
  }
  const manifest = structuredClone(base);
  if (browser === 'firefox') {
    await cp(path.join(root, 'src/platform/firefox.js'), path.join(destination, 'src/platform/runtime.js'));
    delete manifest.minimum_chrome_version;
    manifest.permissions = manifest.permissions.filter(permission => permission !== 'offscreen');
    manifest.background = {page: 'src/background/background.html'};
    manifest.browser_specific_settings = {gecko: {
      id: 'reply-assistant@shkolkovo-assistant.local',
      strict_min_version: '142.0',
      data_collection_permissions: {required: ['none']}
    }};
  }
  await rm(path.join(destination, 'src/platform/firefox.js'));
  await writeFile(path.join(destination, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`Built dist/${browser}`);
}
