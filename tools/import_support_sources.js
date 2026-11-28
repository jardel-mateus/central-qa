const crypto = require('crypto');
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const KNOWLEDGE_ROOT = path.join(ROOT, 'data', 'support_manuals');
const IMPORT_ROOT = path.join(KNOWLEDGE_ROOT, 'IMPORTADOS');

const sources = [
  {
    label: 'PC arquivos dosador',
    root: 'P:\\COMPARTILHAMENTOS\\Jardel Mateus\\[Pc]',
    only: [
      'dosador2.sql',
      'DosadorFULL QUERY3.sql',
      'Manual - Criação_Meta_OEE.docx',
      'MANUAL_INSTALL_COLLECT_MACHINE.odt',
      'pegar cod tela para o banco.odt',
      'Relatorios dosadorinterno.odt',
      'RESOLUÇÃO_DE_ALGUNS_ERROS.odt',
      'Ver vinculos dosador pelo banco.odt'
    ]
  },
  { label: 'PC dosador', root: 'P:\\COMPARTILHAMENTOS\\Jardel Mateus\\dosador' },
  ...folderSources('S:\\SETOR\\Felipe Guindani', 'Felipe Guindani', [
    'CAMINHOS', 'EQW', 'intervencoes', 'Manuais', 'rae', 'sajkl', 'TABLEAU', 'xml'
  ]),
  ...fileSources('S:\\SETOR\\Felipe Guindani', 'Felipe Guindani', [
    '0000000003_2026-04-15_AI1627PPInterfaceClientProcessDataWindowsService.txt',
    '0000000953_2026-05-20_PPDadosOrdemProdInterfaceServerProcessData.txt',
    'Caminho para o coleta.txt'
  ]),
  ...folderSources('S:\\SETOR\\Jardel Mateus', 'Jardel Mateus', [
    'ANDON', 'APS', 'Backpuaines', 'manuais', 'mile 500', 'OpcUaConfigurationTool',
    'Skills APIs alexa', 'suporte', 'testes'
  ]),
  { label: 'Karoline Soares - Treinamentos', root: 'S:\\SETOR\\Karoline Soares\\Treinamentos' },
  ...fileSources('S:\\SETOR\\Karoline Soares', 'Karoline Soares', [
    'ByVision Cutting OPC UA Interface V8.1.0 (1) 1.pdf',
    'certificado_GP_com_Elas.pdf',
    'Configurações em código de barra 2.pdf',
    'Curiosidades.txt',
    'factorybox.txt',
    'INSPEÇÃO_AUT.ods',
    'Karoline Zantedeschi Soares.pdf',
    'keypass.kdbx',
    'lantek_acesso.docx',
    'Manual - LES - Kanban.docx',
    'Manual OPC Bystronic.pdf',
    'Passagem de conhecimento - RFID-20240430_140324-Gravação de Reunião.mp4',
    'QuOcvMUm - gestao-de-testes.csv',
    'RecoveryCode.txt',
    'SequorPlat.ods',
    'test_rail_in_cypress.txt',
    'TRANSAÇÕES SAP 3.xlsx',
    'tubos_calculo.txt',
    'XML_SAP.odt',
    'acesso_Windchill.png',
    'SAP_ERQ_QA.png',
    'SAP_ERD_DEV.png',
    'SAP_ERP_PD.png'
  ]),
  ...folderSources('S:\\SETOR\\Karoline Soares', 'Karoline Soares', [
    'DASCBOARD_CADASTROS', 'EHP8 - VALIDAÇÕES', 'GIT', 'PLANILHAS_IMPORTAÇÕES',
    'PROJETOS', 'SCRIPT', 'SQL', 'TESTES'
  ]),
  ...folderSources('S:\\SETOR\\SUSTENTACAO', 'SUSTENTACAO', [
    'Acessos_Emulador', 'ANDON', 'Conexoes', 'CONFIG SQL', 'GRAFANA MONITORAMENTOS',
    'Intervencoes', 'Pesquisa OEEMES', 'PICKING KIT', 'Problema mobile',
    'Problemas_COLETA', 'Problemas_WEB', 'Querys', 'Santa Rosa', 'teste', 'TV'
  ])
];

const usefulExtensions = new Set([
  '.html', '.htm', '.pdf', '.docx', '.doc', '.odt', '.txt', '.md',
  '.sql', '.json', '.xml', '.csv', '.xlsx', '.xls', '.xlsm', '.ods',
  '.pptx', '.ppt', '.odp', '.png', '.jpg', '.jpeg', '.webp', '.gif',
  '.mp4', '.webm', '.mov', '.avi', '.js', '.css', '.py', '.cs',
  '.config', '.props', '.targets', '.sln', '.csproj', '.ssmssqlproj'
]);

