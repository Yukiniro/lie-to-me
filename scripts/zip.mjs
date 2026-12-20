import { crc32, deflateRawSync } from "node:zlib";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";

function dosDateTime(date) {
  const year = Math.max(date.getFullYear(), 1980);
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

function encodeName(name) {
  return Buffer.from(name.replaceAll("\\", "/"), "utf8");
}

function u16(value) {
  const buf = Buffer.alloc(2);
  buf.writeUInt16LE(value);
  return buf;
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value >>> 0);
  return buf;
}

export async function collectFiles(root, entries, options = {}) {
  const skip = options.skip ?? (() => false);
  const files = [];

  async function walk(relative) {
    const normalized = relative.replaceAll("\\", "/");
    if (skip(normalized)) return;
    const full = path.join(root, relative);
    const info = await stat(full);
    if (info.isDirectory()) {
      const children = await readdir(full);
      for (const child of children.sort()) {
        await walk(path.join(relative, child));
      }
      return;
    }
    if (info.isFile())
      files.push({ relative: normalized, full, mtime: info.mtime, size: info.size });
  }

  for (const entry of entries) {
    await walk(entry);
  }
  return files;
}

export async function writeZip(archivePath, files) {
  await mkdir(path.dirname(archivePath), { recursive: true });
  const locals = [];
  const centrals = [];
  let offset = 0;

  for (const file of files) {
    const data = await readFile(file.full);
    const compressed = deflateRawSync(data);
    const useDeflate = compressed.length < data.length;
    const payload = useDeflate ? compressed : data;
    const method = useDeflate ? 8 : 0;
    const name = encodeName(file.relative);
    const stamp = dosDateTime(file.mtime ?? new Date());
    const crc = crc32(data);
    const local = Buffer.concat([
      u32(0x04034b50),
      u16(20),
      u16(0x0800),
      u16(method),
      u16(stamp.time),
      u16(stamp.date),
      u32(crc),
      u32(payload.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      name,
      payload,
    ]);
    const central = Buffer.concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0x0800),
      u16(method),
      u16(stamp.time),
      u16(stamp.date),
      u32(crc),
      u32(payload.length),
      u32(data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }

  const centralDir = Buffer.concat(centrals);
  const end = Buffer.concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  await writeFile(archivePath, Buffer.concat([...locals, centralDir, end]));
  return archivePath;
}

export function listZipEntries(buffer) {
  const names = [];
  let offset = 0;
  while (offset + 4 <= buffer.length) {
    const signature = buffer.readUInt32LE(offset);
    if (signature === 0x02014b50) {
      const nameLen = buffer.readUInt16LE(offset + 28);
      const extraLen = buffer.readUInt16LE(offset + 30);
      const commentLen = buffer.readUInt16LE(offset + 32);
      names.push(buffer.subarray(offset + 46, offset + 46 + nameLen).toString("utf8"));
      offset += 46 + nameLen + extraLen + commentLen;
      continue;
    }
    if (signature === 0x04034b50) {
      const nameLen = buffer.readUInt16LE(offset + 26);
      const extraLen = buffer.readUInt16LE(offset + 28);
      const compressed = buffer.readUInt32LE(offset + 18);
      offset += 30 + nameLen + extraLen + compressed;
      continue;
    }
    if (signature === 0x06054b50) break;
    offset += 1;
  }
  return names;
}
