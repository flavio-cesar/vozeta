import { db } from './store'
import { copy, markdown, uid } from './script'
import { wav, original } from './audio'

// Cada exportação cria um diretório novo. Nomes do usuário nunca formam caminhos.
export async function exportFolder(root) {
  const data = copy(db)
  if (data.pending) throw Error('Finalize a gravação pendente antes de copiar.')
  const name = 'estudio-' + new Date().toISOString().slice(0, 10) + '-' + uid().slice(0, 8)
  const dir = await root.getDirectoryHandle(name, { create: true })
  async function put(folder, file, content) {
    const handle = await folder.getFileHandle(file, { create: true })
    const out = await handle.createWritable()
    await out.write(content)
    await out.close()
    const actual = await handle.getFile()
    if (actual.size !== new Blob([content]).size) throw Error('Cópia incompleta. Tente outra pasta.')
  }
  for (const p of data.projects) {
    const folder = await dir.getDirectoryHandle(p.id, { create: true })
    await put(folder, 'roteiro.md', markdown(p))
    for (const t of p.takes) {
      if (!t.demo) await put(folder, t.id + '.wav', wav(await original(t)))
    }
  }
  const assets = await dir.getDirectoryHandle('sons', { create: true })
  for (const a of data.assets) {
    if (a.demo) continue
    const file = await original(a)
    const extension = file.name?.match(/\.[a-zA-Z0-9]{1,6}$/)?.[0] || '.audio'
    a.file = a.id + extension
    await put(assets, a.file, file)
  }
  await put(dir, 'catalogo.json', JSON.stringify(data, null, 2))
  return name
}