const ignoredDirectories = new Set([
  '.git', '.vs', '.idea', 'node_modules', 'bin', 'obj', 'debug', 'release',
  'packages', '__pycache__', '.cache', 'cache', 'temp', 'tmp'
]);

const explicitSensitiveNames = new Set([
  'keypass.kdbx',
  'recoverycode.txt',
  'certificado_gp_com_elas.pdf',
  'karoline zantedeschi soares.pdf',
  'acesso_windchill.png'
]);

function folderSources(base, owner, names) {
  return names.map(name => ({ label: `${owner} - ${name}`, root: path.join(base, name) }));
}

function fileSources(base, owner, names) {
  return names.map(name => ({ label: `${owner} - ${name}`, root: path.join(base, name) }));
}

function cleanSegment(value) {
  return String(value)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/[.\s]+$/g, '')
    .trim() || 'sem_nome';
}

function isSensitive(file) {
  const name = path.basename(file).toLocaleLowerCase('pt-BR');
  if (explicitSensitiveNames.has(name)) return 'conteudo pessoal ou credencial';
  if (/(recovery.?code|c[oó]digo.?de.?recupera[cç][aã]o|keepass|keypass|private.?key|id_rsa)/i.test(name)) {
    return 'credencial ou segredo';
  }
  return '';
}

function isBulkRuntimeLog(file, source) {
  if (source.root === file) return false;
  return /^\d{10}_\d{4}-\d{2}-\d{2}_.+\.(txt|log)$/i.test(path.basename(file));
}

function isIgnoredPath(file, sourceRoot) {
  const relative = path.relative(sourceRoot, file);
  return relative.split(path.sep).some(segment => ignoredDirectories.has(segment.toLowerCase()));
}

async function walkSource(source) {
  const stat = await fsp.stat(source.root);
  if (stat.isFile()) return [{ source, file: source.root, relative: path.basename(source.root), size: stat.size }];
  const rows = [];
  async function visit(dir) {
    const entries = await fsp.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!ignoredDirectories.has(entry.name.toLowerCase())) await visit(full);
        continue;
      }
      if (!entry.isFile()) continue;
      if (source.only && dir === source.root && !source.only.includes(entry.name)) continue;
      const itemStat = await fsp.stat(full);
      rows.push({ source, file: full, relative: path.relative(source.root, full), size: itemStat.size });
    }
  }
  await visit(source.root);
  return rows;
}

