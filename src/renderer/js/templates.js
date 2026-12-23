import { dayFull, dayMid, dayShort, today } from './base.js';
import { areaRole, mention, people } from './team.js';
import { linesOf } from './text.js';

const version = (s) => (s || '').trim().replace(/^v/i, '');
const line = (name, value) => (value && String(value).trim() ? `**${name}:** ${String(value).trim()}` : '');
const bullets = (list) => list.map((x) => `- ${x}`).join('\n');
const section = (name, list) => (list.length ? `\n**${name}**\n${bullets(list)}\n` : '');
const stack = (parts) => parts.filter(Boolean).join('\n');
const pair = (a, sep, b) => [a, b].map((x) => (x || '').trim()).filter(Boolean).join(sep);

export const STATUSES = ['a fazer', 'fazendo', 'em revisão', 'pronta'];
export const STATUS_LABEL = { 'a fazer': 'A fazer', fazendo: 'Fazendo', 'em revisão': 'Em revisão', pronta: 'Pronta' };
export const AREA_LABEL = { arte: 'Arte', build: 'Build', dev: 'Dev' };

export const demandTitle = (d) => {
  const name = pair(d.addon, ' — ', d.tarefa);
  return name && d.data ? `${name} (${dayShort(d.data)})` : name;
};

export const demandFrom = (v) => ({
  addon: (v.addon || '').trim(),
  tarefa: (v.tarefa || '').trim(),
  area: v.area || '',
  oque: (v.oque || '').trim(),
  pronto: (v.pronto || '').trim(),
  arquivos: (v.arq || '').trim(),
  status: 'a fazer',
  responsaveis: v.responsaveis || [],
  prazo: v.prazo || null,
  data: v.data || null,
  itens: linesOf(v.itens).map((texto, i) => ({ id: i + 1, texto, feito: false }))
});

const checkLine = (i) => (i.feito ? `- ~~${i.texto.replaceAll('~~', '')}~~${i.por ? ` (${i.por})` : ''}` : `- ${i.texto}`);

export function demandBody(d) {
  const done = d.itens.filter((i) => i.feito).length;
  const empty = !d.addon && !d.tarefa && !d.oque && !d.itens.length;
  if (empty) return '';
  return stack([
    line('Addon', d.addon),
    line('Tarefa', d.tarefa),
    line('Área', AREA_LABEL[d.area]),
    line('Responsável', d.responsaveis.map(mention).join(', ')),
    line('Status', STATUS_LABEL[d.status]),
    line('Passada em', dayFull(d.data)),
    line('Prazo', d.prazo ? dayFull(d.prazo) : 'sem prazo'),
    line('O que fazer', d.oque),
    line('Pronto quando', d.pronto),
    line('Arquivos', d.arquivos),
    d.itens.length ? `\n**Checklist:** ${done} de ${d.itens.length}\n${d.itens.map(checkLine).join('\n')}` : ''
  ]);
}

function teamItem(raw) {
  const text = raw.replace(/^[-*•]\s*/, '').replace(/^<|>$/g, '');
  const m = /^(?:(?:x|twitter|discord|e-?mail|site|link)\s*:\s*)?<?(\S+?)>?$/i.exec(text);
  const value = m?.[1] ?? '';
  if (/^https?:\/\//i.test(value)) {
    if (/^https?:\/\/(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)/i.test(value))
      return `- Discord: \`${value.replace(/^https?:\/\/(?:www\.)?/i, '').replace(/^discord(?:app)?\.com\/invite\//i, 'discord.gg/')}\``;
    const kind = /(?:^|\/\/)(?:www\.)?(?:x|twitter)\.com\//i.test(value) ? 'X' : /discord\./i.test(value) ? 'Discord' : 'Site';
    return `- ${kind}: <${value}>`;
  }
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return `- E-mail: ${value}`;
  return `- ${text}`;
}

