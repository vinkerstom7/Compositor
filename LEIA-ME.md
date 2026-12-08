# Compositor

Monta os posts da equipe no padrão de cada canal do Discord e envia direto ou cola pra você.

## Instalar

1. Abra a página de **Releases** deste repositório.
2. Baixe o `Compositor-Setup-x.y.z.exe` da versão mais nova e abra.
3. O Windows pode avisar que o app é desconhecido: clique em **Mais informações** e depois em **Executar assim mesmo**.

Depois de instalado, `Ctrl + Shift + Espaço` abre o Compositor por cima de qualquer janela.

## Atualizar

O app procura versão nova sozinho. Quando tiver, aparece uma barra no topo com o botão **Atualizar**. Não precisa desinstalar nem baixar de novo.

## Envio direto

Em **Mais opções > Envio direto**, cole o link do webhook de cada canal, ou cole o código de configuração que alguém da equipe copiou. Os links ficam salvos só no seu computador.

## Chat do Claude

Se o PC tiver o Claude Code instalado e logado, aparece um campo no topo: você escreve o que fez e o Claude preenche os campos. Usa a conta de quem está no PC. Sem o Claude Code, o campo não aparece e o resto funciona igual.

## Lançar uma versão nova

1. Mude o número em `"version"` no `package.json` (ex.: `1.0.0` para `1.0.1`).
2. Faça o commit e o push pelo GitHub Desktop.
3. O GitHub gera o instalador e publica a versão sozinho (aba **Actions**, fluxo "Lançar versão").

## Rodar pelo código

```
npm install
npm start
```
