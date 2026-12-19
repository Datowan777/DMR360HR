const legacyDemoPages = new Set([
  'ringkasan', 'pekerja', 'kehadiran', 'timesheet', 'syif', 'permohonan', 'keluar-pejabat',
  'lebih-masa', 'tuntutan-wang', 'payroll', 'baucar', 'pendahuluan', 'laporan', 'takwim',
  'hebahan', 'prestasi', 'organisasi', 'perjalanan-pekerja', 'surat', 'pakej'
]);

if (legacyDemoPages.has(location.hash.slice(1))) {
  location.replace('/demo.html' + location.search + location.hash);
}

const preview = document.querySelector('.preview-switch');
const switches = [...preview.querySelectorAll('button')];
preview.hidden = false;
for (const button of switches) {
  button.addEventListener('click', () => {
    for (const option of switches) {
      const active = option === button;
      option.setAttribute('aria-pressed', String(active));
      document.getElementById('preview-' + option.dataset.view).hidden = !active;
    }
  });
}
