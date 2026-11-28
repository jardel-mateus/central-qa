const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'data', 'support_manuals');
const IMPORT_ROOT = path.join(ROOT, 'IMPORTADOS');
const INDEX = path.join(ROOT, 'document_index.json');
const REPORT = path.join(ROOT, 'physical_cleanup_report.json');

function decodeFileId(url) {
  const id = String(url || '').split('/').pop();
  if (!id) return '';
  try {
    return Buffer.from(id, 'base64url').toString('utf8');
  } catch (error) {
    return '';
  }
}

async function walk(dir, rows) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, rows);
    else if (entry.isFile()) rows.push(full);
  }
}

async function removeEmptyDirectories(dir) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const full = path.join(dir, entry.name);
    await removeEmptyDirectories(full);
    if (!(await fsp.readdir(full)).length) await fsp.rmdir(full);
  }
}

async function main() {
  const index = JSON.parse(await fsp.readFile(INDEX, 'utf8'));
  const keep = new Set();
  const mediaDirectories = new Set();
  const htmlDirectories = new Set();
  for (const article of index.articles || []) {
    const articlePath = path.resolve(ROOT, article.relativePath);
    keep.add(articlePath.toLowerCase());
    mediaDirectories.add(path.dirname(articlePath).toLowerCase());
    if (article.fileType === 'HTML') htmlDirectories.add(path.dirname(articlePath).toLowerCase());
    for (const media of article.media || []) {
      const relative = decodeFileId(media.url);
      if (relative) keep.add(path.resolve(ROOT, relative).toLowerCase());
    }
  }

  const files = [];
  await walk(IMPORT_ROOT, files);
  const removed = [];
  let removedBytes = 0;
  for (const file of files) {
    const resolved = path.resolve(file);
    const extension = path.extname(resolved).toLowerCase();
    const directory = path.dirname(resolved).toLowerCase();
    const relatedMedia = ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.mp4', '.webm', '.mov', '.avi'].includes(extension) &&
      mediaDirectories.has(directory);
    if (keep.has(resolved.toLowerCase()) || relatedMedia || htmlDirectories.has(directory)) continue;
    if (!resolved.toLowerCase().startsWith(`${path.resolve(IMPORT_ROOT).toLowerCase()}${path.sep}`)) {
      throw new Error(`Tentativa de remoção fora de IMPORTADOS: ${resolved}`);
    }
    const stat = await fsp.stat(resolved);
    removed.push({ path: path.relative(ROOT, resolved), size: stat.size });
    removedBytes += stat.size;
    await fsp.unlink(resolved);
  }
  await removeEmptyDirectories(IMPORT_ROOT);

  const payload = {
    generated_at: new Date().toISOString(),
    kept_files: keep.size,
    removed_files: removed.length,
    removed_bytes: removedBytes,
    removed
  };
  await fsp.writeFile(REPORT, JSON.stringify(payload, null, 2), 'utf8');
  console.log(JSON.stringify({
    kept_files: payload.kept_files,
    removed_files: payload.removed_files,
    removed_bytes: payload.removed_bytes,
    report: REPORT
  }));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
