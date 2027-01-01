# Vozeta

**Escreva o roteiro, leia no teleprompter e grave a sua voz**, no computador ou no celular. Depois apare, ouça, anote e aprove. Um agente de IA pode mandar roteiros e ler o resultado, porque tudo fica numa pasta comum do seu computador.

![Tela inicial com a próxima gravação e a lista de roteiros](docs/telas/computador.png)

*Tela com dados inventados.*

> **In English:** Vozeta is a local, self-hosted script editor, teleprompter and voice recorder for the desktop and Android. Scripts are plain Markdown and recordings are plain WAV files in a normal folder, so AI agents can send scripts and read the results without an API. The phone records offline and syncs to your computer over an encrypted, pinned connection. No account, no cloud. The interface and the docs are in Brazilian Portuguese. AGPL-3.0.

## O que é

- **Roteiro em Markdown**, por tópicos, com a direção de voz separada da fala.
- **Leitor** com rolagem, espelho e gravação na mesma tela.
- **Gravação que sobrevive a queda.** O que já foi gravado em bloco volta quando você abre de novo.
- **Descartar tem volta.** A gravação vai para a Lixeira e só some quando você exclui de vez. A exceção é o toque sem querer: menos de 1 segundo é apagado na hora.
- **Celular que funciona sozinho** e manda a gravação quando encontra o computador.
- **Uma pasta sua**, com arquivos que abrem em qualquer programa.

## O que não é

- **Não grava vídeo.** Só voz.
- **Não é editor de áudio completo.** Apara e posiciona sons para ouvir junto. O tratamento de voz e a montagem são prévia de escuta: não exportam o arquivo final.
- **Não transcreve** nem gera voz.
- **Não tem senha no computador.** Com o painel aberto, qualquer pessoa ou programa desse computador chega nele.
- **Não faz cópia de segurança sozinho.** Copie a pasta, principalmente se o material for único.
- Não há aplicativo para iPhone, e a tela só existe em português.

## Instalar

