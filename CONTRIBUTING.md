# Contribuir

Erro, dúvida e ideia entram em **Issues**, em português ou inglês. Para mudança grande, abra a issue antes do código: evita trabalho perdido.

## Antes de mandar

```bash
bash pc/montar.sh                         # monta e testa o programa
npm test                                  # jornada no Chrome, com microfone falso
node tests/pc.mjs programa/Vozeta.exe     # duas telas no mesmo programa
node tests/alcance.mjs programa/Vozeta.exe # celular imitado, fora de alcance
```

Os testes usam pastas temporárias e as portas 4818, 4828, 4829, 4838 e 4839. Não tocam na sua pasta `Vozeta` nem no painel aberto.

## O que ajuda a entrar

- Um assunto por pedido, com o motivo e como você testou.
- Conserto vem com um teste que falhava antes.
- **Gravação não se perde.** Mudança que toca em gravar, guardar, enviar ou apagar precisa provar o que acontece se cair no meio.
- Dependência nova só quando não há jeito simples sem ela.
- Nada de voz, roteiro ou nome de gente de verdade nos exemplos e nas imagens.
- Texto de tela curto, em português do dia a dia.

`src/script.js` e `pc/interno/roteiro` leem o mesmo Markdown e precisam dar o mesmo resultado: mude os dois juntos. `pc/interno/ponte` é igual ao do [Aval](https://github.com/flavio-cesar/aval), e mudança no protocolo começa lá.

Ao contribuir, você aceita que o seu código saia sob a [AGPL-3.0](LICENSE).
