const buttons = document.querySelectorAll('[data-install-app]');
const dialog = document.getElementById('install-app-help');
const standalone = matchMedia('(display-mode: standalone)');
let installPrompt;

function updateInstallButtons() {
  const installed = standalone.matches || navigator.standalone === true;
  for (const button of buttons) button.hidden = installed;
}

addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});

addEventListener('appinstalled', () => {
  installPrompt = undefined;
  for (const button of buttons) button.hidden = true;
});

standalone.addEventListener('change', updateInstallButtons);
updateInstallButtons();

for (const button of buttons) {
  button.addEventListener('click', async () => {
    if (installPrompt) {
      const prompt = installPrompt;
      installPrompt = undefined;
      try {
        await prompt.prompt();
        return;
      } catch {
        // A dismissed or expired browser prompt can fall back to instructions.
      }
    }
    if (!dialog.open) dialog.showModal();
  });
}

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch(error => {
    console.warn('Pemasangan luar talian DMR OneBiz tidak tersedia.', error);
  });
}
