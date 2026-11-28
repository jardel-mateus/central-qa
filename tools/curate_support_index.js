const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const ROOT = path.resolve(__dirname, '..', 'data', 'support_manuals');
const INDEX = path.join(ROOT, 'document_index.json');
const REPORT = path.join(ROOT, 'curation_report.json');

const SOURCE_CODE_TYPES = new Set([
  'PY', 'CS', 'CSPROJ', 'SLN', 'SSMSSQLPROJ', 'PROPS', 'TARGETS', 'CONFIG', 'CSS', 'JS'
]);
const OFFICE_TYPES = new Set([
  'PDF', 'DOCX', 'DOC', 'ODT', 'PPTX', 'PPT', 'ODP', 'XLSX', 'XLS', 'XLSM', 'ODS', 'CSV'
]);
const TEXT_TYPES = new Set(['TXT', 'MD', 'JSON', 'XML', 'HTML']);
const PROCEDURE_WORDS = [
  'manual', 'procedimento', 'passo a passo', 'configura', 'instala', 'erro', 'problema',
  'solucao', 'resolucao', 'intervenc', 'como ', 'guia', 'treinamento', 'caminho',
  'monitoramento', 'picking', 'andon', 'coleta', 'kanban', 'sap', 'opc', 'dosador',
  'oee', 'tableau', 'grafana', 'glpi', 'windchill', 'emulador', 'conexao'
];
const ADMIN_WORDS = [
  'requisicao', 'solicitacao', 'orcamento', 'nota fiscal', 'curriculo', 'certificado',
  'pedido de compra', 'proposta comercial', 'contrato', 'recoverycode', 'keypass',
  'senha', 'credencial', 'solicitacoes melhorias'
];
const GENERATED_PATH_WORDS = [
  '\\.venv\\', '\\site-packages\\', '\\packages\\', '\\bin\\', '\\obj\\',
  '\\bin.old\\', '\\debug\\', '\\release\\', '\\node_modules\\', '\\.git\\', '\\.vs\\'
];

function normalize(value) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function hasAny(value, words) {
  const normalized = normalize(value);
  return words.some(word => normalized.includes(normalize(word)));
}

