import { build } from 'esbuild';
import { polyfillNode } from 'esbuild-plugin-polyfill-node';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join, relative } from 'node:path';
const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '../..');
const out = join(root, 'js/vendor/access_reader.bundle.js');
await mkdir(dirname(out), { recursive: true });
const result = await build({ absWorkingDir: here, entryPoints: ['entry.mjs'], outfile: out, platform: 'browser', define: { global: 'globalThis' }, bundle: true, format: 'esm', target: ['es2022', 'safari16.4'], plugins: [polyfillNode()], legalComments: 'eof', metafile: true, write: false });
const outputs = result.outputFiles;
if (outputs.length !== 1 || Object.values(result.metafile.outputs).some(o => o.imports.some(i => i.external))) throw new Error('Access bundle must be a single standalone ES module');
// Include license notices for bundled packages, not just comments retained by esbuild.
const roots = new Set();
for (const input of Object.keys(result.metafile.inputs)) {
    const parts = input.split('/');
    const i = parts.lastIndexOf('node_modules');
    if (i < 0) continue;
    roots.add(join(here, ...parts.slice(0, i + (parts[i + 1]?.startsWith('@') ? 3 : 2))));
}
const notices = [];
for (const dir of roots) {
    const files = await readdir(dir);
    const pkg = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
    for (const file of files.filter(f => /^(licen[cs]e|copying|notice)(\.|$)/i.test(f))) {
        notices.push(`${pkg.name}@${pkg.version} / ${file}\n${await readFile(join(dir, file), 'utf8')}`);
    }
}
await writeFile(join(dirname(out), 'access_reader.LICENSES.txt'), notices.join('\n\n' + '='.repeat(72) + '\n\n'));
await writeFile(out, outputs[0].contents);
console.log(`Built ${relative(root, out)} (${outputs[0].contents.length} bytes)`);
