import { ref, shallowRef, onBeforeUnmount } from 'vue'
import {
  db,
  busy,
  persist,
  pendingAudio,
  replaceDraft,
  setAside,
  chunk,
  discard,
  diskError,
  checkpoint,
  trashed,
} from './store'
import { uid, size } from './script'
import { openInput } from './input'
export function useCapture(p) {
  const mode = ref('idle'),
    elapsed = ref(0),
    warning = ref(''),
    meter = ref(Array(64).fill(0)),
    level = ref(''),
    audio = shallowRef(),
    patching = ref(false)
  let input,
    clipped = 0,
    testing,
    seq = 0,
    frames = 0,
    queue,
    failed = false,
    broken = false, // parou sem a pessoa mandar
    patch,
    patchStart,
    patchEnd
  function close() {
    input?.stop()
    input = null
    level.value = ''
  }
  function show(samples) {
    let peak = 0
    for (let x of samples) peak = Math.max(peak, Math.abs(x) / 32768)
    meter.value = [
      ...meter.value.slice(8),
      ...Array.from({ length: 8 }, (_, i) => {
        let v = 0
        for (let j = Math.floor((i * samples.length) / 8); j < ((i + 1) * samples.length) / 8; j++)
          v = Math.max(v, Math.abs(samples[j]) || 0)
        return Math.min(100, v / 240)
      }),
    ]
    level.value =
      peak > 0.97 || performance.now() - clipped < 3000
        ? 'Estourou'
        : peak < 0.002
          ? 'Sem som'
          : peak < 0.05
            ? 'Muito baixo'
            : 'Volume bom'
  }
  // ago: há quantos segundos o som se perdeu
  function lost(ms, ago = 0.2) {
    if (['idle', 'preview'].includes(mode.value)) return
    const taking = ['record', 'pause', 'saving'].includes(mode.value)
    warning.value =
      taking
        ? 'O computador engasgou e perdeu som agora. Repita essa frase.'
        : 'O computador está perdendo som. Feche programas antes de gravar.'
    // fica marcado na tomada para a revisão. Vai no começo para não encerrar um recado de voz em andamento
    if (taking && !patching.value)
      db.pending?.comments.unshift({
        id: uid(),
        at: Math.max(0, elapsed.value - ago),
        body: 'O computador perdeu som aqui. Confira ou regrave.',
        by: 'Gravador',
      })
  }
  function interrupted() {
    if (!['record', 'pause', 'test'].includes(mode.value)) return
    warning.value = patching.value
      ? 'Gravação interrompida. A anterior continua inteira, e o trecho novo foi para a Lixeira.'
      : 'Gravação interrompida. Confira o trecho recuperado.'
    broken = true
    finish()
  }
  async function start(test = false, replace = null) {
    if (busy.value || (db.pending && !replace)) {
      warning.value = 'Recupere a tomada pendente antes de gravar.'
      return
    }
    warning.value = ''
    mode.value = 'asking'
    busy.value = true
    failed = broken = false
    testing = test
    patching.value = !!replace
    patch = []
    if (replace) {
      patchStart = replace.start
      patchEnd = replace.end
    }
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw Error('Use o endereço local seguro no Chrome.')
      let id
      input = await openInput({
        onBlock(data) {
          if (failed) return
          show(data)
          if (test) return
          frames += data.length
          elapsed.value = frames / input.rate
          if (replace) {
            patch.push(data)
            return
          }
          const n = seq++
          queue = queue
            .then(async () => {
              if (failed) return
              await chunk(id, n, data)
              // A sequência confirmada fica nas chaves do IndexedDB, sem regravar o catálogo a cada bloco.
            })
            .catch(() => {
              failed = true
              diskError()
              interrupted()
              warning.value =
                'Sem espaço. O que já estava gravado continua aqui.' +
                (trashed.value ? ' A Lixeira ocupa ' + size(trashed.value) + '.' : '')
            })
        },
        onLost: lost,
        onClip: () => (clipped = performance.now()),
        onBroken: interrupted,
      })
      if (!test && !replace) {
        checkpoint(p)
        db.pending = { id: uid(), project: p.id, rate: input.rate, count: 0, comments: [] }
        await persist()
      }
      frames = 0
      elapsed.value = 0
      queue = Promise.resolve()
      seq = 0
      id = db.pending?.id
      mode.value = test ? 'test' : 'record'
      input.resume()
    } catch (e) {
      close()
      busy.value = false
      mode.value = replace ? 'preview' : 'idle'
      warning.value =
        {
          NotAllowedError: 'Permissão negada. Libere o microfone nas configurações do site.',
          NotFoundError: 'Nenhum microfone encontrado. Conecte um e tente de novo.',
          NotReadableError: 'O microfone está ocupado ou indisponível.',
          QuotaExceededError: 'Sem espaço para gravar.',
        }[e.name] || e.message
      if (!replace && db.pending && !db.pending.count) db.pending = null
    }
  }
  function pause() {
    mode.value = mode.value === 'pause' ? 'record' : 'pause'
    mode.value === 'pause' ? input.pause() : input.resume()
  }
  async function finish() {
    if (testing) {
      close()
      mode.value = 'idle'
      busy.value = false
      return
    }
    if (!input || mode.value === 'saving') return
    mode.value = 'saving'
    const { rate } = input
    await input.stop()
    input = null
    await queue
    close()
    if (patching.value) {
      const base = audio.value,
        from = Math.round(patchStart * base.rate),
        to = Math.round(patchEnd * base.rate)
      if (broken) {
        // interrompida no meio: trocar pelo pedaço novo perderia o que já estava bom
        const pcm = new Int16Array(frames)
        patch.reduce((n, a) => (pcm.set(a, n), n + a.length), 0)
        if (frames >= rate)
          await setAside(p, { pcm, rate }, 'Trecho interrompido').catch(
            () => (warning.value = 'Gravação interrompida. A anterior continua inteira. O trecho novo não coube na Lixeira.'),
          )
        else warning.value = 'Gravação interrompida. A anterior continua inteira.'
      } else if (patch.length && rate === base.rate) {
        const pcm = new Int16Array(base.pcm.length - (to - from) + frames)
        pcm.set(base.pcm.subarray(0, from))
        let n = from
        for (const a of patch) {
          pcm.set(a, n)
          n += a.length
        }
        pcm.set(base.pcm.subarray(to), n)
        try {
          await setAside(p, { pcm: base.pcm, rate }, 'Antes de regravar', db.pending.comments)
          await replaceDraft(pcm, patchStart, patchEnd, (frames - (to - from)) / rate)
          audio.value = { pcm, rate }
        } catch {
          warning.value = 'Sem espaço para substituir. A gravação anterior foi mantida, e o trecho novo se perdeu.'
        }
      } else warning.value = 'Trecho vazio ou taxa diferente. O áudio anterior foi mantido.'
      patching.value = false
      mode.value = 'preview'
      busy.value = false
    } else await recover()
  }
  async function recover() {
    try {
      mode.value = 'saving'
      audio.value = await pendingAudio(db.pending)
      if (!audio.value.pcm.length) {
        await discard()
        mode.value = 'idle'
        warning.value = 'Não há áudio para revisar. Tente outra vez.'
      } else mode.value = 'preview'
    } catch (e) {
      mode.value = 'idle'
      warning.value = e.message
    } finally {
      busy.value = false
    }
  }
  onBeforeUnmount(close)
  return { mode, elapsed, warning, meter, level, audio, patching, start, pause, finish, recover }
}
