/** The media library and projects: rows in SQLite, files in data/media named by id. */
import { randomBytes } from 'node:crypto';
import { mkdirSync, rmSync } from 'node:fs';
import { open, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import type { DatabaseSync } from 'node:sqlite';
import type { Asset, AssetKind, Project } from '../src/engine/types.ts';
import { probe, sniff, SNIFF_BYTES, type Dimensions, type Tools } from './media.ts';
import { Problem } from './problem.ts';

interface AssetRow {
  id: string; kind: AssetKind; name: string; file: string; mime: string; width: number; height: number; duration: number;
  bytes: number; created: number; origin: Asset['origin']; recipe: string;
}

export interface NewAsset {
  name: string;
  origin: Asset['origin'];
  recipe?: unknown;
  /** Used only for what cannot be read from the file itself. */
  hint?: Partial<Dimensions>;
}

export const newId = () => randomBytes(8).toString('hex');

const megabytes = (bytes: number) => `${Math.round(bytes / 1024 / 1024)} MB`;

/** For display and for the download name only. It never becomes a path. */
export function cleanName(name: string, fallback = 'Untitled'): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  return base.replace(/\.(jpe?g|png|webp|gif|avif|mp4|m4v|mov|webm)$/i, '').replace(/[\p{Cc}\p{Cf}]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 120) || fallback;
}

const toAsset = (row: AssetRow): Asset => ({
  id: row.id, kind: row.kind, name: row.name, url: `/media/${row.id}`, mime: row.mime, width: row.width, height: row.height, duration: row.duration,
  bytes: row.bytes, createdAt: row.created, origin: row.origin, recipe: JSON.parse(row.recipe),
});

export function createStore(db: DatabaseSync, dir: string, tools: () => Promise<Tools>) {
  const media = path.join(dir, 'media'), temp = path.join(dir, 'tmp');
  rmSync(temp, { recursive: true, force: true });
  for (const folder of [media, temp]) mkdirSync(folder, { recursive: true });

  const insert = db.prepare('INSERT INTO assets (id, kind, name, file, mime, width, height, duration, bytes, created, origin, recipe) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  const one = db.prepare('SELECT * FROM assets WHERE id = ?');
  const row = (id: string) => one.get(id) as AssetRow | undefined;

  let latest = (db.prepare('SELECT MAX(created) AS latest FROM assets').get() as { latest: number | null }).latest ?? 0;
  /** Strictly increasing, so "everything before this one" never skips or repeats an item. */
  const now = () => (latest = Math.max(Date.now(), latest + 1));

  const tempFile = () => path.join(temp, newId());

  /** Moves a finished temporary file into the library. */
  const adopt = async (file: string, { name, origin, recipe = null, hint = {} }: NewAsset): Promise<Asset> => {
    const handle = await open(file);
    const head = Buffer.alloc(SNIFF_BYTES);
    const { bytesRead } = await handle.read(head, 0, SNIFF_BYTES, 0).finally(() => handle.close());
    const type = sniff(head.subarray(0, bytesRead));
    if (!type) throw new Problem(415, 'This file type is not supported. Use a JPEG, PNG, WebP, GIF or AVIF picture, or an MP4, WebM or MOV video.');
    const real = await probe(file, type, await tools());
    const usable = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : 0);
    const id = newId(), stored = `${id}.${type.ext}`, { size } = await stat(file);
    await rename(file, path.join(media, stored));
    const measured = real.width > 0 && real.height > 0;
    insert.run(id, type.kind, cleanName(name, type.kind === 'image' ? 'Picture' : 'Video'), stored, type.mime,
      Math.round(measured ? real.width : usable(hint.width)), Math.round(measured ? real.height : usable(hint.height)),
      type.kind === 'video' ? real.duration || usable(hint.duration) : 0, size, now(), origin, JSON.stringify(recipe ?? null));
    return toAsset(row(id)!);
  };

  /** Streams to disk and stops early when the file is too large or is not media. */
  const ingest = async (source: AsyncIterable<Uint8Array>, asset: NewAsset, maxBytes: number, announced = 0): Promise<Asset> => {
    const checkSize = (size: number) => {
      if (size > maxBytes) throw new Problem(413, `This file is larger than the limit of ${megabytes(maxBytes)}. Export a smaller version, or raise KEYGRIP_MAX_UPLOAD_MB.`);
    };
    checkSize(announced);
    const file = tempFile();
    try {
      const handle = await open(file, 'wx');
      try {
        let size = 0, head = Buffer.alloc(0), known = false;
        for await (const chunk of source) {
          size += chunk.length;
          checkSize(size);
          if (!known) {
            head = Buffer.concat([head, chunk]);
            known = head.length >= SNIFF_BYTES;
            if (known && !sniff(head)) break;
          }
          for (let at = 0; at < chunk.length;) at += (await handle.write(chunk, at)).bytesWritten;
        }
        if (!size) throw new Problem(400, 'The file is empty.');
      } finally { await handle.close(); }
      return await adopt(file, asset);
    } catch (error) {
      await rm(file, { force: true });
      throw error;
    }
  };

  const get = (id: string): Asset | null => { const found = row(id); return found ? toAsset(found) : null; };
  const need = (id: string): Asset => {
    const found = get(id);
    if (!found) throw new Problem(404, 'This file is no longer in the library.');
    return found;
  };

  const list = ({ kind, before, limit = 60 }: { kind?: AssetKind; before?: string; limit?: number }) => {
    const created = before ? row(before)?.created ?? (Number(before) || 0) : Number.MAX_SAFE_INTEGER;
    const rows = db.prepare(`SELECT * FROM assets WHERE created < ? ${kind ? 'AND kind = ?' : ''} ORDER BY created DESC LIMIT ?`)
      .all(...[created, ...(kind ? [kind] : []), limit + 1]) as unknown as AssetRow[];
    return { assets: rows.slice(0, limit).map(toAsset), more: rows.length > limit };
  };

  return {
    tempFile, adopt, ingest, get, need, list,
    fileOf: (id: string): string | null => { const found = row(id); return found ? path.join(media, found.file) : null; },
    rename(id: string, name: string): Asset {
      need(id);
      db.prepare('UPDATE assets SET name = ? WHERE id = ?').run(cleanName(name), id);
      return need(id);
    },
    async remove(id: string): Promise<void> {
      const found = row(id);
      if (!found) throw new Problem(404, 'This file is no longer in the library.');
      db.prepare('DELETE FROM assets WHERE id = ?').run(id);
      await rm(path.join(media, found.file), { force: true, maxRetries: 3 }).catch((error) => console.warn(`Could not delete ${found.file}: ${error.message}`));
    },
  };
}
export type Store = ReturnType<typeof createStore>;

/* ---- Projects ---- */

interface ProjectRow { id: string; name: string; updated: number; data: string }
const toProject = (row: ProjectRow): Project => ({ id: row.id, name: row.name, updatedAt: row.updated, data: JSON.parse(row.data) });

export function createProjects(db: DatabaseSync) {
  const get = (id: string): Project => {
    const row = db.prepare('SELECT * FROM projects WHERE id = ?').get(id) as ProjectRow | undefined;
    if (!row) throw new Problem(404, 'This project no longer exists.');
    return toProject(row);
  };
  return {
    get,
    list: (): Project[] => (db.prepare('SELECT * FROM projects ORDER BY updated DESC').all() as unknown as ProjectRow[]).map(toProject),
    save(id: string, name: string, data: unknown): Project {
      db.prepare('INSERT INTO projects (id, name, updated, data) VALUES (?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET name = excluded.name, updated = excluded.updated, data = excluded.data')
        .run(id, cleanName(name, 'Untitled project'), Date.now(), JSON.stringify(data));
      return get(id);
    },
    remove(id: string): void { get(id); db.prepare('DELETE FROM projects WHERE id = ?').run(id); },
  };
}
