const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { loadKnowledge } = require('../src/support_knowledge');

const ROOT = path.resolve(__dirname, '..', 'data', 'support_manuals');
const OUTPUT = path.join(ROOT, 'knowledge_inventory.json');

async function walk(dir, rows) {
  for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await walk(full, rows);
    } else if (entry.isFile() && path.resolve(full) !== path.resolve(OUTPUT)) {
      const stat = await fsp.stat(full);
      const relative = path.relative(ROOT, full);
      rows.push({
        path: relative,
        extension: path.extname(full).toLowerCase() || '(sem extensão)',
        size: stat.size,
        source: relative.split(path.sep)[0].toUpperCase() === 'IMPORTADOS'
          ? relative.split(path.sep)[1] || 'Importado'
          : relative.split(path.sep)[0] || 'Raiz'
      });
    }
  }
}

async function readJson(file, fallback = {}) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch (error) {
    return fallback;
  }
}

async function main() {
  const files = [];
  await walk(ROOT, files);
  const index = await readJson(path.join(ROOT, 'document_index.json'), { articles: [] });
  const platformKnowledge = await loadKnowledge(true);
  const latestImport = await readJson(path.join(ROOT, 'import_manifest_latest.json'), {});
  const byExtension = {};
  const bySource = {};
  let totalBytes = 0;

  for (const file of files) {
    totalBytes += file.size;
    byExtension[file.extension] = (byExtension[file.extension] || 0) + 1;
    const source = bySource[file.source] || { files: 0, bytes: 0 };
    source.files += 1;
    source.bytes += file.size;
    bySource[file.source] = source;
  }

  const payload = {
    generated_at: new Date().toISOString(),
    root: ROOT,
    total_files: files.length,
    total_bytes: totalBytes,
    indexed_documents: (index.articles || []).length,
    platform_searchable_items: platformKnowledge.articles.length,
    platform_categories: new Set(platformKnowledge.articles.map(article => article.category)).size,
    indexed_with_text: (index.articles || []).filter(article => article.text).length,
    indexed_without_text: (index.articles || []).filter(article => !article.text).length,
    duplicate_documents_hidden: (index.duplicate_files || []).length,
    by_extension: Object.fromEntries(
      Object.entries(byExtension).sort((a, b) => b[1] - a[1])
    ),
    by_source: Object.fromEntries(
      Object.entries(bySource).sort((a, b) => b[1].files - a[1].files)
    ),
    skipped_sources: latestImport.skipped_sources || [],
    sensitive_files_excluded: latestImport.sensitive || 0,
    files
  };

  await fsp.writeFile(OUTPUT, JSON.stringify(payload, null, 2), 'utf8');
  console.log(JSON.stringify({
    total_files: payload.total_files,
    total_bytes: payload.total_bytes,
    indexed_documents: payload.indexed_documents,
    platform_searchable_items: payload.platform_searchable_items,
    sources: Object.keys(payload.by_source).length,
    extensions: Object.keys(payload.by_extension).length,
    output: OUTPUT
  }));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
