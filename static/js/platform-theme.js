(function () {
  const storageKey = 'centralqa_theme';
  const themes = {
    dark: {
      label: 'Padrão escuro',
      color: '#0b1016',
      chartText: '#9eacbb',
      chartGrid: 'rgba(158,172,187,.14)',
      font: 'Montserrat'
    },
    corporate: {
      label: 'Corporativo claro',
      color: '#f7f7f5',
      chartText: '#77736e',
      chartGrid: 'rgba(91,83,74,.12)',
      font: 'Poppins'
    }
  };

  const root = document.documentElement;
  const toggle = document.getElementById('cqThemeToggle');
  const menu = document.getElementById('cqThemeMenu');
  const label = document.getElementById('cqThemeLabel');
  const metaColor = document.querySelector('meta[name="theme-color"]');

  function currentTheme() {
    return root.dataset.theme === 'corporate' ? 'corporate' : 'dark';
  }

  function updateCharts(theme) {
    if (!window.Chart) return;
    const config = themes[theme];
    Chart.defaults.color = config.chartText;
    Chart.defaults.borderColor = config.chartGrid;
    Chart.defaults.font.family = config.font;
    const instances = Chart.instances ? Object.values(Chart.instances) : [];
    instances.forEach(chart => {
      const options = chart.config?.options || {};
      if (options.plugins && options.plugins.legend && options.plugins.legend.labels) {
        options.plugins.legend.labels.color = config.chartText;
        options.plugins.legend.labels.font = Object.assign({}, options.plugins.legend.labels.font, { family:config.font });
      }
      Object.values(options.scales || {}).forEach(scale => {
        if (scale.ticks) scale.ticks.color = config.chartText;
        if (scale.grid) scale.grid.color = config.chartGrid;
        if (scale.title) scale.title.color = config.chartText;
      });
      chart.update('none');
    });
  }

  function renderSelection(theme) {
    if (label) label.textContent = theme === 'corporate' ? 'Corporativo' : 'Tema';
    document.querySelectorAll('[data-theme-option]').forEach(button => {
      const selected = button.dataset.themeOption === theme;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-checked', selected ? 'true' : 'false');
    });
  }

  function applyTheme(theme, persist) {
    const next = themes[theme] ? theme : 'dark';
    root.dataset.theme = next;
    root.style.colorScheme = next === 'corporate' ? 'light' : 'dark';
    if (document.body) document.body.dataset.theme = next;
    if (metaColor) metaColor.content = themes[next].color;
    if (persist) localStorage.setItem(storageKey, next);
    renderSelection(next);
    window.setTimeout(() => updateCharts(next), 0);
    window.dispatchEvent(new CustomEvent('centralqa:theme-change', { detail:{ theme:next } }));
  }

  function closeMenu() {
    if (!menu || !toggle) return;
    menu.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
  }

  function openMenu() {
    if (!menu || !toggle) return;
    menu.hidden = false;
    toggle.setAttribute('aria-expanded', 'true');
    const selected = menu.querySelector('[data-theme-option].is-selected');
    selected?.focus();
  }

  toggle?.addEventListener('click', event => {
    event.stopPropagation();
    if (menu?.hidden) openMenu();
    else closeMenu();
  });

  menu?.addEventListener('click', event => {
    const option = event.target.closest('[data-theme-option]');
    if (!option) return;
    applyTheme(option.dataset.themeOption, true);
    closeMenu();
  });

  document.addEventListener('click', event => {
    if (!event.target.closest('.cq-theme-control')) closeMenu();
  });

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') closeMenu();
  });

  window.CentralQaTheme = {
    get:currentTheme,
    set:theme => applyTheme(theme, true)
  };

  applyTheme(currentTheme(), false);
})();
