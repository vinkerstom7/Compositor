import { esc, isId } from './base.js';
import { AVATAR } from './brand.js';
import { STATUS_LABEL } from './templates.js';
import { mention, roleId, areaRole, roleName } from './team.js';
import { toHtml } from './text.js';

const clock = () => new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit' }).format(new Date());

export const message = (name, html, time = `Hoje às ${clock()}`) =>
  `<article class="msg"><img class="face" src="${AVATAR}" alt=""><div class="said"><header><b>${esc(name)}</b><i>APP</i><time>${esc(time)}</time></header><div class="md">${html}</div></div></article>`;

const COLOR = { 'a fazer': '#8a8f98', fazendo: '#ffc83d', 'em revisão': '#5aa9ff', pronta: '#00f5a9' };

export function demandBox(d, author) {
  const role = roleId(areaRole(d.area));
  const called = [role ? `<@&${role}>` : '', ...d.responsaveis.filter(isId).map(mention)].filter(Boolean).join(' ');
  const about = [d.addon, d.data ? `passada em ${d.data.split('-').reverse().join('/')}` : '', author ? `por ${author}` : ''].filter(Boolean).join(' · ');
  const due = d.prazo ? `<t:${Date.parse(`${d.prazo}T12:00:00`) / 1000}:D>` : 'sem prazo';
  const facts = [
    `## ${d.tarefa || 'Tarefa'}`,
    about ? `-# ${about}` : '',
    `**Status:** ${STATUS_LABEL[d.status]}`,
    d.area ? `**Área:** ${role ? `<@&${role}>` : d.area}` : '',
    `**Responsável:** ${d.responsaveis.map(mention).join(', ') || 'ninguém ainda'}`,
    `**Prazo:** ${due}`,
    d.oque ? `**O que fazer:** ${d.oque}` : '',
    d.pronto ? `**Pronto quando:** ${d.pronto}` : '',
    d.arquivos ? `**Arquivos:** ${d.arquivos}` : ''
  ].filter(Boolean);
  const done = d.itens.filter((i) => i.feito).length;
  const checks = d.itens
    .slice(0, 25)
    .map((i) => `<div class="check"><span>${i.feito ? `<s>${esc(i.texto)}</s>` : esc(i.texto)}</span><b class="${i.feito ? 'yes' : ''}">${i.feito ? 'Feito' : 'Marcar'}</b></div>`)
    .join('');
  return `${called ? toHtml(called) : ''}<div class="box" style="--stripe:${COLOR[d.status]}">${toHtml(facts.join('\n'))}${checks ? `<hr>${checks}` : ''}<hr><p>${d.itens.length ? `<b>${done} de ${d.itens.length}</b> prontos` : '<span class="sub">Sem checklist</span>'}</p><div class="fake"><b class="go">Peguei</b><b>Editar</b></div></div>`;
}

export { COLOR, roleName };
