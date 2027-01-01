# O que foi testado

Em Windows 11, com Chrome 156 sem janela, microfone falso, pastas temporárias e o aplicativo num Android 15 simulado, entre 22/12/2026 e 01/01/2027.

| O quê | Resultado |
|---|---|
| Jornada em tela de computador e de celular | Criar, editar, gravar, pausar, aparar, ouvir, comentar, aprovar, excluir e restaurar |
| Aba fechada à força durante a gravação | Os blocos já confirmados voltaram inteiros, conferidos por SHA-256 |
| Falta de espaço, microfone negado ou desconectado, segunda aba | O painel avisa e mantém o que já estava gravado |
| Gravação de 36 s de tom puro | Sem buraco nem salto |
| Som perdido de propósito, 30 ms | O painel avisa uma vez e marca o ponto |
| Descartar | Vai para a Lixeira com o áudio inteiro, e Desfazer devolve. Com o armazenamento cheio, nada se perde |
| Regravar um trecho | A gravação de antes vai para a Lixeira. Interrompida no meio, nada é trocado |
| Celular fora de alcance | Excluir de vez avisa quando o áudio só existe nele |
| Pasta do computador restaurada de uma cópia antiga | O que é mais novo no celular fica, e sobe de novo. Se o computador já tiver trabalhado muito na cópia antiga, pode ir para a Lixeira |
| Falha no meio de mudar o título | Os áudios continuam com dono, mesmo depois de reabrir |
| `estado.json` | Acompanha texto, áudio, recado, descarte e exclusão. Arquivo preso por outro programa não segura a gravação |
| Ligação do celular | Link, código digitado e QR Code. Link errado, usado ou vencido é recusado |
| Troca nos dois sentidos | Roteiro chega em cerca de 1 s. Mudança nos dois lados não se perde |
| Pela ponte | Áudio de 17 MB com queda no meio, retomado do ponto certo e com SHA-256 igual |

## Falta provar

- Uso em Linux e macOS.
- O aviso de perda de som com um microfone de verdade engasgando.
- O descarte, a Lixeira e a regravação no aplicativo de Android. Foram provados na mesma tela, no navegador, com o aplicativo imitado.
- Uma queda enquanto se regrava um trecho: a gravação de antes fica, mas o trecho novo só é guardado ao finalizar.
- Gravações longas, queda de energia e disco realmente cheio.
- Envio por 4G com a tela apagada.
- Contraste em todos os estados da tela e leitor de tela.

## O que o aviso de perda de som não pega

- Perda nos últimos 0,2 s antes de pausar ou parar, ou em trecho com menos de 0,4 s.
- No celular, pela conta, perda menor que cerca de 0,1 s.
- Navegador sem `MediaStreamTrackProcessor`: ali o painel grava, mas não avisa.

## O alarme falso de perda de som

Até a 0.1.4, `npm test` falhava às vezes: o painel avisava perda de som sem haver buraco. Eram duas coisas.

- **No teste:** com o computador cheio, o microfone falso do Chrome se atrasa e pula a própria hora, mas não pula o som. Para o painel isso é igual a som perdido. Agora o teste acerta a hora pelo som entregue.
- **No painel:** um engasgo de 200 ms ou mais, sem perda, também avisava. Agora o painel espera um segundo para ver se o atraso some.

## Rodar

`npm test` faz a jornada, a queda, o descarte e as falhas. `cd pc && go test ./...` prova o programa e a ligação. `npm run telas` fotografa as telas em `tmp/telas`. `node tests/pc.mjs programa/Vozeta.exe` prova duas telas no mesmo programa.

`node tests/longa.mjs 3` faz três gravações seguidas com a hora do microfone falso como ela vem. Só vale com o computador livre.
