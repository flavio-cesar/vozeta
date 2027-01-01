# Segurança

Achou uma falha? Use **Report a vulnerability**, na aba Security deste repositório. Não abra relato público antes do conserto.

Conte o que dá para fazer com a falha, os passos e a versão, que aparece em `programa/Vozeta -h`. Não mande gravação nem roteiro de verdade. O projeto é mantido por uma pessoa, então a resposta pode levar alguns dias. Só a versão mais nova recebe conserto.

**In English:** please report vulnerabilities privately through the Security tab. English is fine.

## O que conta como falha

- Site, outro computador da rede ou celular não ligado conseguir ler ou mudar roteiros e gravações.
- Celular desligado em **Conexões** continuar com acesso.
- A ponte, ou alguém no caminho, conseguir abrir o que passa.
- Um arquivo posto em `Entrada` ou mandado pelo celular gravar fora da pasta `Vozeta`.

## O que já se sabe

- Qualquer pessoa ou programa no mesmo computador chega ao painel aberto, sem senha.
- Os arquivos ficam na pasta sem cifra. Quem copia a pasta lê tudo.
- O que você exclui de vez continua em `.sistema/apagados` até você apagar essa pasta.