function publicLabel(value) {
  return String(value || '')
    .replace(/\b(?:Jardel Mateus|Karoline Soares|Felipe Guindani)\s*-\s*/gi, '')
    .replace(/\bPC arquivos dosador\b/gi, 'Dosador')
    .replace(/\bPC dosador\b/gi, 'Dosador')
    .replace(/\bSUSTENTACAO\s*-\s*/gi, 'Sustentação / ')
    .replace(/\bMANUAUIS\b/gi, 'Manuais')
    .replace(/\bMANUELS\b/gi, 'Manuais')
    .replace(/\bintervencoes\b/gi, 'Intervenções')
    .replace(/\bsuporte\b/gi, 'Suporte')
    .replace(/\bquerys\b/gi, 'Queries')
    .replace(/\s*\/\s*/g, ' / ')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function publicTitle(value) {
  const cleaned = String(value || '')
    .replace(/\b(?:Jardel(?: Mateus)?|Karoline(?: Soares)?|Felipe(?: Guindani)?)\b/gi, '')
    .replace(/\bkarol\s*/gi, '')
    .replace(/^kdosador$/i, 'Dosador')
    .replace(/^query[\s_-]*/i, '')
    .replace(/\bc[oó]pia\b/gi, '')
    .replace(/\s{2,}/g, ' ')
    .replace(/^[\s_-]+|[\s_-]+$/g, '')
    .trim();
  return cleaned || 'Conteúdo técnico';
}

function sqlDescription(article) {
  const text = String(article.text || '');
  const comments = [...text.matchAll(/--\s*([^\r\n]+)/g)]
    .map(match => match[1].trim())
    .filter(line => line.length >= 12 &&
      !/^[-=]+$/.test(line) &&
      !/^(rollback|commit|begin tran|return|order by|select|update|delete|set|where|and|or|author|create date)\b/i.test(line))
    .slice(0, 2);
  if (comments.length) return comments.join(' ');

  const actions = [];
  if (/\bselect\b/i.test(text)) actions.push('consulta');
  if (/\bupdate\b/i.test(text)) actions.push('atualização');
  if (/\binsert\b/i.test(text)) actions.push('inclusão');
  if (/\bdelete\b/i.test(text)) actions.push('exclusão');
  if (/\b(exec|execute)\b/i.test(text)) actions.push('execução de procedimento');
  const tables = [...text.matchAll(/\b(?:from|join|update|into)\s+([\w.[\]]+)/gi)]
    .map(match => match[1].replace(/[\[\]]/g, ''))
    .filter((table, index, rows) => rows.indexOf(table) === index)
    .slice(0, 3);
  const actionText = actions.length ? actions.join(', ') : 'consulta técnica';
  return `${actionText[0].toUpperCase()}${actionText.slice(1)}${tables.length ? ` envolvendo ${tables.join(', ')}` : ''}. Revise os parâmetros antes de executar.`;
}

function sqlMetadata(article) {
  const text = String(article.text || '');
  const operations = [
    ['SELECT', /\bselect\b/i],
    ['UPDATE', /\bupdate\b/i],
    ['INSERT', /\binsert\b/i],
    ['DELETE', /\bdelete\b/i],
    ['EXEC', /\b(exec|execute)\b/i],
    ['ALTER', /\balter\b/i],
    ['DROP', /\bdrop\b/i]
  ].filter(([, pattern]) => pattern.test(text)).map(([name]) => name);
  const tables = [...text.matchAll(/\b(?:from|join|update|into)\s+([\w.[\]]+)/gi)]
    .map(match => match[1].replace(/[\[\]]/g, ''))
    .filter((table, index, rows) => rows.indexOf(table) === index)
    .slice(0, 8);
  return {
    operations,
    tables,
    destructive: operations.some(operation => ['UPDATE', 'INSERT', 'DELETE', 'ALTER', 'DROP'].includes(operation))
  };
}

function classify(article) {
  const relativeParts = String(article.relativePath || '').split(/[\\/]+/);
  const contextualPath = relativeParts[0] && normalize(relativeParts[0]) === 'importados'
    ? relativeParts.slice(2).join(' ')
    : relativeParts.join(' ');
  const titleAndPath = `${article.title} ${contextualPath}`;
  const normalizedPath = normalize(article.relativePath).replace(/\//g, '\\');
  const generated = GENERATED_PATH_WORDS.some(word => normalizedPath.includes(word));
  const administrative = hasAny(titleAndPath, ADMIN_WORDS);
  const datedRuntimeLog = /^\d{10}[\s_-]+\d{4}[\s_-]\d{2}[\s_-]\d{2}/.test(normalize(article.title));
  const periodSnapshot = /^(semana|week)\s*\d+$/i.test(String(article.title || '').trim());
  const rawOutput = /^(xi output|log[\s_-]*\d{4}|output[\s_-]*\d{4})/i.test(String(article.title || '').trim());
  const title = String(article.title || '').trim();
  const genericOrRawTitle =
    /^(readme|help|changelog|topics of meeting|opendialog|relatorio|relat[oó]rio|script|query|documento)$/i.test(title) ||
    /^\d{3,}$/.test(title) ||
    /(\.log$|^logerro|^output|^xi output|sqlquery|backup|^c[oó]pia de|^truncate|truncatetables|^generate ?scripts)/i.test(title);
  const controlSheetTitle =
    /^(chamados log|materiais\.log|relat[oó]rio sap|5w2h|lista tarefas|valores banco|acuracidade|obsoletos|tempo picking|custos|map(eamento|a)|cronograma|melhorias?\s+\d|disponibilidade 100%part)/i.test(title);
  const meetingOrProjectArtifact =
    /^(ata\b|ata reuni[aã]o|ata_reuniao|modelo documento|documento de an[aá]lise de viabilidade|an[aá]lise de viabilidade|projeto\b|dashboard\b|vsm atual|componentes\b|estimativas$|curso\b|\d+\s+fundamentos gest[aã]o projetos|as\s+\d|chicote\b|fonte lambda ai\d|projeto el[eé]trico\b|sm an[aá]lise|rastreabilidade dosador el[eé]trico|damaso\b|recebimento damaso\b|erickson\b)/i.test(title);
  const strongProcedure =
    /manual|procedimento|passo a passo|como |erro|problema|resolu[cç][aã]o|configur|instala|guia|treinamento/i.test(`${title} ${article.text || ''}`);

  if (generated) return { publish: false, reason: 'dependência, build ou arquivo gerado' };
  if (administrative) return { publish: false, reason: 'documento administrativo ou pessoal' };
  if (datedRuntimeLog) return { publish: false, reason: 'log rotativo sem tratamento de procedimento' };
  if (periodSnapshot) return { publish: false, reason: 'extração periódica ou fotografia de dados' };
  if (rawOutput) return { publish: false, reason: 'saída bruta de execução ou integração' };
  if (genericOrRawTitle) return { publish: false, reason: 'arquivo genérico, backup ou saída bruta' };
  if (controlSheetTitle) return { publish: false, reason: 'planilha ou relatório de controle sem procedimento' };
  if (meetingOrProjectArtifact) return { publish: false, reason: 'ata, modelo de projeto ou artefato sem uso direto como manual' };
  if (SOURCE_CODE_TYPES.has(article.fileType)) {
    return { publish: false, reason: 'código-fonte ou configuração de projeto sem formato de procedimento' };
  }

  if (article.fileType === 'SQL') {
    if (/sqlquery|backup|^truncate|truncatetables|^generate ?scripts|^qa\s|^dv qm|^dv pp server|^qm testes|^insert\s|^receive|^indicador$|^relat[oó]rio resumido estoque|^query controle pedidos|^getsanddeletesplanned|^interface sap geral|^interface mm|^querynewtables/i.test(title)) {
      return { publish: false, reason: 'script SQL bruto, backup ou truncamento sem procedimento' };
    }
    const unsafe = /\b(delete|update|insert|drop|truncate|alter)\b/i.test(article.text || '');
    return {
      publish: true,
      contentType: 'Query / Intervenção',
      description: sqlDescription(article),
      safety: unsafe ? 'Requer validação e transação antes de executar em produção.' : 'Consulta de leitura; valide filtros e ambiente.',
      sqlMeta: sqlMetadata(article)
    };
  }

  if (article.fileType === 'XML') {
    if (!strongProcedure) {
      return { publish: false, reason: 'XML técnico ou massa de integração sem explicação operacional' };
    }
    return {
      publish: true,
      contentType: 'Referência técnica',
      description: 'Exemplo ou referência XML vinculada a um fluxo operacional.'
    };
  }

  if (TEXT_TYPES.has(article.fileType)) {
    if (!strongProcedure && !/caminho|strings? conex/i.test(title)) {
      return { publish: false, reason: 'texto ou marcação técnica sem contexto de procedimento' };
    }
    return {
      publish: true,
      contentType: hasAny(titleAndPath, PROCEDURE_WORDS) ? 'Procedimento' : 'Referência técnica',
      description: article.excerpt || 'Referência técnica disponível para consulta.'
    };
  }

  if (OFFICE_TYPES.has(article.fileType)) {
    const documentSignal = /manual|procedimento|passo a passo|como |erro|problema|resolu[cç][aã]o|configur|instala|guia|treinamento|cadastro|alterar|estornar|relat[oó]rios dosador|movimento/i.test(`${title} ${article.text || ''}`);
    const looksLikeProcedure = strongProcedure || documentSignal;
    const spreadsheetSnapshot = /^(XLSX|XLS|XLSM|ODS|CSV)$/.test(article.fileType) &&
      (/^planilha:/i.test(String(article.excerpt || article.description || article.text || '')) || !strongProcedure);
    if (!looksLikeProcedure) {
      return { publish: false, reason: 'documento, planilha ou apresentação sem característica de procedimento' };
    }
    if (spreadsheetSnapshot) {
      return { publish: false, reason: 'planilha de dados sem passo a passo' };
    }
    return {
      publish: true,
      contentType: 'Manual / Procedimento',
      description: article.excerpt || 'Documento de referência disponível para consulta.'
    };
  }

  return { publish: false, reason: 'formato sem utilidade definida para a base de conhecimento' };
}

async function main() {
  const payload = JSON.parse(await fsp.readFile(INDEX, 'utf8'));
  const kept = [];
  const excluded = [];
  const byType = {};
  const byReason = {};

  for (const article of payload.articles || []) {
    const result = classify(article);
    if (!result.publish) {
      excluded.push({
        title: article.title,
        source: article.source,
        fileType: article.fileType,
        relativePath: article.relativePath,
        reason: result.reason
      });
      byReason[result.reason] = (byReason[result.reason] || 0) + 1;
      continue;
    }
    const curated = Object.assign({}, article, result, {
      title: publicTitle(article.title),
      source: publicLabel(article.source),
      category: publicLabel(article.category)
    });
    delete curated.publish;
    kept.push(curated);
    byType[curated.contentType] = (byType[curated.contentType] || 0) + 1;
  }

  payload.generated_at = new Date().toISOString();
  payload.curation = {
    total_before: (payload.articles || []).length,
    total_after: kept.length,
    excluded: excluded.length,
    by_type: byType,
    by_reason: byReason
  };
  payload.articles = kept;
  await fsp.writeFile(INDEX, JSON.stringify(payload), 'utf8');
  await fsp.writeFile(REPORT, JSON.stringify({
    generated_at: payload.generated_at,
    summary: payload.curation,
    excluded
  }, null, 2), 'utf8');
  console.log(JSON.stringify(payload.curation));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
