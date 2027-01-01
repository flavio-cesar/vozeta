// Regras de junção entre computador e celular, e o leitor de Markdown em Go contra o de JavaScript.
import assert from 'node:assert/strict'
import { merge } from '../src/merge.js'
const v = (id) => ({ id, by: 'Você', at: 1, title: 'A', notes: '', blocks: [] })
const base = { id: 'p', title: 'A', notes: '', blocks: [{ id: 'b', speech: 'oi' }], status: 'Gravar', date: '', versions: [v('v1')], takes: [{ id: 't1', name: 'Um', stars: 0, comments: [] }] }
const c = (x) => JSON.parse(JSON.stringify(x))
// cada lado mexe numa coisa: as duas valem
let a = c(base), b = c(base)
a.status = 'Revisar'; a.takes.unshift({ id: 't2', name: 'Dois', comments: [] }); b.date = '2027-01-02'; b.takes[0].comments.push({ id: 'c1', body: 'mais devagar' }); b.takes[0].stars = 4
let r = merge(base, a, b)
assert.equal(r.clash, false); assert.equal(r.data.status, 'Revisar'); assert.equal(r.data.date, '2027-01-02')
assert.deepEqual(r.data.takes.map((t) => t.id), ['t2', 't1']); assert.equal(r.data.takes[1].comments[0].body, 'mais devagar'); assert.equal(r.data.takes[1].stars, 4)
// texto mudado só de lá entra; mudado dos dois lados, fica o daqui e o de lá vai para o histórico
a = c(base); b = c(base); b.blocks[0].speech = 'novo'; b.title = 'B'
r = merge(base, a, b); assert.equal(r.data.title, 'B'); assert.equal(r.data.blocks[0].speech, 'novo'); assert.equal(r.clash, false)
a.blocks[0].speech = 'meu'
r = merge(base, a, b, 'Celular'); assert.equal(r.clash, true); assert.equal(r.data.title, 'A'); assert.equal(r.data.blocks[0].speech, 'meu')
assert.equal(r.data.versions[1].by, 'Celular'); assert.equal(r.data.versions[1].blocks[0].speech, 'novo'); assert.equal(r.data.versions[0].id, 'v1')
// tomada tirada de um lado e intocada no outro sai; se o outro mexeu, fica
a = c(base); a.takes = []; assert.equal(merge(base, a, c(base)).data.takes.length, 0)
b = c(base); b.takes[0].stars = 5; assert.equal(merge(base, a, b).data.takes[0].stars, 5)
// sem base em comum não se perde nada
a = c(base); a.takes = [{ id: 'x' }]; b = c(base); assert.deepEqual(new Set(merge(undefined, a, b).data.takes.map((t) => t.id)), new Set(['x', 't1']))
console.log('Junção entre aparelhos OK')
if (process.env.GO) {
  const { execFileSync } = await import('node:child_process'), { mkdirSync, writeFileSync } = await import('node:fs'), { parse } = await import('../src/script.js')
  const own = ['## 1 · Teste\n> [!note] calma\n> dois\n### Começo\n- **Sobre:** A\n- **Outro:** fica\n\nOi.\n\\# não é título\n### \nLivre\n\n## 2 · Dois\nFala.\n---\nlixo\n# Fora\n## 3 · Teste', '# Só um\r\nTexto\r\n### Fim\r\n- **Voz:** grave', 'x\n## 1 · A\n### T\n---\n### U\n']
  const clean = (x) => JSON.stringify(x.map(({ title, notes, blocks }) => ({ title, notes, blocks: blocks.map(({ title, speech, dir }) => ({ title, speech, dir: Object.entries(dir).sort() })) })))
  mkdirSync('tmp', { recursive: true })
  for (const s of own) { writeFileSync('tmp/par.md', s); const g = JSON.parse(execFileSync(process.env.GO, ['run', './interno/roteiro/comparar', '../tmp/par.md'], { cwd: 'pc' })); assert.equal(clean(g), clean(parse(s))) }
  console.log('Markdown igual em Go e JavaScript,', own.length, 'folhas')
}
