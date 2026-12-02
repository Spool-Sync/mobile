// Manual check: the phone's catalogue reader against the server's, on a ZIP.
//   npx tsx test/catalogue-parity.ts <path/to/openprinttag-database.zip> <path/to/backend>
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

import { readCatalogue } from '../src/local/catalogue';

async function main() {
  const [zipPath, backend] = process.argv.slice(2);
  const bytes = new Uint8Array(readFileSync(zipPath));
  const t0 = Date.now();
  const phone = await readCatalogue(bytes);
  const t1 = Date.now();
  const server = await (await import(pathToFileURL(`${backend}/src/services/openPrintTagCatalogue.js`).href)).readCatalogue(Buffer.from(bytes));
  // Compared as multisets: the database repeats some uuids, and the two ZIP
  // readers list files in different orders.
  const canon = (r: any) => JSON.stringify(Object.entries(r).sort());
  const count = (rows: any[]) => rows.reduce((m, r) => m.set(canon(r), (m.get(canon(r)) ?? 0) + 1), new Map<string, number>());
  const a = count(phone.materials);
  const b = count(server.materials);
  let diff = 0;
  for (const [k, n] of a) if (b.get(k) !== n) diff++;
  for (const [k, n] of b) if (a.get(k) !== n) diff++;
  const dupes = phone.materials.length - new Set(phone.materials.map((r: any) => r.optMaterialUuid)).size;
  console.log({ phone: phone.materials.length, server: server.materials.length, skipped: [phone.skipped, server.skipped], diff, dupes, phoneMs: t1 - t0 });
}

void main();
