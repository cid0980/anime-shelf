import { h, openSheet, closeSheet, toast } from './dom.js';

let pending = null;
export const installed = () => matchMedia('(display-mode: standalone)').matches;
addEventListener('beforeinstallprompt', ev => { ev.preventDefault(); pending = ev; document.dispatchEvent(new Event('actions')); });
addEventListener('appinstalled', () => { pending = null; document.dispatchEvent(new Event('actions')); toast('Installed. It’s with your apps now.'); });
export const canPrompt = () => !!pending;

export async function install() {
  if (!pending) {
    return openSheet('Install', [h('p', { class: 'note' }, 'In Chrome, open the ⋮ menu, tap “Add to Home screen”, then “Install”.')]);
  }
  pending.prompt();
  await pending.userChoice;
  pending = null;
  closeSheet();
  document.dispatchEvent(new Event('actions'));
}
