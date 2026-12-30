import { $, esc, prettyShortcut, store } from './base.js';
import { mascot } from './brand.js';
import { toast } from './ui.js';

const SERIES = '1.8';
const NEWS = [
  ['Tudo separado por addon', 'Demandas, Arquivos e Enviadas vêm em grupos, com o que falta em cima e o que já foi recolhido.'],
  ['O app lembra o addon', 'Se você está num addon em Demandas, Arquivos e Enviadas já abrem nele.'],
  ['Nova demanda na própria tela', 'Addon, tarefa, quem faz e checklist. O resto fica em Mais opções.'],
  ['Demanda mais limpa', 'O status é um botão só, e contexto, prazo, área e histórico ficam em Detalhes.'],
  ['Ajustes em 5 partes', 'Bot e equipe, Notificações, Cor e janela, Claudinho e Sobre.']
];

const STEPS = () => [
  [`Aperta ${prettyShortcut(store.get('atalho', 'Control+Shift+Space'))}`, 'O Gambiarra abre por cima do Discord, já no modelo do canal aberto.'],
  ['Conta o que fez ou preenche os campos', 'A prévia do lado mostra a mensagem do jeito que vai ficar.'],
  ['Aperta Ctrl + Enter', 'Ele envia no canal. Onde não tem envio direto, ele cola pra você.'],
  ['Mudou de ideia?', 'As demandas ficam em Demandas e o resto em Enviadas, sempre com editar e apagar.']
];

function open(title, lead, rows, button, numbered) {
  const box = $('guide');
  box.innerHTML = `<form method="dialog">${mascot('small')}<h2>${esc(title)}</h2>${lead ? `<p class="lead">${esc(lead)}</p>` : ''}<${numbered ? 'ol' : 'ul'} class="${numbered ? 'steps' : 'news'}">${rows.map(([a, b]) => `<li><div><b>${esc(a)}</b><span>${esc(b)}</span></div></li>`).join('')}</${numbered ? 'ol' : 'ul'}><button class="btn main" autofocus>${esc(button)}</button></form>`;
  box.onclick = (e) => { if (e.target === box) box.close(); };
  if (!box.open) box.showModal();
}

export const showGuide = () => open('Como usar', '', STEPS(), 'Entendi', true);
export const showNews = () => open(`O que mudou na ${SERIES}`, '', NEWS, 'Bora', false);

export function greet(version) {
  const last = store.get('versao', '');
  const seen = store.get('seen', false);
  store.set('versao', version);
  store.set('seen', true);
  if (!seen) return showGuide();
  if (version.startsWith(`${SERIES}.`) && !last.startsWith(`${SERIES}.`)) showNews();
  else if (last !== version) toast(`Atualizado pra ${version}.`, { ms: 8000, actions: [{ label: 'O que mudou', run: showNews }] });
}
