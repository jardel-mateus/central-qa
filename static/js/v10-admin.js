(async function () {
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
  }[char]));
  async function load() {
    const target = document.getElementById('v10ReadinessPanel');
    if (!target) return;
    try {
      const response = await fetch('/api/v10/platform/readiness', { credentials:'same-origin' });
      const data = await response.json();
      if (!response.ok || data.ok === false) throw new Error(data.error || 'Falha na prontidão');
      const checks = (data.checks || []).map(check => `
        <div class="v10-check">
          <span class="${check.ok ? 'ok' : 'bad'}">${check.ok ? 'OK' : '!'}</span>
          <div><b>${esc(check.area)} · ${esc(check.item)}</b><p>${esc(check.detalhe || '')}</p></div>
        </div>
      `).join('');
      target.innerHTML = `
        <div class="v10-readiness-grid">
          <article class="v10-glass v10-readiness-score">
            <div class="ring" style="--score:${data.score || 0}"><b>${data.score || 0}%</b></div>
            <h3>${esc(data.status || '')}</h3>
            <p>Atualizado em ${esc(data.generated_at || '')}</p>
            <a class="v8-btn" href="/api/v10/support/export">Baixar pacote de suporte</a>
          </article>
          <article class="v10-glass" style="padding:18px">
            <div class="v8-card-head"><h2>Checklist operacional</h2><span>${(data.critical_failures || []).length} ponto(s) crítico(s)</span></div>
            <div class="v10-check-list">${checks}</div>
          </article>
        </div>
      `;
    } catch (error) {
      target.innerHTML = '<div class="v8-empty">Falha ao carregar a prontidão operacional.</div>';
    }
  }
  window.addEventListener('DOMContentLoaded', load);
})();
