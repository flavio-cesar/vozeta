import { block, day, uid, scriptOf } from './script'
export function project(data = {}) {
  return {
    id: uid(),
    title: '',
    status: 'Escrever',
    date: '',
    notes: '',
    blocks: [block()],
    versions: [],
    takes: [],
    cover: 1 + Math.floor(Math.random() * 6),
    folder: '',
    ...data,
  }
}
export function snapshot(p, by = 'Você') {
  return { id: uid(), by, at: Date.now(), ...scriptOf(p) }
}
export function take(name, duration, bytes, id = uid()) {
  return {
    id,
    name,
    duration,
    bytes,
    start: 0,
    end: duration,
    stars: 0,
    fav: false,
    comments: [],
    clips: [],
    voice: 'Original',
    gain: 90,
    decisions: [],
    date: Date.now(),
    draft: false,
  }
}
export const examples = [
  'Onde o silêncio mora',
  'A cidade depois das dez',
  'O que o mar devolve',
  'Um céu para chamar de nosso',
  'Café antes do sol',
  'Por dentro da floresta',
  'O tempo de uma fotografia',
  'Notas de uma viagem',
]
export function demo() {
  const topics = [
    block(
      'O primeiro silêncio',
      'Quando foi a última vez que você ficou em silêncio de verdade?\n\nEu achei que sabia a resposta. Até passar uma noite sozinho, numa torre de observação, no alto da serra.',
      [
        'A chegada à torre',
        'Baixa, como quem conta um segredo.',
        'Pausa depois da pergunta.',
        'Que som você ouviu primeiro?',
      ],
    ),
    block(
      'Sons que passam despercebidos',
      'Lá em cima, a estrada desaparece atrás das árvores. A cidade vira um punhado de luzes. E sobra um som que eu nunca tinha ouvido antes.\n\nEra o vento batendo de leve nos cabos de aço da torre. Uma nota só, que mudava de altura a cada rajada.',
      ['Descrever a paisagem', 'Acelere aos poucos.'],
    ),
    block(
      'Uma pequena experiência',
      'Fecha os olhos por cinco segundos. Qual é o ruído mais distante que você consegue ouvir daqui?',
      ['Trazer a pessoa para a cena', 'Deixe cinco segundos de respiro.'],
    ),
    block(
      'De volta pra casa',
      'Na volta, a rua continuava a mesma. Mas entre um carro e outro, ouvi um passarinho que devia morar ali havia anos.',
      ['Voltar ao cotidiano', 'Termine sorrindo.'],
    ),
  ]
  const data = [
    ['Onde o silêncio mora', 'Gravar', 0, 0, ''],
    [
      'A cidade depois das dez',
      'Revisar',
      0,
      1,
      'Quando as lojas fecham, começa outro expediente. A rua fica por conta dos padeiros, dos porteiros e de quem espera o primeiro ônibus.',
    ],
    [
      'O que o mar devolve',
      'Escrever',
      1,
      2,
      'Uma garrafa, uma caneta e dois sapatos do mesmo pé. Tudo isso apareceu na praia numa única manhã.',
    ],
    [
      'Um céu para chamar de nosso',
      'Gravar',
      2,
      3,
      'Toda sexta, o pessoal do bairro leva uma luneta até a praça. Hoje é a primeira vez que o céu abriu em três semanas.',
    ],
    [
      'Café antes do sol',
      'Revisar',
      3,
      4,
      'Por aqui, o dia começa com uma panela de água e o rangido de um moinho antigo.',
    ],
    [
      'Por dentro da floresta',
      'Escrever',
      5,
      5,
      'A trilha começa nos fundos da escola. A professora abre o portão e as crianças já sabem o caminho.',
    ],
    [
      'O tempo de uma fotografia',
      'Aprovado',
      -1,
      6,
      'Entre o clique e a imagem pronta, o fotógrafo aprendeu a esperar.',
    ],
    ['Notas de uma viagem', 'Escrever', null, 2, ''],
  ]
  const projects = data.map(([title, status, d, cover, speech], i) => {
    const p = project({
      title,
      status,
      date: d === null ? '' : day(d),
      cover,
      blocks: i
        ? [
            block('Abertura', speech, ['Apresentar a cena', 'Em tom de conversa.']),
            block('História'),
            block('Fechamento'),
          ]
        : topics,
    })
    p.versions = [
      { ...snapshot(p, 'Agente'), at: Date.now() - 3600000 },
      { ...snapshot(p), title: title + ' (rascunho)', at: Date.now() - 86400000 },
    ]
    if (['Aprovado', 'Revisar'].includes(status)) {
      const t = take('Tomada 01', 12, 0)
      Object.assign(t, {
        demo: 1 + (i % 2),
        stars: 4,
        fav: true,
        script: scriptOf(p),
        scriptVersion: p.versions[0].id,
        clips: [
          { id: uid(), asset: 'motivo', at: 0, gain: 26 },
          { id: uid(), asset: 'sino', at: 4.5, gain: 64 },
        ],
        comments: [{ id: uid(), at: 3, body: 'Deixar a música entrar mais devagar.', by: 'Agente' }],
      })
      p.takes = [t]
    }
    return p
  })
  return {
    projects,
    assets: [
      ['motivo', 'Piano ao entardecer', 'Música', 12],
      ['sino', 'Sino de vidro', 'Efeito', 1.8],
      ['sopro', 'Passagem suave', 'Efeito', 1.2],
      ['orbita', 'Órbita lenta', 'Música', 12],
    ].map(([id, name, kind, duration]) => ({
      id,
      name,
      kind,
      duration,
      demo: id,
      bytes: 0,
      origin: 'Síntese local',
      license: 'CC0',
      fav: id === 'sino',
    })),
  }
}
