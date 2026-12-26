import { $, esc, prettyShortcut, store } from './base.js';
import { mascot } from './brand.js';
import { toast } from './ui.js';

const NEWS = [
  ['Quem fez o quê', 'O sininho no topo mostra quem criou e quem marcou cada demanda. Clica e ela abre com o item aceso.'],
  ['Aviso do Windows', 'Chega mesmo com o app escondido. Em Ajustes, Notificações, você escolhe tudo, só o que é seu ou nada.'],
  ['Daily quase pronta', 'Na Daily, um botão puxa o que cada um marcou no dia.'],
  ['Vários checklists no tópico', 'Na demanda, clica em Outro checklist neste tópico. Passou de 25 itens, o app abre a parte 2 sozinho.'],
  ['O chat mexe em tudo', 'O Claudinho (ou o Codex) coloca, tira e marca item, muda prazo, pessoa e status, e corrige mensagem já enviada. Errou, é só desfazer.']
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
export const showNews = () => open('O que mudou na 1.6', '', NEWS, 'Bora', false);

export function greet(version) {
  const last = store.get('versao', '');
  const seen = store.get('seen', false);
  store.set('versao', version);
  store.set('seen', true);
  if (!seen) return showGuide();
  if (version.startsWith('1.6.') && !last.startsWith('1.6.')) showNews();
  else if (last !== version) toast(`Atualizado pra ${version}.`, { ms: 8000, actions: [{ label: 'O que mudou', run: showNews }] });
}
