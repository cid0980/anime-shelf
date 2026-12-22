// A safety net, outside the app's modules: if they fail to start, say so instead of showing an empty page.
// The list lives in the phone's database, which this never touches.
addEventListener('load', () => {
  if (window.started) return;
  const box = document.getElementById('view-shelf');
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'btn primary wide';
  button.textContent = 'Repair';
  button.onclick = async () => {
    button.disabled = true;
    for (const key of await caches.keys()) if (key.startsWith('anime-shelf-') && key !== 'anime-shelf-covers') await caches.delete(key);
    for (const r of await navigator.serviceWorker.getRegistrations()) await r.unregister();
    location.reload();
  };
  const note = document.createElement('p');
  note.className = 'note';
  note.textContent = 'Anime Shelf could not start. Your list is safe. Connect to the internet, then tap Repair.';
  box.style.padding = '8px 18px';
  box.replaceChildren(note, button);
});
