# Para o agente

O Vozeta não tem MCP nem chave: a conversa é pela pasta `Vozeta`, na pasta de usuário. O painel precisa estar aberto.

## Mandar um roteiro

`programa/Vozeta enviar roteiro.md`, ou grave o arquivo em `Vozeta/Entrada`. Em alguns segundos ele aparece no painel como **Gravar**. O arquivo vai para `Entrada/Já entrou`, ou para `Entrada/Não entendi` se o formato estiver errado.

```markdown
## 1 · Onde o silêncio mora
> [!note] Tom de conversa, sem pressa.

### O primeiro silêncio
- **Sobre:** a chegada à torre
- **Voz:** baixa, como quem conta um segredo
- **Não esquece:** pausa depois da pergunta
- **Sua opinião:** que som você ouviu primeiro?

Quando foi a última vez que você ficou em silêncio de verdade?

### De volta para casa
Na volta, a rua continuava a mesma.
```

- Cada `## 1 · Título` é um roteiro, e o arquivo pode ter vários. Para um só, `# Título` também serve.
- `###` abre um tópico. As quatro direções são opcionais e aparecem separadas da fala.
- Tudo depois de `# Fora` é ignorado.
- Cada envio cria um roteiro **novo**. Mandar de novo não atualiza o anterior.

## Ler o que voltou

| O que | Onde |
|---|---|
| Texto como está agora | `Roteiros/<título> (<id>)/roteiro.md` |
| Gravações | Na mesma pasta, em WAV, inteiras: o corte não está aplicado |
| Etapa, corte, estrelas, recados e decisões | `Roteiros/<título> (<id>)/estado.json` |

```json
{
  "formato": 1,
  "id": "0b6f…",
  "titulo": "Onde o silêncio mora",
  "etapa": "Aprovado",
  "lugar": "painel",
  "escolhida": "9c41…",
  "gravacoes": [
    {
      "id": "9c41…",
      "nome": "Tomada 02",
      "arquivo": "Tomada 02 (9c41d2aa).wav",
      "gravada": "2027-01-02T10:15:00-03:00",
      "duracao": 42.5,
      "corte": { "inicio": 0.8, "fim": 41.2 },
      "estrelas": 4,
      "favorita": true,
      "recados": [{ "em": 12.3, "de": "Você", "texto": "Mais devagar aqui" }],
      "decisoes": [
        { "decisao": "Aprovado", "quando": "2027-01-02T10:20:00-03:00", "estrelas": 4, "opiniao": "É esta", "corte": { "inicio": 0.8, "fim": 41.2 } }
      ]
    }
  ],
  "descartadas": []
}
```

- `etapa`: `Escrever`, `Gravar`, `Revisar` ou `Aprovado`. `lugar`: `painel`, `arquivo` ou `lixeira`.
- `escolhida`: a gravação da última decisão. Olhe a primeira de `decisoes` dela para saber se foi `Aprovado`, `Mudança solicitada` ou `Recusado`.
- `corte`, `em` e `duracao` são segundos, contados do começo do arquivo.
- `em` nulo é recado sobre a gravação toda. Recado de `Gravador` marca onde o computador perdeu som.
- `arquivo` vazio: a gravação existe, mas o áudio ainda não chegou do celular.
- `descartadas`: o que a pessoa pôs na Lixeira. Só use se ela pedir de volta.
- Campo novo pode aparecer. Se algum mudar de sentido, `formato` sobe.

O arquivo é trocado inteiro a cada mudança, então nunca aparece pela metade. Ele vem do painel: escrever nele não muda nada.

## Não faça

- Não escreva em `Roteiros` nem em `.sistema`: o painel não relê esses arquivos, e a próxima gravação passa por cima.
- Não marque como aprovado. Quem aprova é a pessoa, na tela.
