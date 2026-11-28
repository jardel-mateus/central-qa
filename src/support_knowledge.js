const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

const SOURCE_ROOT = path.resolve(process.env.SUPPORT_MANUALS_DIR || path.join(__dirname, '..', 'data', 'support_manuals'));
let cache = { loadedAt:0, articles:[], byId:new Map(), error:'' };

function decodeHtml(value='') {
  const entities = {
    amp:'&', lt:'<', gt:'>', quot:'"', apos:"'", nbsp:' ',
    aacute:'á', Aacute:'Á', atilde:'ã', Atilde:'Ã', acirc:'â', Acirc:'Â',
    eacute:'é', Eacute:'É', ecirc:'ê', Ecirc:'Ê', iacute:'í', Iacute:'Í',
    oacute:'ó', Oacute:'Ó', ocirc:'ô', Ocirc:'Ô', otilde:'õ', Otilde:'Õ',
    uacute:'ú', Uacute:'Ú', ccedil:'ç', Ccedil:'Ç'
  };
  return String(value)
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code) => String.fromCharCode(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (full, name) => entities[name] ?? full);
}

function plainText(html='') {
  return decodeHtml(String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/pre)>/gi, '\n')
    .replace(/<[^>]+>/g, ' '))
    .replace(/\r/g, '')
    .replace(/[ \t]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function normalize(value='') {
  return String(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function articleId(relativePath) {
  return Buffer.from(relativePath, 'utf8').toString('base64url');
}

function mediaId(absolutePath) {
  return Buffer.from(path.relative(SOURCE_ROOT, absolutePath), 'utf8').toString('base64url');
}

function resolveInside(baseDir, value='') {
  const clean = decodeURIComponent(String(value || '').split(/[?#]/)[0]).replace(/\//g, path.sep);
  if (!clean || /^(https?:|data:|javascript:|#)/i.test(clean)) return null;
  const absolute = path.resolve(baseDir, clean);
  const prefix = SOURCE_ROOT.endsWith(path.sep) ? SOURCE_ROOT : `${SOURCE_ROOT}${path.sep}`;
  return absolute === SOURCE_ROOT || absolute.startsWith(prefix) ? absolute : null;
}

async function walk(dir, output=[]) {
  for (const entry of await fsp.readdir(dir, { withFileTypes:true })) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(absolute, output);
    else output.push(absolute);
  }
  return output;
}

async function parseArticle(absolutePath) {
  const html = await fsp.readFile(absolutePath, 'utf8');
  const relativePath = path.relative(SOURCE_ROOT, absolutePath);
  const parts = relativePath.split(path.sep);
  const category = parts[0].toUpperCase() === 'ÍNDICE' && parts[1] ? parts[1].replace(/_/g, ' ') : 'GERAL';
  const titleHtml = (html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i) || html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [,'Manual'])[1];
  const title = plainText(titleHtml).replace(/\s+/g, ' ').trim() || path.basename(absolutePath, '.html');
  const codes = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/gi)]
    .map(match => plainText(match[1])).filter(Boolean).slice(0, 12);
  const media = [];
  for (const match of html.matchAll(/<(img|video|source)\b[^>]*?\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi)) {
    const type = match[1].toLowerCase() === 'img' ? 'image' : 'video';
    const absolute = resolveInside(path.dirname(absolutePath), match[2]);
    if (!absolute || !fs.existsSync(absolute)) continue;
    if (!media.some(item => item.path === absolute)) {
      media.push({ type, name:path.basename(absolute), path:absolute, url:`/support-media/${mediaId(absolute)}` });
    }
  }
  const proseHtml = html.replace(/<pre[\s\S]*?<\/pre>/gi, ' ');
  const text = plainText(proseHtml);
  return {
    id:articleId(relativePath),
    title,
    category,
    source:'Manuais originais',
    contentType:'Manual / Procedimento',
    priority:1000,
    description:text.slice(0, 420),
    relativePath,
    text:text.slice(0, 120000),
    excerpt:text.slice(0, 420),
    codes,
    media,
    search:normalize(`${category} ${title} ${text}`)
  };
}

async function loadKnowledge(force=false) {
  if (!force && cache.articles.length && Date.now() - cache.loadedAt < 10 * 60 * 1000) return cache;
  try {
    const files = (await walk(SOURCE_ROOT)).filter(file => {
      const relative = path.relative(SOURCE_ROOT, file).split(path.sep);
      return path.extname(file).toLowerCase() === '.html' &&
        relative[0] && relative[0].toLocaleUpperCase('pt-BR') === 'ÍNDICE';
    });
    const htmlArticles = await Promise.all(files
      .filter(file => path.basename(file).toLowerCase() !== 'contagem_regressiva_2025.html')
      .map(file => parseArticle(file)));
    const curatedHtmlArticles = htmlArticles.filter(article =>
      !/(plano de carreira|certificado|curr[ií]culo|requisi[cç][aã]o|or[cç]amento)/i.test(article.title)
    );
    let documentArticles = [];
    try {
      const index = JSON.parse(await fsp.readFile(path.join(SOURCE_ROOT, 'document_index.json'), 'utf8'));
      documentArticles = (index.articles || []).map(article => Object.assign({}, article, {
        priority:Number(article.priority || 0),
        search:normalize(`${article.contentType || ''} ${article.category} ${article.source || ''} ${article.title} ${article.description || ''} ${article.text || ''}`)
      }));
    } catch (error) {}
    const deduplicated = new Map();
    for (const article of [...curatedHtmlArticles, ...documentArticles]) {
      const normalizedTitle = normalize(article.title);
      const genericTitles = new Set(['manual', 'documento', 'consulta', 'query', 'script', 'readme', 'program']);
      const contentKey = normalizedTitle.length >= 15 && !genericTitles.has(normalizedTitle)
        ? `title:${normalizedTitle}`
        : `content:${normalize(`${article.title}|${String(article.text || '').slice(0, 500)}`)}`;
      const current = deduplicated.get(contentKey);
      const weight = Number(article.priority || 0) * 1000000 + String(article.text || '').length + Number(article.media && article.media.length || 0) * 200;
      const currentWeight = current ? Number(current.priority || 0) * 1000000 + String(current.text || '').length + Number(current.media && current.media.length || 0) * 200 : -1;
      if (!current || weight > currentWeight) deduplicated.set(contentKey, article);
    }
    const articles = [...deduplicated.values()];
    articles.sort((a, b) => articleRank(b) - articleRank(a) || a.category.localeCompare(b.category, 'pt-BR') || a.title.localeCompare(b.title, 'pt-BR'));
    cache = { loadedAt:Date.now(), articles, byId:new Map(articles.map(item => [item.id, item])), error:'' };
  } catch (error) {
    cache = { loadedAt:Date.now(), articles:[], byId:new Map(), error:error.message };
  }
  return cache;
}

function articleRank(article) {
  if (Number(article.priority || 0)) return Number(article.priority || 0);
  const type = normalize(article.contentType || '');
  if (type === 'manual procedimento') return 300;
  if (type === 'procedimento') return 260;
  if (type === 'referencia tecnica') return 120;
  if (type === 'query intervencao') return 60;
  return 20;
}

function scoreArticle(article, query) {
  const stopWords = new Set(['a','o','as','os','de','da','do','das','dos','e','em','no','na','nos','nas','um','uma','para','por','com','como','me','ajude','ajudar','preciso','quero']);
  const words = normalize(query).split(' ').filter(word => word.length > 1 && !stopWords.has(word));
  if (!words.length) return 1;
  const title = normalize(article.title);
  const category = normalize(article.category);
  let score = 0;
  for (const word of words) {
    if (title.includes(word)) score += 12;
    if (category.includes(word)) score += 7;
    const occurrences = article.search.split(word).length - 1;
    score += Math.min(occurrences, 8);
  }
  if (article.search.includes(normalize(query))) score += 20;
  return score;
}

async function searchKnowledge(query='', options={}) {
  const data = await loadKnowledge();
  const category = normalize(options.category || '');
  const contentType = normalize(options.contentType || '');
  const limit = Math.max(1, Math.min(20000, Number(options.limit || 20000)));
  const ranked = data.articles
    .filter(article => (!category || normalize(article.category) === category) &&
      (!contentType || normalize(article.contentType) === contentType))
    .map(article => ({ article, score:scoreArticle(article, query) }))
    .filter(item => !query || item.score > 0)
    .sort((a, b) => b.score - a.score || articleRank(b.article) - articleRank(a.article) || a.article.title.localeCompare(b.article.title, 'pt-BR'));
  const cutoff = query && ranked.length ? Math.max(3, ranked[0].score * 0.25) : 0;
  return ranked
    .filter(item => !query || item.score >= cutoff)
    .slice(0, limit)
    .map(item => item.article);
}

async function knowledgeContext(query, limit=4) {
  const results = await searchKnowledge(query, { limit });
  if (!results.length) return '';
  return results.map((article, index) => [
    `Manual ${index + 1}: ${article.title}`,
    `Categoria: ${article.category}`,
    `Conteudo: ${article.text.slice(0, 1800)}`,
    article.codes.length ? `Codigo/consulta principal:\n${article.codes[0].slice(0, 1400)}` : '',
    `Referencia: /manuais?article=${encodeURIComponent(article.id)}`
  ].filter(Boolean).join('\n')).join('\n\n');
}

function installSupportKnowledge(app, deps) {
  const { requireLogin, requirePermission } = deps;
  loadKnowledge().catch(() => {});
  app.get('/manuais', requireLogin, (req, res) => res.render('manuais.html', res.locals.viewData({ endpoint:'manuais' })));
  app.get('/api/knowledge/stats', requireLogin, async (req, res) => {
    const data = await loadKnowledge();
    const categories = [...new Set(data.articles.map(item => item.category))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
    const typeOrder = ['Manual / Procedimento', 'Procedimento', 'Query / Intervenção', 'Referência técnica'];
    const contentTypes = [...new Set(data.articles.map(item => item.contentType).filter(Boolean))]
      .sort((a, b) => typeOrder.indexOf(a) - typeOrder.indexOf(b));
    res.json({ ok:!data.error, error:data.error, total:data.articles.length, categories, contentTypes, loaded_at:new Date(data.loadedAt).toISOString(), source:'Base local curada' });
  });
  app.get('/api/knowledge/search', requireLogin, async (req, res) => {
    const rows = await searchKnowledge(req.query.q || '', {
      category:req.query.category,
      contentType:req.query.contentType,
      limit:req.query.limit || 20000
    });
    res.json({ ok:true, total:rows.length, rows:rows.map(({ search, text, codes, relativePath, ...item }) => item) });
  });
  app.get('/api/knowledge/articles/:id', requireLogin, async (req, res) => {
    const data = await loadKnowledge();
    const article = data.byId.get(req.params.id);
    if (!article) return res.status(404).json({ ok:false, error:'Manual não encontrado.' });
    const { search, relativePath, ...payload } = article;
    res.json({ ok:true, article:payload });
  });
  app.post('/api/knowledge/refresh', requirePermission('config'), async (req, res) => {
    const data = await loadKnowledge(true);
    res.json({ ok:!data.error, error:data.error, total:data.articles.length });
  });
  app.get('/support-media/:id', requireLogin, async (req, res) => {
    let relative = '';
    try { relative = Buffer.from(req.params.id, 'base64url').toString('utf8'); } catch (error) {}
    const absolute = resolveInside(SOURCE_ROOT, relative);
    if (!absolute || !fs.existsSync(absolute)) return res.status(404).end();
    res.sendFile(absolute);
  });
  app.get('/support-file/:id', requireLogin, async (req, res) => {
    let relative = '';
    try { relative = Buffer.from(req.params.id, 'base64url').toString('utf8'); } catch (error) {}
    const absolute = resolveInside(SOURCE_ROOT, relative);
    if (!absolute || !fs.existsSync(absolute)) return res.status(404).end();
    res.sendFile(absolute);
  });
}

module.exports = { SOURCE_ROOT, installSupportKnowledge, loadKnowledge, searchKnowledge, knowledgeContext };