**Windows, pronto para usar:** baixe `vozeta-0.1.5-windows.zip` em [Releases](https://github.com/flavio-cesar/vozeta/releases/latest), extraia tudo e abra `Abrir Painel.bat`. Não precisa instalar mais nada. O programa não tem assinatura digital paga, então o Windows pode avisar que não conhece quem fez: toque em **Mais informações** e em **Executar assim mesmo**.

Para conferir se o arquivo chegou igual ao publicado, compare `Get-FileHash vozeta-0.1.5-windows.zip`, no PowerShell, com a linha dele em `SOMAS.txt`.

O painel aparece em [127.0.0.1:4817](http://127.0.0.1:4817), com roteiros de exemplo que saem em **Conexões**, **Tirar os exemplos**.

### Montar você mesmo

Precisa de [Go 1.27](https://go.dev/dl/), [Node 24](https://nodejs.org) e [Git](https://git-scm.com/downloads). No Windows, rode no **Git Bash**, que vem com o Git. A primeira montagem leva alguns minutos e baixa as dependências.

```bash
bash pc/montar.sh
```

O programa sai em `programa/`. No Windows, abra `Abrir Painel.bat`. Nos outros, `programa/Vozeta`.

Só quer ver? Com o Node, `npm start` abre a página sem pasta e sem celular, e guarda tudo no navegador. Não use os dois jeitos ao mesmo tempo, porque a porta é a mesma. O que você criar assim fica no navegador e passa para a pasta quando abrir o programa.

**Ligar com o Windows:** ponha um atalho de `iniciar-vozeta.vbs` na pasta de inicialização (`Win+R`, `shell:startup`). Ele abre sem janela e volta se cair.

## Onde fica cada coisa

Na pasta `Vozeta`, dentro da sua pasta de usuário:

| Pasta | O que tem |
|---|---|
| `Entrada` | Um `.md` posto aqui vira roteiro em alguns segundos |
| `Roteiros/<título>` | `roteiro.md`, `estado.json` e as gravações em WAV |
| `Sons` | Músicas e efeitos que você importou |
| `.sistema` | O estado do programa. Não mexa, a não ser em `apagados` |

`roteiro.md` e `estado.json` são cópias para leitura: mudar esses arquivos não muda o painel. O `estado.json` traz a etapa, o corte, as estrelas, os recados e as decisões.

O que você exclui de vez sai do painel, e o áudio que já estava na pasta vai para `.sistema/apagados`. Para liberar o espaço, apague essa pasta.

O formato do roteiro, e como um agente usa, estão em [docs/AGENTES.md](docs/AGENTES.md).

## Celular

O aplicativo é para Android 10 ou mais novo. Baixe `vozeta-0.1.5.apk` em [Releases](https://github.com/flavio-cesar/vozeta/releases/latest), abra no celular e permita a instalação por fora da loja. Ele não está na Play Store.

Prefere montar o seu? `bash celular/montar.sh` faz isso, com o SDK do Android (platforms/android-36 e build-tools/35.0.0) e JDK 17. Guarde a chave de assinatura (`ASSINATURA`) e aumente `VERSAO` a cada entrega, ou o próximo APK não atualiza o anterior. Um APK montado por você não atualiza o daqui, e vice-versa, porque a assinatura é outra.

1. No computador, abra **Conexões** e toque em **Ligar um celular**.
2. No celular, abra **Mais**, **Conexões** e leia o QR Code. Ou copie o link, mande para o celular e toque em **Colar o link**.

O link vale 10 minutos e liga um aparelho só. `programa/Vozeta ligar` mostra um que vale 48 horas, para quem está longe. Mande esse link só para a pessoa certa: quem abrir primeiro entra.

Os dois precisam estar na mesma rede. No Windows, abra `Liberar Celular.bat` para liberar o celular no firewall. Ele libera só endereços de rede local, o que inclui a de um café enquanto você estiver nela. Mesmo assim, só entra celular que você ligou.

Se o mesmo texto mudar nos dois lados, um fica na tela e o outro vai para o **Histórico**. Desinstalar o aplicativo apaga o que ainda não foi enviado.

### Fora de casa

Aqui entra a **ponte**: um programa pequeno, num servidor seu, que o computador e o celular alcançam de qualquer internet. Ela só repassa bytes cifrados e não consegue abrir roteiro nem áudio. Sem servidor, pule esta parte: tudo o mais funciona em casa.

A ponte não está neste repositório. Ela é o programa `ponte` do [Aval](https://github.com/flavio-cesar/aval), outro projeto meu, e a mesma serve aos dois. Monte e ligue por lá, e depois volte aqui.

`programa/Vozeta ponte` mostra a chave pública para pôr na lista dela; `programa/Vozeta ponte SERVIDOR:PORTA` liga e `programa/Vozeta ponte desligar` volta atrás. Cadastre a chave antes de ligar, ou a ponte barra a sua rede por 15 minutos.

## Quem consegue abrir

| De onde | O que acontece |
|---|---|
| Outro computador da rede | Não abre o painel: ele só atende em `127.0.0.1` |
| Outra pessoa ou outro programa no mesmo computador | Abre, sem senha, mesmo em outra conta do Windows |
| Site aberto no seu navegador | Não consegue ler nem mudar nada: o painel recusa pedido de fora |
| Celular sem convite | A porta 4819 está fechada, ou recusa se você já ligou um celular |
| Celular ligado por você | Lê e muda todos os roteiros e gravações, sem senha |

**Perdeu o celular?** Em **Conexões**, toque em **Desligar** ao lado dele: ele perde o acesso na hora, mas o que já baixou continua lá.

Nunca ponha a porta 4817 num servidor, túnel ou proxy: não há senha para segurar quem chegar. Achou uma falha? Use **Report a vulnerability**, na aba Security, em vez de um relato público.

## O que depende do quê

| Parte | Precisa de |
|---|---|
| Painel no computador | Windows é o único testado em uso. Linux e macOS compilam, falta teste |
| Copiar para uma pasta, pelo navegador | Chrome ou Edge no computador |
| Atalhos `.bat`, `.vbs` e firewall | Só Windows |
| Celular | Android 10 ou mais novo, na mesma rede ou com ponte |

Nada exige programa pago, conta ou internet depois de montado, a não ser o celular fora de casa.

## Testar

Com o Chrome instalado, `npm test` percorre a jornada em perfis temporários, com microfone falso, na porta 4818. Depois de montar, `cd pc && go test ./...` prova o programa e a ligação. O que já foi provado e o que falta está em [docs/TESTES.md](docs/TESTES.md).

## Licença

[AGPL-3.0](LICENSE): pode usar, mudar e distribuir de graça, até em empresa. Quem distribuir uma versão mudada, ou oferecer essa versão pela rede, precisa abrir o código dela. Os seus roteiros e gravações são seus. As peças de terceiros estão em [docs/LICENCAS.md](docs/LICENCAS.md).
