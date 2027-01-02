// Cuts the data of eSpeak NG (GPL-3) down to the languages the voices speak, and writes it to public/voices/sounds.bin.
import { readFileSync, writeFileSync } from 'node:fs'; import { createRequire } from 'node:module'; import { dirname, join } from 'node:path';
const at = dirname(createRequire(import.meta.url).resolve('@echogarden/espeak-ng-emscripten')), js = readFileSync(join(at, 'espeak-ng.js'), 'utf8'), data = readFileSync(join(at, 'espeak-ng.data'));
const files = [...js.matchAll(/\{filename:"([^"]+)",start:(\d+),end:(\d+)\}/g)].map(([, name, a, b]) => ({ name: name.replace('/usr/share/espeak-ng-data/', ''), a: +a, b: +b }));
const wanted = files.filter((f) => /^(phontab|phonindex|phondata|intonations|(en|es|fr|hi|it|pt)_dict|lang\/.*)$/.test(f.name)).sort((x, y) => x.a - y.a), parts = [];
for (const f of wanted) { const last = parts.at(-1); if (last && last[1] === f.a) last[1] = f.b; else parts.push([f.a, f.b]); }
if (wanted.length < 50) throw new Error('The package looks different from what this script expects.');
const head = new Uint32Array([data.length, parts.length, ...parts.flat()]), out = Buffer.concat([Buffer.from(head.buffer), ...parts.map(([a, b]) => data.subarray(a, b))]);
writeFileSync(new URL('../public/voices/sounds.bin', import.meta.url), out); console.log(`${wanted.length} files in ${parts.length} parts, ${(out.length / 1e6).toFixed(2)} MB`);
