# Posso publicar?

Você fez um app conversando com a IA. Antes de mandar o link para o mundo, rode isto. Ele procura três coisas que costumam passar batido:

- **Senha exposta:** chave escrita no código, arquivo de senhas guardado junto, segredo que vai parar no navegador.
- **Botão que não funciona:** botão que não faz nada, link que não leva a lugar nenhum.
- **Dado sem proteção:** banco do Firebase ou do Supabase aberto para qualquer pessoa.

A resposta é curta: **pode**, **quase** ou **ainda não**, com o arquivo, a linha e o conserto.

## Usar

Precisa do [Node](https://nodejs.org) 20 ou mais novo. Na pasta do seu projeto:

```bash
npx github:renanlocatizfernandes/posso-publicar
```

Roda no seu computador, não manda nada para a internet e não muda nenhum arquivo.

### Dentro do Claude Code

Aqui a IA também segue os botões até o fim e ajuda a corrigir.

```bash
claude plugin marketplace add renanlocatizfernandes/posso-publicar
claude plugin install posso-publicar@renan-posso-publicar
```

Depois, digite `/posso-publicar:conferir`. Neste modo os arquivos lidos passam pelo Claude, na sua conta.

## O selo

```bash
npx github:renanlocatizfernandes/posso-publicar --selo selo.svg
```

O selo mostra o resultado e a data. Ele diz que a conferência não achou nada naquele dia. Não é certificado de segurança.

## Alarme falso

Escreva `posso-publicar: ignorar` num comentário na mesma linha ou na linha de cima. O relatório conta quantos foram ignorados.

## O que ele não faz

- Não olha o histórico do Git. Senha que já foi guardada um dia continua lá.
- Não abre o app nem clica em nada.
- Não substitui uma revisão de segurança, ainda mais se houver dinheiro ou dado sensível.

## Mexer no projeto

`npm test` roda os testes. As regras ficam em `skills/conferir/scripts/regras.mjs`. Regra nova vem com um teste que acha o problema e outro que não dá alarme falso.

Feito por [Renan Locatiz Fernandes](https://github.com/renanlocatizfernandes), com ajuda de IA.

Licença [MIT](LICENSE): pode usar, copiar e mudar.

**In English:** a zero-dependency pre-publish check for vibe-coded apps: leaked secrets, dead buttons and open databases. Output in Portuguese.
