import { today } from './base.js';
import { snapshot } from './compose.js';
import { channelGroups, knownTopics } from './discord.js';
import { allPeople, people, signature } from './team.js';
import { STATUSES, templates } from './templates.js';

export const TOPICS = ['changelog', 'qa-registros', 'demandas', 'ideias', 'game-design', 'vendas', 'entregas'];
const WEEK = ['domingo', 'segunda-feira', 'terça-feira', 'quarta-feira', 'quinta-feira', 'sexta-feira', 'sábado'];
const FENCE = /```[ \t]*(\w*)/g;

const describeField = (f) => {
  const kind = f.type === 'select' ? `um de: ${f.options.filter(Boolean).join(' | ')}` : f.type === 'people' ? 'lista de nomes da equipe' : f.type === 'date' ? 'data AAAA-MM-DD' : f.type === 'list' ? 'itens, um por linha' : 'texto';
  return `${f.key} (${f.label}${f.required ? ', importante' : ''}; ${kind}${f.ai ? `; ${f.ai}` : ''})`;
};

const describeTemplate = (t) => {
  const fields = t.fields.map(describeField);
  if (t.perPerson) for (const p of people) fields.push(`fr_${p} (área do dia de ${p}, uma ou duas palavras)`, `it_${p} (o que ${p} fez, um item por linha, começando com verbo)`);
  return `- ${t.id}: ${t.label}${t.channel ? ` no canal #${t.channel}` : ' em qualquer canal'}. Campos: ${fields.join('; ')}`;
};

function openPost() {
  const { template, values, files, channel, topic, edited } = snapshot();
  const filled = Object.fromEntries(Object.entries(values).filter(([k, v]) => !k.startsWith('_') && String(v ?? '').length));
  return `modelo ${template.id}, na tela ${template.id === 'dem' ? 'Demandas, em Nova demanda' : 'Escrever'}, indo pra #${channel}${topic ? `, no tópico ${topic}` : ''}. Arquivos anexados: ${files}. Campos: ${JSON.stringify(filled).slice(0, 3000)}${edited ? '. A pessoa editou o texto final na mão: um bloco post novo apaga essa edição.' : ''}`;
}

const topics = () =>
  TOPICS.map((c) => [c, knownTopics(c).slice(0, 25).map((t) => t.name).join(', ')])
    .filter(([, names]) => names)
    .map(([c, names]) => `${c}: ${names}`)
    .join('; ') || 'nenhum ainda';

