// Junta o que mudou aqui com o que mudou no outro aparelho, a partir da última versão que os dois conheciam.
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const keyed = (x) => Array.isArray(x) && x.every((i) => i && typeof i === 'object' && i.id)
const script = ['title', 'notes', 'blocks']

function lists(base = [], mine, theirs) {
  const was = new Map(base.map((x) => [x.id, x])),
    here = new Map(mine.map((x) => [x.id, x])),
    there = new Map(theirs.map((x) => [x.id, x]))
  const pick = (id) => {
    const a = here.get(id),
      b = there.get(id),
      o = was.get(id)
    if (a && b) return fields(o, a, b)
    const left = a || b
    // sumiu de um lado: só some mesmo se o outro lado não mexeu nele
    return o && same(o, left) ? null : left
  }
  // ordem de cá, com as novidades de lá na posição em que chegaram
  const ids = mine.map((x) => x.id)
  theirs.forEach((x, i) => here.has(x.id) || ids.splice(Math.min(i, ids.length), 0, x.id))
  return ids.map(pick).filter(Boolean)
}
function fields(base = {}, mine, theirs) {
  const out = {}
  for (const k of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const a = mine[k],
      b = theirs[k],
      o = base[k]
    if (same(a, b) || same(b, o)) out[k] = a
    else if (same(a, o)) out[k] = b
    else if (keyed(a) && keyed(b)) out[k] = lists(keyed(o) ? o : [], a, b)
    else out[k] = a
    if (out[k] === undefined) delete out[k]
  }
  return out
}
// O texto do roteiro é uma coisa só: se os dois lados mudaram, vale o daqui e o de lá fica no Histórico.
export function merge(base, mine, theirs, who = 'Outro aparelho', id = crypto.randomUUID()) {
  const text = (x) => script.map((k) => x?.[k])
  const out = fields(base, mine, theirs)
  let clash = false
  if ('blocks' in mine) {
    const a = text(mine),
      b = text(theirs),
      o = text(base)
    const from = same(a, o) ? theirs : mine
    for (const k of script) out[k] = from[k]
    clash = !same(a, b) && !same(a, o) && !same(b, o)
    if (clash)
      out.versions = [
        ...out.versions.slice(0, 1),
        { id, by: who, at: Date.now(), title: theirs.title, notes: theirs.notes, blocks: theirs.blocks },
        ...out.versions.slice(1),
      ]
  }
  return { data: out, clash }
}
