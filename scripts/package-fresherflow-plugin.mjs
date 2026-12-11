#!/usr/bin/env node
/**
 * Builds the plugin submission ZIP for the OpenAI portal
 * (developers.openai.com/plugins/deploy/submission).
 *
 * Structure the portal accepts (submission-errors reference):
 * - exactly one plugin root: the single top-level `fresherflow/` directory,
 *   with no sibling files at the archive root;
 * - forward-slash entry paths, relative, no `..`, at most 20 segments;
 * - no `.app.json` / app references and no lifecycle hooks in a public ZIP;
 * - no secrets: the package must never carry credentials (the manifest
 *   rejects clientSecret; keep .env / key material out of the folder).
 *
 * Usage: pnpm plugin:package [output-path]
 * Default output: plugins/fresherflow-plugin.zip (gitignored upload artifact).
 * The zip is deterministic: sorted entries and a fixed 1980-01-01 timestamp.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(ROOT, 'plugins', 'fresherflow');
const OUT = process.argv[2] ? resolve(process.argv[2]) : join(ROOT, 'plugins', 'fresherflow-plugin.zip');

const CRC_TABLE = (() => {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
        let c = n;
        for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
        table[n] = c >>> 0;
    }
    return table;
})();

function crc32(buf) {
    let crc = 0xffffffff;
    for (const byte of buf) crc = CRC_TABLE[(crc ^ byte) & 0xff] ^ (crc >>> 8);
    return (crc ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, base = dir) {
    const out = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...collectFiles(full, base));
        else if (entry.isFile()) out.push(full);
        else throw new Error(`Unsupported archive member type: ${full}`);
    }
    return out.sort();
}

const manifestPath = join(SRC, 'plugin.json');
if (!existsSync(manifestPath)) throw new Error(`plugin.json missing at ${manifestPath}`);
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
if (!manifest.name || !manifest.version) throw new Error('plugin.json needs name and version');

const files = collectFiles(SRC);
if (files.length === 0) throw new Error('Plugin folder is empty');
if (files.length > 5000) throw new Error(`Too many entries: ${files.length} > 5000`);

const DOS_TIME = 0;
const DOS_DATE = ((1980 - 1980) << 9) | (1 << 5) | 1; // 1980-01-01
const localParts = [];
const centralParts = [];
let offset = 0;

for (const full of files) {
    const rel = full.slice(SRC.length + 1).split(sep).join('/');
    const name = `fresherflow/${rel}`;
    const base = rel.split('/').pop();
    if (name.split('/').length > 20) throw new Error(`Path too deep (>20 segments): ${name}`);
    if (/^\.env($|\.)|\.(pem|key)$/i.test(base) || /secret|credential/i.test(base)) {
        throw new Error(`Refusing to package secret-like file: ${name}`);
    }
    if (rel === '.app.json' || rel.startsWith('hooks/')) {
        throw new Error(`Public submission ZIPs must not include apps/hooks: ${name}`);
    }
    const data = readFileSync(full);
    if (data.length > 100 * 1024 * 1024) throw new Error(`Entry too large: ${name}`);
    const compressed = deflateRawSync(data, { level: 9 });
    const crc = crc32(data);
    const nameBuf = Buffer.from(name, 'utf8');

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4); // version needed
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(8, 8); // deflate
    local.writeUInt16LE(DOS_TIME, 10);
    local.writeUInt16LE(DOS_DATE, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    localParts.push(local, nameBuf, compressed);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE((3 << 8) | 20, 4); // made by: Unix, ZIP 2.0
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_TIME, 12);
    central.writeUInt16LE(DOS_DATE, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + compressed.length;
    console.log(`  ${name}  (${data.length} bytes)`);
}

const centralBuf = Buffer.concat(centralParts);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50, 0);
end.writeUInt16LE(files.length, 8);
end.writeUInt16LE(files.length, 10);
end.writeUInt32LE(centralBuf.length, 12);
end.writeUInt32LE(offset, 16);

mkdirSync(dirname(OUT), { recursive: true });
const zip = Buffer.concat([...localParts, centralBuf, end]);
writeFileSync(OUT, zip);
const sha256 = createHash('sha256').update(zip).digest('hex');
console.log(`\nPlugin ZIP written: ${OUT}`);
console.log(`  plugin ${manifest.name}@${manifest.version} · ${files.length} entries · ${zip.length} bytes`);
console.log(`  sha256 ${sha256}`);