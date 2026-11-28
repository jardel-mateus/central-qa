(function () {
  document.querySelectorAll('[data-add-step]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const box = btn.closest('[data-steps-builder]');
      if (!box) return;
      const row = document.createElement('div');
      row.className = 'qa-step-row';
      row.innerHTML = '<input name="step_action[]" placeholder="Step description"><input name="step_expected[]" placeholder="Expected result">';
      btn.before(row);
    });
  });

  if (Array.isArray(window.qaCharts)) {
    window.qaCharts.forEach(fn => {
      try { fn(); } catch (e) { console.error(e); }
    });
    window.qaCharts = [];
  }

  const runMode = document.querySelector('[data-run-mode]');
  const form = document.getElementById('runModeForm');
  const status = document.getElementById('runModeStatus');
  if (runMode && form && status) {
    document.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName) && !(e.ctrlKey && e.key === 'Enter')) return;
      const setStatus = (val) => {
        status.value = val;
        status.dispatchEvent(new Event('change'));
      };
      const key = e.key.toLowerCase();
      if (key === 'p') setStatus('passed');
      if (key === 'f') setStatus('failed');
      if (key === 'b') setStatus('blocked');
      if (key === 'r') setStatus('retest');
      if (key === 'n') {
        const saveNext = form.querySelector('button[name="next_case"]');
        if (saveNext) saveNext.click();
      }
      if (e.ctrlKey && key === 'enter') form.submit();
    });
  }
})();
