import { $, esc, prettyShortcut, store } from './base.js';
import { mascot } from './brand.js';
import { toast } from './ui.js';

const NEWS = [
  ['Vários checklists no tópico', 'Na demanda, clica em Outro checklist neste tópico. Passou de 25 itens, o app abre a parte 2 sozinho.'],
  ['O chat mexe em tudo', 'O Claudinho (ou o Codex) coloca, tira e marca item, muda prazo, pessoa e status, e corrige mensagem já enviada. Errou, é só desfazer.'],
  ['Imagem no chat', 'Anexa, cola ou arrasta no campo do Claudinho (ou do Codex). Ele olha, escreve, e ela vai junto no post.'],
  ['Demandas', 'Uma tela pra editar, marcar check, mudar o status e apagar depois de enviada.'],
  ['Enviadas', 'Tudo que saiu pelo app fica guardado. Dá pra editar, apagar e usar de novo.'],
  ['Mais liberdade', 'Escolhe o canal e o tópico em cima da prévia, até pra demanda, muda o título clicando nele e manda mesmo faltando campo.'],
  ['Qualquer arquivo', 'Vídeo, .mcaddon, .bbmodel, .zip. Imagem acima de 10 MB o app reduz sozinho.']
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
export const showNews = () => open('O que mudou na 1.5', '', NEWS, 'Bora', false);

export function greet(version) {
  const last = store.get('versao', '');
  const seen = store.get('seen', false);
  store.set('versao', version);
  store.set('seen', true);
  if (!seen) return showGuide();
  if (version.startsWith('1.5.') && !last.startsWith('1.5.')) showNews();
  else if (last !== version) toast(`Atualizado pra ${version}.`, { ms: 8000, actions: [{ label: 'O que mudou', run: showNews }] });
}