export const templates = [
  {
    id: 'livre',
    label: 'Livre',
    about: 'Mensagem solta em qualquer canal ou tópico',
    channel: '',
    fields: [{ key: 'texto', label: 'Mensagem', type: 'text', wide: true, big: true, required: true, hint: 'Escreve normal. Linha começando com - vira lista e **texto** fica em negrito.' }],
    title: () => '',
    body: (v) => (v.texto || '').trim(),
    roles: (_v, ctx) => (ctx.channel === 'avisos' ? ['Avisos'] : []),
    tips: ['Começa pelo assunto, em uma frase.', 'Marca com @ quem precisa ver.'],
    example: () => ({ texto: 'Subi a textura nova da espada.\n- Falta o brilho no fio\n- @alguém confere o tamanho' })
  },
  {
    id: 'daily',
    label: 'Daily',
    about: 'O que cada um fez no dia',
    channel: 'daily-notes',
    perPerson: true,
    fields: [
      { key: 'assunto', label: 'Assunto', required: true, hint: 'Organização do Servidor' },
      { key: 'data', label: 'Dia', type: 'date', initial: today }
    ],
    title: () => '',
    body: (v) => {
      const blocks = people
        .map((name) => {
          const items = linesOf(v[`it_${name}`]);
          const focus = (v[`fr_${name}`] || '').trim();
          return items.length ? `**${name}${focus ? ` [${focus}]` : ''}**\n${bullets(items)}` : '';
        })
        .filter(Boolean);
      if (!blocks.length && !v.assunto) return '';
      return [v.assunto ? `## Daily ${v.assunto} ${dayMid(v.data)}` : '', 'Planejamento atual:', ...blocks].filter(Boolean).join('\n\n');
    },
    tips: ['Uma daily por dia, no fim do dia.', 'Cada linha começa com o verbo: Fiz, Ajustei, Testei, Travado em.'],
    example: () => ({
      assunto: 'Organização do Servidor',
      data: today(),
      ...(people[0] ? { [`fr_${people[0]}`]: 'Organização', [`it_${people[0]}`]: 'Organizei o servidor em 5 categorias\nMontei o documento de padrões' } : {}),
      ...(people[1] ? { [`fr_${people[1]}`]: 'Build', [`it_${people[1]}`]: 'Comecei a arena do boss' } : {})
    })
  },
  {
    id: 'ideias',
    label: 'Ideia',
    about: 'Ideia de addon pro time discutir',
    channel: 'ideias',
    fields: [
      { key: 'nome', label: 'Nome provisório', required: true, hint: 'Dungeons e Bosses' },
      { key: 'tamanho', label: 'Tamanho', type: 'select', options: ['pequeno', 'médio', 'grande'] },
      { key: 'ideia', label: 'A ideia', type: 'text', wide: true, required: true, hint: 'O addon em uma frase' },
      { key: 'vende', label: 'Por que vende', wide: true, extra: true, hint: 'O que chama atenção de uma equipe' },
      { key: 'refs', label: 'Referências', type: 'list', wide: true, extra: true, hint: 'Um link por linha' }
    ],
    title: (v) => v.nome,
    tags: () => ['nova'],
    body: (v) => stack([line('Ideia', v.ideia), line('Por que vende', v.vende), v.ideia ? line('Tamanho', v.tamanho) : '', section('Referências:', linesOf(v.refs))]),
    roles: (_v, ctx) => (ctx.reply ? [] : ['Ideias']),
    tips: ['Nome curto e provisório: dá pra mudar depois.', 'Conta o que o jogador faz, em uma frase.'],
    example: () => ({ nome: 'Dungeons e Bosses', tamanho: 'grande', ideia: 'Masmorras com um boss no fim de cada uma.', vende: 'Aventura com boss é o que mais chama atenção no Marketplace.' })
  },
  {
    id: 'gd',
    label: 'Game design',
    about: 'Ideia aprovada, com tudo que entra no addon',
    channel: 'game-design',
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon' },
      { key: 'prazo', label: 'Prazo', type: 'date' },
      { key: 'resumo', label: 'Resumo', type: 'text', wide: true, hint: 'O addon em duas frases' },
      { key: 'itens', label: 'Itens', type: 'list' },
      { key: 'mobs', label: 'Mobs e bosses', type: 'list' },
      { key: 'blocos', label: 'Blocos', type: 'list', extra: true },
      { key: 'mec', label: 'Mecânicas', type: 'list', extra: true },
      { key: 'arte', label: 'Arte', type: 'list', extra: true, hint: 'Modelos e texturas' },
      { key: 'build', label: 'Build', type: 'list', extra: true, hint: 'Estruturas' },
      { key: 'dev', label: 'Dev', type: 'list', wide: true, extra: true, hint: 'Scripts e VFX' },
      { key: 'alvo', label: 'Equipe-alvo', wide: true, extra: true, hint: 'Pra quem vender' }
    ],
    title: (v) => v.addon,
    tags: () => ['planejando'],
    body: (v) => {
      const content = [section('Itens', linesOf(v.itens)), section('Mobs e bosses', linesOf(v.mobs)), section('Blocos', linesOf(v.blocos)), section('Mecânicas', linesOf(v.mec))].filter(Boolean);
      return stack([
        v.addon ? `## ${v.addon}` : '',
        line('Resumo', v.resumo),
        content.length ? '**Conteúdo**' : '',
        ...content,
        section('Arte', linesOf(v.arte)),
        section('Build', linesOf(v.build)),
        section('Dev', linesOf(v.dev)),
        line('Prazo', dayShort(v.prazo)),
        line('Equipe-alvo', v.alvo)
      ]);
    },
    tips: ['Só pra ideia já aprovada.', 'Conteúdo separado por tipo, um item por linha.'],
    example: () => ({ addon: 'DungeonsBosses', resumo: 'Masmorras de 3 andares com um boss no fim.', mobs: 'Fire Golem\nEsqueleto arqueiro', mec: 'Chave que abre a sala do boss' })
  },
  {
    id: 'dem',
    label: 'Demanda',
    about: 'Tarefa com responsável, prazo e checklist',
    channel: 'demandas',
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon', hint: 'Dragons Add-On' },
      { key: 'tarefa', label: 'Tarefa', required: true, hint: 'Modelar Fire Golem' },
      { key: 'responsaveis', label: 'Quem vai fazer', type: 'people', wide: true },
      { key: 'area', label: 'Área', type: 'select', options: ['', 'arte', 'build', 'dev'] },
      { key: 'prazo', label: 'Prazo', type: 'date' },
      { key: 'oque', label: 'O que fazer', type: 'text', wide: true, hint: 'O contexto da tarefa' },
      { key: 'itens', label: 'Checklist', type: 'list', wide: true, hint: 'Um item por linha. Cada linha vira um check.', ai: 'passos da tarefa que dá pra marcar como feitos, um por linha, no máximo 25' },
      { key: 'pronto', label: 'Pronto quando', wide: true, extra: true, hint: 'O que precisa estar funcionando' },
      { key: 'arq', label: 'Arquivos', extra: true, hint: 'Link do GitHub ou Drive' },
      { key: 'data', label: 'Passada em', type: 'date', extra: true, initial: today }
    ],
    title: demandTitle,
    tags: (v) => ['a fazer', v.area].filter(Boolean),
    body: (v) => demandBody(demandFrom(v)),
    roles: (v) => [areaRole(v.area)],
    tips: ['Uma tarefa por post, pequena o bastante pra fechar em poucos dias.', 'Depois de enviada, ela aparece em Demandas pra editar e marcar os checks.'],
    example: () => ({ addon: 'DungeonsBosses', tarefa: 'Modelar Fire Golem', responsaveis: people.slice(0, 1), area: 'arte', data: today(), oque: 'Modelo e textura do Fire Golem, com animação de ataque.', itens: 'Modelo no Blockbench\nTextura\nAnimação de ataque' })
  },
  {
    id: 'qareg',
    label: 'QA',
    about: 'Resultado de teste de um addon',
    channel: 'qa-registros',
    follow: true,
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon' },
      { key: 'versao', label: 'Versão', required: true, hint: '0.3.1' },
      { key: 'testado', label: 'O que foi testado', type: 'list', wide: true, hint: 'Um teste por linha' },
      { key: 'res', label: 'Resultado', type: 'select', options: ['aprovado', 'bug'] },
      { key: 'data', label: 'Dia', type: 'date', initial: today },
      { key: 'obs', label: 'Detalhe do bug', type: 'text', wide: true, when: (v) => v.res === 'bug', hint: 'O que acontece e como reproduzir' }
    ],
    title: (v) => v.addon,
    tags: () => ['em teste'],
    body: (v, ctx) => {
      if (!v.addon) return '';
      const release = v.versao ? `v${version(v.versao)}` : '';
      const tests = linesOf(v.testado).map((x) => `${dayShort(v.data)}${release ? ` — ${release}` : ''} — ${x} — **${v.res}**`).join('\n');
      const bug = v.res === 'bug' && (v.obs || '').trim() ? `\n\n**Bug:** ${v.obs.trim()}` : '';
      if (ctx.reply) return tests ? tests + bug : '';
      const intro = stack([`QA do **${v.addon}**${release ? `, versão em teste ${release}` : ''}.`, 'Registros de teste, bugs e conversa sobre o addon ficam aqui dentro.']);
      return intro + (tests ? `\n\n${tests}${bug}` : '');
    },
    roles: () => ['QA'],
    tips: ['Se o addon já tem post, o teste vai como resposta nele.', 'Deu bug: escolhe bug e conta como reproduzir.'],
    example: () => ({ addon: 'DungeonsBosses', versao: '0.3.1', data: today(), testado: 'Ataque do boss\nDrop da chave', res: 'aprovado' })
  },
  {
    id: 'log',
    label: 'Changelog',
    about: 'O que mudou em cada versão',
    channel: 'changelog',
    follow: true,
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon' },
      { key: 'versao', label: 'Versão', required: true, hint: '1.2.0' },
      { key: 'add', label: 'Adições', type: 'list', wide: true, hint: 'Item e o que ele faz, um por linha' },
      { key: 'fix', label: 'Correções', type: 'list' },
      { key: 'mud', label: 'Mudanças', type: 'list' },
      { key: 'rem', label: 'Removido', type: 'list', wide: true, extra: true },
      { key: 'data', label: 'Dia', type: 'date', extra: true, initial: today }
    ],
    title: (v) => v.addon,
    body: (v) =>
      stack([
        v.addon && v.versao ? `## ${v.addon} v${version(v.versao)} (${dayFull(v.data)})` : '',
        section('Adições', linesOf(v.add)),
        section('Correções', linesOf(v.fix)),
        section('Mudanças', linesOf(v.mud)),
        section('Removido', linesOf(v.rem))
      ]),
    roles: () => ['Changelog'],
    tips: ['Se o addon já tem post, a versão nova vai como resposta nele.', 'Cada item diz o que mudou pro jogador.'],
    example: () => ({ addon: 'DungeonsBosses', versao: '0.4.0', data: today(), add: 'Fire Golem, boss do andar 3', fix: 'Golem atravessando parede', mud: 'Vida do boss de 300 para 450' })
  },
  {
    id: 'eq',
    label: 'Equipes',
    about: 'Lista de equipes e contatos',
    channel: 'equipes',
    noPreviews: true,
    fields: [
      { key: 'titulo', label: 'Título da lista', wide: true, hint: 'Opcional. Publicadoras que aceitam equipes de fora' },
      {
        key: 'lista',
        label: 'Equipes',
        type: 'text',
        wide: true,
        big: true,
        required: true,
        ai: 'uma equipe por bloco, blocos separados por uma linha em branco; primeira linha do bloco é o nome, depois um contato ou observação por linha',
        hint: 'Uma equipe por bloco, com uma linha em branco entre elas.\n\nNome da equipe\nhttps://site-da-equipe.com\nhttps://x.com/equipe\ncontato@equipe.com'
      }
    ],
    title: () => '',
    body: (v) => {
      const blocks = String(v.lista || '')
        .replace(/\r/g, '')
        .split(/\n\s*\n/)
        .map((b) => b.split('\n').map((x) => x.trim()).filter(Boolean))
        .filter((b) => b.length);
      if (!blocks.length) return '';
      const out = blocks.map(([name, ...rest]) => `**${name.replace(/^#+\s*|\*\*/g, '')}**${rest.length ? `\n${rest.map(teamItem).join('\n')}` : ''}`);
      return (v.titulo?.trim() ? `## ${v.titulo.trim()}\n\n` : '') + out.join('\n\n');
    },
    tips: ['Primeira linha do bloco é o nome. Depois, um contato por linha.', 'Lista longa é dividida sozinha em várias mensagens.'],
    example: () => ({ titulo: 'Publicadoras', lista: 'Equipe Exemplo\nhttps://equipe-exemplo.com\nhttps://x.com/equipeexemplo\ncontato@equipe-exemplo.com\n\nOutra Equipe\nhttps://discord.gg/convite' })
  },
  {
    id: 'venda',
    label: 'Venda',
    about: 'Addon vendido, com valor e pagamento',
    channel: 'vendas',
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon' },
      { key: 'equipe', label: 'Equipe', required: true },
      { key: 'valor', label: 'Valor', hint: 'R$ 0,00' },
      { key: 'status', label: 'Situação', type: 'select', options: ['aguardando pagamento', 'pago'] },
      { key: 'termo', label: 'Termo assinado', type: 'select', options: ['não', 'sim'] },
      { key: 'versao', label: 'Versão', extra: true, initial: () => '1.0.0' },
      { key: 'div', label: 'Divisão', extra: true, hint: 'R$ cada ou %' },
      { key: 'pag', label: 'Pagamento', extra: true, hint: 'Forma e data' },
      { key: 'entrega', label: 'Entrega', wide: true, extra: true, hint: 'Link do post em entregas' }
    ],
    title: (v) => (v.addon && v.equipe ? `${v.addon} → ${v.equipe}` : ''),
    tags: (v) => [v.status].filter(Boolean),
    body: (v) =>
      v.addon || v.equipe
        ? stack([
            line('Addon e versão', [v.addon, v.versao ? `v${version(v.versao)}` : ''].filter(Boolean).join(' ')),
            line('Equipe', v.equipe),
            line('Valor', v.valor),
            line('Divisão', v.div),
            line('Pagamento', v.pag),
            line('Termo assinado', v.termo),
            line('Entrega', v.entrega)
          ])
        : '',
    tips: ['Só depois de fechar o valor.', 'Nada é entregue antes do pagamento e do termo assinado.'],
    example: () => ({ addon: 'DungeonsBosses', equipe: 'Equipe Exemplo', versao: '1.0.0', valor: 'R$ [valor]', termo: 'sim', status: 'pago' })
  },
  {
    id: 'ent',
    label: 'Entrega',
    about: 'Addon entregue pra equipe compradora',
    channel: 'entregas',
    fields: [
      { key: 'addon', label: 'Addon', required: true, known: 'addon' },
      { key: 'equipe', label: 'Equipe', required: true },
      { key: 'rel', label: 'Release no GitHub', wide: true, required: true, hint: 'Link da release 1.0.0' },
      { key: 'termo', label: 'Termo assinado', wide: true, extra: true, hint: 'Link do PDF' },
      { key: 'obs', label: 'Observações', type: 'text', wide: true, extra: true }
    ],
    title: (v) => (v.addon && v.equipe ? `${v.addon} → ${v.equipe}` : ''),
    tags: () => ['entregue'],
    body: (v) => stack([line('Addon', v.addon), line('Equipe', v.equipe), line('Release', v.rel), line('Termo assinado', v.termo), line('Observações', v.obs)]),
    tips: ['Link da Release 1.0.0 no GitHub.', 'Termo assinado junto.'],
    example: () => ({ addon: 'DungeonsBosses', equipe: 'Equipe Exemplo', rel: 'link da release', termo: 'link do termo' })
  }
];

export const templateOf = (id) => templates.find((t) => t.id === id);

const OLD = { addon: 'addon', tarefa: 'tarefa', area: 'area', responsavel: 'responsavel', status: 'status', 'passada em': 'data', prazo: 'prazo', 'o que fazer': 'oque', 'pronto quando': 'pronto', arquivos: 'arquivos', checklist: 'checklist' };
const flat = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();

export function readDemand(content) {
  const found = {};
  let at = '';
  for (const row of String(content).split('\n')) {
    const m = /^\*\*([^*:]{2,20}):\*\*\s*(.*)$/.exec(row.trim());
    const key = m ? OLD[flat(m[1])] : '';
    if (key) {
      at = key;
      found[key] = m[2];
    } else if (at && !/^<@&?\d+>(\s*<@&?\d+>)*$/.test(row.trim())) found[at] += `\n${row}`;
  }
  for (const key of Object.keys(found)) found[key] = found[key].trim();
  return found;
}
