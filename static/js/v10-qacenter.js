(async function () {
  const target = document.getElementById('qaHealthPanel');
  if (!target) return;
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));
  try {
    const response = await fetch('/api/v10/qacenter/testops', { credentials:'same-origin' });
    const data = await response.json();
    if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha nos indicadores');
    const summary = data.summary || {};
    const maturity = data.maturity || {};
    const recommendations = data.recommendations || [];
    target.innerHTML = `<div class="v10-strip">
      <div class="v10-strip-card"><span>Maturidade</span><strong>${maturity.score || 0}%</strong><small>${esc(maturity.level || '-')}</small></div>
      <div class="v10-strip-card"><span>Projetos</span><strong>${summary.projects || 0}</strong><small>cadastros ativos</small></div>
      <div class="v10-strip-card"><span>Planos</span><strong>${summary.plans || 0}</strong><small>cobertura planejada</small></div>
      <div class="v10-strip-card"><span>Casos</span><strong>${summary.cases || 0}</strong><small>base reutilizável</small></div>
      <div class="v10-strip-card"><span>Execuções</span><strong>${summary.runs || 0}</strong><small>rodadas registradas</small></div>
    </div>
    <div class="v10-glass" style="padding:18px">
      <div class="v8-card-head"><h2>Recomendações operacionais</h2><button class="v10-mini-btn" id="qaCopyRecommendations">Copiar</button></div>
      <ul style="margin:0;padding-left:18px">${recommendations.map(item => `<li>${esc(item)}</li>`).join('')}</ul>
    </div>`;
    document.getElementById('qaCopyRecommendations')?.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(recommendations.join('\n')); } catch (error) {}
    });
  } catch (error) {
    target.innerHTML = '<div class="v8-empty">Não foi possível carregar os indicadores do QA Center.</div>';
  }
})();
