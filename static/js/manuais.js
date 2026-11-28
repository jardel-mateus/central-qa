(function () {
  const $ = id => document.getElementById(id);
  const state = { rows:[], selected:null, visible:100 };
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));

  async function json(url) {
    const response = await fetch(url, { credentials:'same-origin' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || data.ok === false) throw new Error(data.error || `Erro ${response.status}`);
    return data;
  }

  function assistantUrl(prompt) {
    return `/ia_center?prompt=${encodeURIComponent(prompt)}`;
  }

  function renderResults() {
    const visibleRows = state.rows.slice(0, state.visible);
    $('kbResultCount').textContent = `${visibleRows.length} de ${state.rows.length}`;
    $('kbResults').innerHTML = state.rows.length ? visibleRows.map(row => `<button class="kb-result ${state.selected === row.id ? 'active' : ''}" type="button" data-kb-id="${row.id}">
      <span>${esc(row.contentType || 'Conteúdo')}${row.fileType ? ` · ${esc(row.fileType)}` : ''}</span>
      <strong>${esc(row.title)}</strong>
      <small>${esc(row.description || row.excerpt || '').slice(0, 220)}</small>
      <em>${row.source ? `${esc(row.source)} · ` : ''}${Number(row.media && row.media.length || 0)} mídia(s)</em>
    </button>`).join('') + (state.visible < state.rows.length
      ? `<button class="kb-button" id="kbLoadMore" type="button">Mostrar mais ${Math.min(100, state.rows.length - state.visible)} itens</button>`
      : '') : '<div class="kb-empty">Nenhum manual encontrado para esta busca.</div>';
    document.querySelectorAll('[data-kb-id]').forEach(button => button.addEventListener('click', () => openArticle(button.dataset.kbId)));
    $('kbLoadMore')?.addEventListener('click', () => {
      state.visible += 100;
      renderResults();
    });
  }

  function mediaHtml(media=[]) {
    if (!media.length) return '';
    return `<section class="kb-section"><h3>Imagens e vídeos</h3><div class="kb-media">${media.map(item => item.type === 'video'
      ? `<figure><video controls preload="metadata"><source src="${esc(item.url)}"></video><figcaption>${esc(item.name)}</figcaption></figure>`
      : `<figure><a href="${esc(item.url)}" target="_blank"><img src="${esc(item.url)}" loading="lazy" alt="${esc(item.name)}"></a><figcaption>${esc(item.name)}</figcaption></figure>`
    ).join('')}</div></section>`;
  }

  function textHtml(text='') {
    const lines = String(text).replace(/\r/g, '').split('\n');
    const output = [];
    let list = [];
    const flushList = () => {
      if (!list.length) return;
      output.push(`<ul class="kb-manual-list">${list.map(item => `<li>${esc(item)}</li>`).join('')}</ul>`);
      list = [];
    };
    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) {
        flushList();
        continue;
      }
      const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)/);
      if (bullet) {
        list.push(bullet[1]);
        continue;
      }
      flushList();
      const isHeading = line.length <= 90 && (
        /:$/.test(line) ||
        (/^[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ0-9\s/_-]+$/.test(line) && /[A-ZÁÀÂÃÉÊÍÓÔÕÚÇ]/.test(line))
      );
      output.push(isHeading
        ? `<h4 class="kb-manual-heading">${esc(line.replace(/:$/, ''))}</h4>`
        : `<p>${esc(line)}</p>`);
    }
    flushList();
    return output.join('');
  }

  function sqlHtml(article) {
    const meta = article.sqlMeta || {};
    const operations = meta.operations || [];
    const tables = meta.tables || [];
    return `<section class="kb-section kb-query">
      <div class="kb-query-summary">
        <div><span>Operações</span><div class="kb-query-tags">${operations.map(operation => `<strong class="${['UPDATE','INSERT','DELETE','ALTER','DROP'].includes(operation) ? 'danger' : ''}">${esc(operation)}</strong>`).join('') || '<em>Não identificadas</em>'}</div></div>
        <div><span>Tabelas e objetos</span><p>${tables.length ? tables.map(esc).join(' · ') : 'Não identificados automaticamente'}</p></div>
        <button class="kb-button" id="kbCopySql" type="button">Copiar SQL</button>
      </div>
      <pre class="kb-sql"><code>${esc(article.text || '')}</code></pre>
    </section>`;
  }

  async function openArticle(id) {
    state.selected = id;
    renderResults();
    $('kbArticle').innerHTML = '<div class="kb-empty">Carregando manual...</div>';
    try {
      const data = await json(`/api/knowledge/articles/${encodeURIComponent(id)}`);
      const article = data.article;
      const codes = article.codes || [];
      $('kbArticle').innerHTML = `<article>
        <header class="kb-article-head">
          <div><span>${esc(article.contentType || article.category)}${article.fileType ? ` · ${esc(article.fileType)}` : ''}</span><h2>${esc(article.title)}</h2><small>${esc(article.category)}${article.source ? ` · ${esc(article.source)}` : ''}</small></div>
          <div class="kb-article-actions">
            ${article.download ? `<a class="kb-button" href="${esc(article.download)}" target="_blank">Abrir arquivo original</a>` : ''}
            <a class="kb-button primary" href="${assistantUrl(`Use o conteúdo "${article.title}" da Base de Conhecimento para responder minha dúvida. Primeiro resuma o objetivo, os cuidados e depois me pergunte qual etapa preciso executar.`)}">Perguntar à assistente</a>
          </div>
        </header>
        ${article.description ? `<section class="kb-section kb-text"><h3>Descrição</h3><p>${esc(article.description)}</p>${article.safety ? `<p><strong>Atenção:</strong> ${esc(article.safety)}</p>` : ''}</section>` : ''}
        ${article.contentType === 'Query / Intervenção'
          ? sqlHtml(article)
          : article.text
            ? `<section class="kb-section kb-text kb-manual"><h3>Conteúdo organizado</h3>${textHtml(article.text)}</section>`
            : `<section class="kb-section"><div class="kb-empty">${esc(article.extractionNote || 'Este formato está disponível para abertura, mas não possui texto extraído.')}</div></section>`}
        ${article.contentType !== 'Query / Intervenção' && codes.length ? `<section class="kb-section"><h3>Códigos e consultas</h3>${codes.map(code => `<pre><code>${esc(code)}</code></pre>`).join('')}</section>` : ''}
        ${mediaHtml(article.media)}
      </article>`;
      history.replaceState(null, '', `/manuais?article=${encodeURIComponent(id)}`);
      $('kbCopySql')?.addEventListener('click', async event => {
        await navigator.clipboard.writeText(article.text || '');
        event.currentTarget.textContent = 'SQL copiado';
        setTimeout(() => { event.currentTarget.textContent = 'Copiar SQL'; }, 1600);
      });
      window.lucide?.createIcons?.();
    } catch (error) {
      $('kbArticle').innerHTML = `<div class="kb-empty">${esc(error.message)}</div>`;
    }
  }

  let timer = null;
  async function search() {
    const query = new URLSearchParams();
    if ($('kbQuery').value.trim()) query.set('q', $('kbQuery').value.trim());
    if ($('kbCategory').value) query.set('category', $('kbCategory').value);
    if ($('kbContentType').value) query.set('contentType', $('kbContentType').value);
    try {
      query.set('limit', '20000');
      const data = await json(`/api/knowledge/search?${query}`);
      state.rows = data.rows || [];
      state.visible = 100;
      renderResults();
      const initial = new URLSearchParams(location.search).get('article');
      if (initial && !state.selected) await openArticle(initial);
    } catch (error) {
      $('kbResults').innerHTML = `<div class="kb-empty">${esc(error.message)}</div>`;
    }
  }

  async function start() {
    try {
      const stats = await json('/api/knowledge/stats');
      $('kbStats').textContent = `${stats.total} manuais · ${stats.categories.length} áreas · cópia local`;
      $('kbCategory').innerHTML = `<option value="">Todas as áreas</option>${stats.categories.map(category => `<option>${esc(category)}</option>`).join('')}`;
      $('kbContentType').innerHTML = `<option value="">Todos os tipos</option>${(stats.contentTypes || []).map(type => `<option>${esc(type)}</option>`).join('')}`;
      await search();
    } catch (error) {
      $('kbStats').textContent = 'Acervo indisponível';
      $('kbResults').innerHTML = `<div class="kb-empty">${esc(error.message)}</div>`;
    }
  }

  $('kbQuery').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 280); });
  $('kbCategory').addEventListener('change', search);
  $('kbContentType').addEventListener('change', search);
  $('kbAskGeneral').addEventListener('click', () => {
    const query = $('kbQuery').value.trim();
    location.href = assistantUrl(query ? `Consulte a Base de Conhecimento e me ajude com: ${query}` : 'Consulte a Base de Conhecimento do Suporte e me pergunte qual procedimento eu preciso encontrar.');
  });
  start();
})();
