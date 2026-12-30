# Gambiarra

Monta os posts da equipe no padrão de cada canal do Discord, envia direto e deixa editar depois.

## Instalar

1. Abra a página de **Releases** deste repositório.
2. Baixe o `Gambiarra-Setup-x.y.z.exe` da versão mais nova e abra.
3. O Windows pode avisar que o app é desconhecido: clique em **Mais informações** e depois em **Executar assim mesmo**.

Depois de instalado, `Ctrl + Shift + Espaço` abre o Gambiarra por cima de qualquer janela. Dá pra trocar o atalho em **Ajustes > Janela e atalho**.

## Atualizar

O app procura versão nova sozinho. Quando tiver, aparece uma barra no topo com o botão **Atualizar**. Não precisa desinstalar nem baixar de novo.

## Telas

- **Escrever:** escolhe o modelo, preenche os campos e confere a prévia. Em cima dela dá pra trocar o canal, o tópico e o título.
- **Demandas:** tarefas com responsável, prazo e checklist. Marca check, muda o status, edita e apaga, e a mensagem do Discord muda junto. Um tópico aceita vários checklists, cada um com nome, prazo e pessoa. Acima de 25 itens, o app abre a parte 2 no mesmo tópico.
- **Arquivos:** tudo que a equipe mandou no Discord, separado por addon. Clicar abre a mensagem.
- **Enviadas:** tudo que saiu pelo app, pra editar, apagar ou usar de novo. Os rascunhos também ficam aqui.
- **Ajustes:** bot, equipe, canais, notificações, cor, janela, escrita e chat de IA.

## Envio direto

Em **Ajustes > Canais**, cole o link do webhook de cada canal, ou cole o código de configuração que alguém da equipe copiou. Os links ficam salvos só no seu computador. Canal sem webhook funciona copiando e colando.

## Bot do Discord

Em **Ajustes > Bot do Discord**, clique em **Conectar ao bot** e digite `/conectar` com o código no servidor da equipe. Com o bot, a lista de demandas é a mesma pra todo mundo e os checks viram botão no Discord.

## Arquivos

Ninguém muda o jeito de mandar. Quando alguém manda um arquivo no servidor da equipe, ele aparece aqui em até um minuto, com link pra mensagem. O arquivo continua só no Discord.

- **Addon:** vem da demanda, do nome do tópico, do nome do arquivo ou do texto da mensagem. O que não deu pra descobrir fica em **Sem addon**, e lá você escolhe o addon do tópico inteiro de uma vez.
- **Falta colocar:** todo arquivo entra aqui até alguém marcar que já está no addon. Se chegar uma versão nova depois, ele volta com o aviso **Versão nova**.
- **Versões:** `golem_v1`, `golem_v2` e `golem_v3` viram uma linha só, com a mais nova na frente. Nomes sem número de versão, como `ponte_1` e `ponte_2`, continuam separados.
- **Busca:** olha nome, pessoa, addon, tópico, data, texto da mensagem e os nomes dentro de cada zip.
- **Imagens:** aparecem em miniatura. As mandadas em conversa ficam separadas, em **Do chat**.
- **Links:** Google Drive, MediaFire, MEGA, Dropbox e parecidos também entram.

Pra isso o bot precisa ler as mensagens do servidor da equipe. Ele guarda nome, tipo, tamanho, quem mandou, quando, em que mensagem, o começo do texto que veio junto e os nomes de dentro dos zips. Liga e desliga em **Ajustes > Bot do Discord**, e vale pra equipe toda.

## Notificações

O sininho no topo mostra quem criou, marcou ou mudou cada demanda, pelo app ou pelo Discord. Clicar abre a demanda com o item aceso. Precisa do bot conectado.

O Windows também avisa, mesmo com o app escondido na bandeja. Checks seguidos da mesma pessoa viram um aviso só, e o que foi desfeito não avisa. Em **Ajustes > Notificações** dá pra escolher tudo, só o que é seu ou nada, ligar o som e escolher um canal do Discord pro bot escrever a mesma coisa.

Na **Daily**, um botão puxa o que cada pessoa marcou no dia.

## Chat de IA

Se o PC tiver o Claude Code ou o Codex instalado e logado, aparece um campo no topo do app: você conta o que fez e ele preenche os campos. Dá pra anexar, colar ou arrastar imagem, que ele olha e coloca no post.

Ele também mexe no que já existe: coloca, tira, reescreve e marca item de demanda, muda prazo, pessoa, área e status, cria outro checklist no mesmo tópico e deixa pronta a correção de uma mensagem já enviada. O que ele muda numa demanda tem **Desfazer**, e apagar sempre pede a sua confirmação.

Usa a conta de quem está no PC. Sem nenhum dos dois, o campo não aparece e o resto funciona igual. O estado aparece em **Ajustes > Chat de IA**.

## Lançar uma versão nova

1. Mude o número em `"version"` no `package.json` (ex.: `1.0.0` para `1.0.1`).
2. Faça o commit e o push pelo GitHub Desktop.
3. O GitHub gera o instalador e publica a versão sozinho (aba **Actions**, fluxo "Lançar versão").

## Rodar pelo código

```
npm install
npm start
```