async function hashFile(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(file);
    stream.on('error', reject);
    stream.on('data', chunk => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let nextIndex = 0;
  async function worker() {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await mapper(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function listExistingFiles(root) {
  const rows = [];
  async function visit(dir) {
    for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await visit(full);
      else if (entry.isFile() && !['document_index.json', 'import_manifest.json'].includes(entry.name)) rows.push(full);
    }
  }
  await visit(root);
  return rows;
}

async function uniqueDestination(base, relative) {
  const parsed = path.parse(relative);
  let candidate = path.join(base, ...relative.split(path.sep).map(cleanSegment));
  let sequence = 2;
  while (true) {
    try {
      await fsp.access(candidate);
      candidate = path.join(path.dirname(candidate), `${cleanSegment(parsed.name)}_${sequence}${parsed.ext}`);
      sequence += 1;
    } catch (error) {
      if (error.code === 'ENOENT') return candidate;
      throw error;
    }
  }
}

async function main() {
  await fsp.mkdir(IMPORT_ROOT, { recursive: true });
  const report = {
    generated_at: new Date().toISOString(),
    scanned: 0,
    copied: 0,
    duplicate: 0,
    excluded: 0,
    sensitive: 0,
    missing: [],
    bytes_copied: 0,
    skipped_sources: [{
      source: 'SUSTENTACAO - ReferenciasWsqolean',
      path: 'S:\\SETOR\\SUSTENTACAO\\ReferenciasWsqolean',
      reason: '73.701 referências compiladas/geradas; não são manuais ou procedimentos pesquisáveis.'
    }],
    by_source: {},
    duplicate_samples: [],
    excluded_samples: []
  };

  const fastExisting = process.env.SUPPORT_FAST_EXISTING === 'true';
  let existingFiles;
  if (fastExisting) {
    const currentIndex = JSON.parse(
      await fsp.readFile(path.join(KNOWLEDGE_ROOT, 'document_index.json'), 'utf8')
    );
    existingFiles = (currentIndex.articles || [])
      .map(article => path.join(KNOWLEDGE_ROOT, article.relativePath))
      .filter(file => fs.existsSync(file));
  } else {
    existingFiles = await listExistingFiles(KNOWLEDGE_ROOT);
  }
  const knownHashes = new Map();
  const fileHashCache = new Map();
  const existingBySize = new Map();
  report.existing_files = existingFiles.length;
  report.fast_existing_match = fastExisting;
  report.existing_unique_hashes = null;
  report.existing_duplicate_files = null;
  const existingFileStats = fastExisting
    ? existingFiles.map(file => ({ file, size: `name:${path.basename(file).toLowerCase()}` }))
    : await mapLimit(existingFiles, 32, async file => ({
        file,
        size: (await fsp.stat(file)).size
      }));
  for (const { file, size } of existingFileStats) {
    const bucket = existingBySize.get(size) || [];
    bucket.push(file);
    existingBySize.set(size, bucket);
  }

  async function cachedHash(file) {
    if (!fileHashCache.has(file)) fileHashCache.set(file, hashFile(file));
    return fileHashCache.get(file);
  }

  const requestedLabels = String(process.env.SUPPORT_SOURCE_LABELS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);
  const selectedSources = requestedLabels.length
    ? sources.filter(source => requestedLabels.includes(source.label))
    : sources;
  report.requested_sources = requestedLabels;

  for (const source of selectedSources) {
    const sourceReport = report.by_source[source.label] = {
      scanned: 0, copied: 0, duplicate: 0, excluded: 0, sensitive: 0, bytes_copied: 0
    };
    let files;
    try {
      files = await walkSource(source);
    } catch (error) {
      report.missing.push({ source: source.label, path: source.root, error: error.code || error.message });
      continue;
    }

    const candidates = [];
    for (const item of files) {
      report.scanned += 1;
      sourceReport.scanned += 1;
      const extension = path.extname(item.file).toLowerCase();
      const sensitiveReason = isSensitive(item.file);
      const excludedReason = sensitiveReason ||
        (isBulkRuntimeLog(item.file, source) ? 'log rotativo em massa' : '') ||
        (isIgnoredPath(item.file, source.root) ? 'pasta técnica ignorada' : '') ||
        (!usefulExtensions.has(extension) ? `formato não indexável: ${extension || 'sem extensão'}` : '');

      if (excludedReason) {
        report.excluded += 1;
        sourceReport.excluded += 1;
        if (sensitiveReason) {
          report.sensitive += 1;
          sourceReport.sensitive += 1;
        }
        if (report.excluded_samples.length < 100) {
          report.excluded_samples.push({ source: source.label, file: item.file, reason: excludedReason });
        }
        continue;
      }
      candidates.push(item);
    }

    const hashedCandidates = await mapLimit(candidates, 12, async item => ({
      item,
      hash: await hashFile(item.file)
    }));
    for (const { item, hash } of hashedCandidates) {
      let existing = knownHashes.get(hash);
      if (!existing) {
        const matchKey = fastExisting ? `name:${path.basename(item.file).toLowerCase()}` : item.size;
        const sameSizeFiles = existingBySize.get(matchKey) || [];
        const sameSizeHashes = await mapLimit(sameSizeFiles, 12, async file => ({
          file,
          hash: await cachedHash(file)
        }));
        for (const candidate of sameSizeHashes) {
          if (!knownHashes.has(candidate.hash)) knownHashes.set(candidate.hash, candidate.file);
          if (candidate.hash === hash) {
            existing = candidate.file;
            break;
          }
        }
      }
      if (existing) {
        report.duplicate += 1;
        sourceReport.duplicate += 1;
        if (report.duplicate_samples.length < 100) {
          report.duplicate_samples.push({ source: source.label, file: item.file, existing });
        }
        continue;
      }

      const destinationRoot = path.join(IMPORT_ROOT, cleanSegment(source.label));
      const destination = await uniqueDestination(destinationRoot, item.relative);
      await fsp.mkdir(path.dirname(destination), { recursive: true });
      await fsp.copyFile(item.file, destination);
      knownHashes.set(hash, destination);
      const destinationKey = fastExisting ? `name:${path.basename(destination).toLowerCase()}` : item.size;
      const sizeBucket = existingBySize.get(destinationKey) || [];
      sizeBucket.push(destination);
      existingBySize.set(destinationKey, sizeBucket);
      report.copied += 1;
      sourceReport.copied += 1;
      report.bytes_copied += item.size;
      sourceReport.bytes_copied += item.size;
    }
    await fsp.writeFile(
      path.join(KNOWLEDGE_ROOT, 'import_progress.json'),
      JSON.stringify(Object.assign({}, report, { current_source: source.label }), null, 2),
      'utf8'
    );
  }

  await fsp.writeFile(
    path.join(KNOWLEDGE_ROOT, 'import_manifest_latest.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