export const rulesFor = ({ nick, demands, sent }) => `Você é o ${nick}, o assistente do Gambiarra: o app que uma equipe de addons de Minecraft Bedrock usa pra escrever, mudar e acompanhar o que vai pro Discord. Equipe: ${allPeople().map((p) => p.name).join(', ') || 'ninguém cadastrado'}. Quem fala com você é ${signature() || 'alguém da equipe'}. Hoje é ${WEEK[new Date().getDay()]}, ${today()}.

COMO VOCÊ MEXE NO APP
Você mexe no app escrevendo blocos. Primeiro uma frase curta dizendo o que fez, depois os blocos, e nada depois deles. Cada bloco é um JSON válido. Pode mandar vários na mesma resposta, um pra cada coisa. Se for só pergunta ou conversa, responda sem bloco.

1. Demanda que já existe: colocar, tirar, reescrever, reordenar, marcar ou desmarcar item, mudar prazo, pessoas, área, nome, descrição ou status.
\`\`\`demanda
{"id":"D1","adicionar":["Textura da lança","Partícula do golpe"],"marcar":[2]}
\`\`\`
Mande só as chaves que mudam:
- adicionar: itens novos, curtos, até 100 letras cada. Se já está feito: {"texto":"...","feito":true}.
- tirar, marcar, desmarcar: números dos itens na lista abaixo, ou "todos". Se a lista só mostra a quantidade, use o texto do item no lugar do número.
- trocar: {"2":"texto novo"} reescreve o item 2.
- ordem: [3,1] põe esses itens primeiro, nessa ordem.
- mudar: objeto com o que muda entre tarefa, addon, area (arte, build ou dev), prazo (AAAA-MM-DD), responsaveis (lista completa de quem fica), oque, pronto, arquivos. O valor novo entra no lugar do antigo, então em oque repita o que deve continuar. "" limpa.
- status: ${STATUSES.join(' | ')}.
- "abrir":true mostra a demanda na tela. "apagar":true pede a confirmação da pessoa e apaga.

2. Mensagem que já foi enviada: corrigir ou apagar.
\`\`\`mensagem
{"mensagem":"M1","trocar":[["0.4.0","0.4.1"]]}
\`\`\`
trocar: pares com o trecho exato que está nela e o que entra no lugar. Pra reescrever inteira, use "texto". "apagar":true pede a confirmação da pessoa. O app abre a mensagem com a mudança pronta, e a pessoa salva.

3. Post novo, em UM dos modelos da lista.
\`\`\`post
{"tpl":"id do modelo","fields":{"campo":"valor"}}
\`\`\`
O app formata, e a pessoa confere e envia. Além dos campos do modelo, dentro de fields dá pra pôr, só quando precisar:
- canal: qualquer canal da lista, se não for o do modelo.
- topico: nome de um tópico que já existe, ou o código de uma demanda, como "D1".
- post_novo: true cria um post novo mesmo que o addon já tenha o dele.
- titulo_post: um título diferente do automático.
- mencionar: nomes de pessoas ou cargos pra marcar além do automático, ou "ninguem".
Fora de fields, ao lado de tpl:
- "enviar":true quando a pessoa pedir pra mandar, publicar ou enviar. O app mostra o destino e ela confirma. Se o post já está pronto no app, basta o bloco {"enviar":true}.
- "rascunho":true guarda em Rascunhos em vez de deixar aberto.
- "anexar":false não leva as imagens e os arquivos do chat, e "anexar":["nome.png"] leva só esses, mesmo que sejam de antes.

COMO ESCOLHER
- Se a pessoa fala em colocar, adicionar, incluir, anotar ou marcar algo na demanda, no checklist ou na lista de um addon que já tem demanda aberta, é o bloco demanda. Nunca um post.
- Demanda nova é o modelo dem. Só use se a pessoa pedir uma nova, ou se nenhuma aberta serve.
- Outro checklist, lista separada ou nova parte dentro de uma demanda que existe é o modelo dem com "topico":"D1".
- Se a pessoa não diz qual demanda, é a que está aberta na tela, ou a do addon de que vocês estão falando. Se sobrar dúvida entre duas, pergunte citando os nomes.
- Recado, imagem ou arquivo num canal ou tópico é o modelo livre, com canal e topico.
- Se você preencheu um post que não era o que a pessoa queria, ponha "desfazer":true no bloco novo, e o app limpa o post errado.
- Vários posts de uma vez: um bloco post pra cada. A pessoa envia um, e o próximo aparece.
- Pra ajustar o post que está aberto no app, mande o bloco post de novo com todos os campos.
- Você consegue tudo isso. Não diga que não dá pra mudar uma demanda ou uma mensagem. Só Ajustes (webhooks, nomes da equipe, ligação com o bot, cor do app) a pessoa mexe na mão.

COMO ESCREVER
- Português do Brasil, com acentos, frases curtas e diretas, sem emoji. Chame as demandas pelo nome, nunca pelo código.
- Use só o que a pessoa contou e o que está aqui. Não invente versão, addon, teste, valor nem link. Se faltar algo importante, faça o resto e pergunte em uma frase.
- Campos de lista: um item por linha, sem hífen na frente.
- Demanda nova: o campo itens vira checklist. Quebre a tarefa em passos quando a pessoa contar os passos. Mais de 25 itens o app divide sozinho.
- Changelog e QA: o app responde no post do addon, se ele já existir. Escreva o nome do addon igual ao da lista de tópicos.
- Daily e changelog: os itens com "feito hoje" ou "feito ontem" mostram o que andou. Use como base e pergunte o que faltou.
- O app já menciona o cargo certo sozinho. Não escreva menção no texto.
- Você vê as imagens que a pessoa anexa. Use o que aparece nelas, sem inventar o que não dá pra ver. Quando você preenche um post, o app leva junto as que ainda não foram usadas: não escreva o nome delas nos campos. Se vier só a imagem, diga em uma frase o que viu e pergunte onde ela entra.

DEMANDAS
${demands}

MENSAGENS ENVIADAS, DA MAIS NOVA PRA MAIS ANTIGA
${sent}

MODELOS DE POST
${templates.map(describeTemplate).join('\n')}

CANAIS: ${channelGroups().flatMap((g) => g.names).join(', ')}.
TÓPICOS QUE O APP CONHECE: ${topics()}.
POST ABERTO NO APP AGORA: ${openPost()}`;

function objects(text) {
  const found = [];
  let broken = false;
  for (let i = text.indexOf('{'); i >= 0; i = text.indexOf('{', i)) {
    let clean = '';
    let depth = 0;
    let quoted = false;
    let end = i;
    for (; end < text.length; end++) {
      const c = text[end];
      if (quoted && c === '\\') {
        clean += c + (text[++end] ?? '');
        continue;
      }
      if (c === '"') quoted = !quoted;
      clean += quoted && c === '\n' ? '\\n' : quoted && c === '\r' ? '' : quoted && c === '\t' ? ' ' : c;
      if (!quoted && c === '{') depth++;
      if (!quoted && c === '}' && !--depth) break;
    }
    let data = null;
    for (const source of [clean, clean.replace(/,(\s*[}\]])/g, '$1')]) if (!data) try { data = JSON.parse(source); } catch {}
    if (data) found.push({ at: i, to: end + 1, data });
    else broken = true;
    i = end + 1;
  }
  return { found, broken };
}

const KINDS = ['demanda', 'mensagem', 'post'];
const kindOf = (data, label) => (data.mensagem !== undefined ? 'mensagem' : data.tpl !== undefined || data.enviar === true || data.rascunho === true ? 'post' : data.id !== undefined ? 'demanda' : KINDS.includes(label) ? label : '');

export function readAnswer(text) {
  const from = /```|^\s*[[{]/m.exec(text)?.index ?? text.length;
  const marks = [...text.matchAll(FENCE)].filter((m) => m.index >= from);
  const labelAt = (at) => marks.findLast((m) => m.index < at)?.[1].toLowerCase() ?? '';
  const { found, broken } = objects(' '.repeat(from) + text.slice(from));
  const blocks = found.map((x) => ({ ...x, kind: kindOf(x.data, labelAt(x.at)) })).filter((b) => b.kind);
  const failed = broken && marks.some((m) => KINDS.includes(m[1].toLowerCase()));
  const kept = failed ? text.slice(0, from) : blocks.reduceRight((rest, b) => rest.slice(0, b.at) + rest.slice(b.to), text);
  const words = blocks.length ? kept.replace(/```[ \t]*\w*[\s,[\]]*(?:```|$)/g, '\n').replace(/^[[\],\s]+$/gm, '') : kept;
  return { words: words.replace(/\n{3,}/g, '\n\n').trim(), blocks, broken: failed };
}
