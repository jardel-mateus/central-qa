(async function () {
  const strip = document.getElementById('v10SupportReadiness');
  if (!strip) return;
  try {
    const response = await fetch('/api/v10/platform/readiness', { credentials:'same-origin' });
    const data = await response.json();
    if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha no diagnóstico');
    strip.innerHTML = `
      <div class="v10-strip">
        <div class="v10-strip-card"><span>Prontidão operacional</span><strong>${data.score || 0}%</strong><small>${data.status || ''}</small></div>
        <div class="v10-strip-card"><span>Pontos críticos</span><strong>${(data.critical_failures || []).length}</strong><small>itens que exigem atenção</small></div>
        <div class="v10-strip-card"><span>Backups recentes</span><strong>${(data.backups || []).length}</strong><small>arquivos encontrados</small></div>
      </div>`;
  } catch (error) {
    strip.innerHTML = '<div class="v8-empty">Não foi possível carregar a prontidão operacional.</div>';
  }
})();
