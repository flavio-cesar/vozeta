export const directions = ['Sobre', 'Voz', 'Não esquece', 'Sua opinião']
export const uid = () => crypto.randomUUID()
export const copy = (x) => JSON.parse(JSON.stringify(x))
export function block(title = '', speech = '', hints = []) {
  return {
    id: uid(),
    title,
    speech,
    dir: Object.fromEntries(directions.map((k, i) => [k, hints[i] || ''])),
  }
}
export function parse(source) {
  const input = source.replace(/\r/g, '').split(/^# Fora/m)[0]
  const parts = input.split(/^## (?=\d+ · )/m).slice(1)
  if (!parts.length && /^# .+/m.test(input)) parts.push(input.slice(input.search(/^# /m) + 2))
  return parts
    .map((part) => {
      const [head, ...rest] = part.split('\n'),
        title = head.replace(/^\d+ · /, '').trim()
      const [intro, ...topics] = rest
        .join('\n')
        .split(/^(?:---|# .*)$/m)[0]
        .split(/^###(?: |(?=$))/m)
      const notes = [],
        blocks = []
      function read(t, text) {
        const b = block(t),
          lines = []
        for (const line of text.split('\n')) {
          const m = line.trim().match(/^- \*\*(.+?):\*\*\s*(.*)$/)
          if (m && directions.includes(m[1])) b.dir[m[1]] = m[2]
          else if (line.startsWith('>')) notes.push(line.replace(/^>\s*(?:\[!\w+\]\s*)?/, ''))
          else lines.push(line.replace(/^\\(?=[>#\\-])/, ''))
        }
        b.speech = lines.join('\n').trim()
        return b
      }
      const start = read(title, intro)
      if (start.speech || !topics.length || Object.values(start.dir).some(Boolean)) blocks.push(start)
      for (const topic of topics) {
        const [t, ...text] = topic.split('\n')
        blocks.push(read(t.trim(), text.join('\n')))
      }
      return { title, blocks, notes: notes.join('\n') }
    })
    .filter((x) => x.title)
}
export function markdown(p) {
  return (
    [
      '## 1 · ' + p.title,
      p.notes
        ?.split('\n')
        .filter(Boolean)
        .map((n) => '> [!note] ' + n)
        .join('\n'),
      ...p.blocks.map((b) =>
        [
          '### ' + b.title,
          ...directions.filter((k) => b.dir[k]).map((k) => '- **' + k + ':** ' + b.dir[k]),
          '',
          b.speech.replace(/^(?=[>#\\-])/gm, '\\'),
        ]
          .join('\n')
          .trimEnd(),
      ),
    ]
      .filter(Boolean)
      .join('\n\n') + '\n'
  )
}
export const scriptOf = (p) => copy({ title: p.title, notes: p.notes, blocks: p.blocks })
export const words = (p) => p.blocks.flatMap((b) => b.speech.trim().split(/\s+/).filter(Boolean))
export const estimate = (p) => Math.ceil(words(p).length / 2.5)
export const time = (n = 0) =>
  String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(Math.floor(n % 60)).padStart(2, '0')
export const size = (n) => (n > 1073741824 ? (n / 1073741824).toFixed(1).replace('.', ',') + ' GB' : n > 1048576 ? (n / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.ceil(n / 1024) + ' KB')
export function day(offset = 0) {
  const d = new Date()
  d.setDate(d.getDate() + offset)
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-')
}
export function dateText(date) {
  if (!date) return 'Sem data'
  return date === day()
    ? 'Hoje'
    : date === day(1)
      ? 'Amanhã'
      : new Date(date + 'T12:00')
          .toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' })
          .replace('.', '')
}
export const stamp = (n) => new Date(n).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })
