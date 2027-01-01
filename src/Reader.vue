<script setup>
import { ref, watch, onMounted, onBeforeUnmount, computed } from 'vue';
import { go, back } from './nav';
import { db, busy, projectOf, discard, shelve, unshelve, room, saveTake, checkpoint, notify, diskError } from './store';
import { useCapture } from './capture';
import { listMics, chosenMic, chooseMic } from './input';
import { time, uid, size } from './script';
import { download } from './native';
import { wav } from './audio';
import Player from './Player.vue';
import Trim from './Trim.vue';
const { p } = defineProps({ p: Object });
const { mode, elapsed, warning, meter, level, audio, patching, start, pause, finish, recover } =
  useCapture(p);
const nextName = () => 'Tomada ' + String(p.takes.length + 1).padStart(2, '0');
const name = ref(nextName()),
  trim = ref({ start: 0, end: 0 }),
  player = ref(),
  mics = ref([]),
  mic = ref(chosenMic());
const running = ref(false),
  // fala: só o que ele diz; guia: com título e direção; topicos: sem a fala
  view = ref(localStorage.getItem('vista-leitor') || 'fala'),
  flip = ref(false),
  edit = ref(false),
  settings = ref(false),
  speed = ref(32),
  font = ref(innerWidth < 600 ? 25 : 36),
  scroller = ref(),
  index = ref(0),
  sure = ref(false),
  full = ref(false), // não coube nem na Lixeira: resta salvar, baixar ou apagar de vez
  saving = ref(false);
let frame,
  last,
  position,
  comment = null;
async function showMics() {
  const all = await listMics().catch(() => []);
  mics.value = all.sort((a, b) => (b.id === mic.value) - (a.id === mic.value));
}
function pickMic(id) {
  mic.value = id;
  chooseMic(id);
  if (mode.value === 'test') finish().then(() => start(true));
}
watch(settings, (on) => on && showMics());
const views = { fala: 'Só a fala', guia: 'Com direção', topicos: 'Só tópicos' };
const plain = computed(() => view.value === 'fala' && !edit.value);
// O que não faz parte da leitura corrida precisa se anunciar, mesmo na tela limpa
const extra = (b) =>
  /^ganchos? reserva/i.test(b.title) ? 'Fim do roteiro. Daqui para baixo, outras aberturas' : /^extra\b/i.test(b.title) ? b.title : '';
function show(v) {
  const n = index.value;
  view.value = v;
  localStorage.setItem('vista-leitor', v);
  requestAnimationFrame(() => jump(n));
}
watch(audio, (a) => {
  trim.value = { start: 0, end: a.pcm.length / a.rate };
});
watch(mode, (s) => {
  if (s === 'test' || s === 'record') showMics();
  if (s === 'test') settings.value = true;
  if (s === 'preview' || s === 'pause') running.value = false;
});
function roll(t) {
  const el = scroller.value;
  if (running.value && el) {
    position += (Math.min(80, t - last) * speed.value) / 1000;
    el.scrollTop = position;
    last = t;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) running.value = false;
    else frame = requestAnimationFrame(roll);
  }
}
watch(running, (on) => {
  cancelAnimationFrame(frame);
  if (on) {
    last = performance.now();
    position = scroller.value.scrollTop;
    frame = requestAnimationFrame(roll);
  }
});
function locate() {
  const el = scroller.value;
  if (!el) return;
  const all = [...el.querySelectorAll('article')];
  index.value = Math.max(
    0,
    all.findLastIndex(
      (a) => a.getBoundingClientRect().top <= el.getBoundingClientRect().top + el.clientHeight * 0.28,
    ),
  );
  if (running.value && Math.abs(position - el.scrollTop) > 2) position = el.scrollTop;
}
function jump(i) {
  running.value = false;
  const el = scroller.value,
    a = el.querySelectorAll('article')[Math.min(p.blocks.length - 1, Math.max(i, 0))];
  el.scrollTop += a.getBoundingClientRect().top - el.getBoundingClientRect().top - 18;
  locate();
}
function key(e) {
  if (['INPUT', 'TEXTAREA'].includes(e.target.tagName) || mode.value === 'preview') return;
  if (e.code === 'Space') {
    e.preventDefault();
    if (!e.repeat) running.value = !running.value;
  } else if (['ArrowLeft', 'ArrowRight', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault();
    jump(index.value + (['ArrowDown', 'ArrowRight'].includes(e.key) ? 1 : -1));
  }
}
function mark() {
  const comments = db.pending.comments;
  if (comment) {
    comment.end = elapsed.value;
    comment.body = 'Recado de voz até ' + time(elapsed.value);
    comment = null;
  } else {
    comments.push({ id: uid(), at: elapsed.value, body: 'Recado de voz', by: 'Você' });
    comment = comments.at(-1);
  }
}
const speaking = computed(() => db.pending?.comments.at(-1)?.body === 'Recado de voz');
async function save() {
  if (!name.value.trim() || saving.value) return;
  saving.value = true;
  try {
    checkpoint(p);
    const t = await saveTake(p, audio.value, {
      ...trim.value,
      name: name.value.trim(),
      comments: db.pending.comments,
    });
    notify('Tomada salva');
    go('review', p, t);
  } catch {
    diskError();
  } finally {
    saving.value = false;
  }
}
const LOW = 200 * 1048576; // uns 35 minutos de gravação
// Descartar guarda na Lixeira e dá como desfazer. forever: apaga mesmo
async function drop(forever = false) {
  if (saving.value) return;
  saving.value = true;
  try {
    const { pcm, rate } = audio.value;
    if (forever) {
      await discard();
      notify('Gravação apagada');
    } else if (pcm.length < rate) {
      // um toque sem querer não enche a Lixeira
      await discard();
      notify('Menos de 1 segundo: não foi para a Lixeira');
    } else {
      const t = await shelve(p, audio.value, { ...trim.value, name: name.value.trim() || nextName() });
      const left = await room();
      notify(
        'Na Lixeira · ' + size(t.bytes) + (left < LOW ? '. Pouco espaço: restam ' + size(left) : ''),
        { name: 'Desfazer', run: () => undo(t) },
      );
    }
  } catch {
    full.value = true;
    sure.value = false;
    warning.value = 'Sem espaço para guardar na Lixeira. A gravação continua aqui: salve, baixe o WAV ou apague de vez.';
    return;
  } finally {
    saving.value = false;
  }
  mode.value = 'idle';
  full.value = false;
  comment = null;
  warning.value = '';
  elapsed.value = 0;
  name.value = nextName();
}
function undo({ id }) {
  // o outro aparelho pode ter mexido no roteiro enquanto isso: procura a tomada como ela está agora
  const q = projectOf(p.id),
    t = q?.takes.find((x) => x.id === id);
  if (!t) return notify('Esta gravação não está mais aqui.');
  unshelve(q, t);
  notify('De volta em Gravações');
  if (!busy.value && !db.pending) go('review', q, t);
}
onMounted(() => {
  addEventListener('keydown', key);
  if (db.pending?.project === p.id) {
    warning.value = 'Áudio recuperado. Confira antes de salvar.';
    recover();
  }
});
onBeforeUnmount(() => {
  cancelAnimationFrame(frame);
  removeEventListener('keydown', key);
  checkpoint(p);
});
</script>
<template>
  <section class="reader">
    <div class="reader-top">
      <button class="icon" :disabled="busy" aria-label="Sair do leitor" @click="back()">
        <PhArrowLeft />
      </button>
      <div class="grow truncate">
        <strong>{{ p.title }}</strong><small v-if="mode !== 'preview'"
          >{{ index + 1 }} de {{ p.blocks.length }}<template v-if="!plain"> · {{ p.blocks[index]?.title }}</template></small
        >
      </div>
      <template v-if="mode !== 'preview'">
        <button
          class="icon"
          title="Editar texto"
          aria-label="Editar texto"
          :aria-pressed="edit"
          @click="
            edit = !edit;
            running = false;
            flip = false;
          "
        >
          <PhPencilSimple />
        </button>
        <div class="views desktop" role="radiogroup" aria-label="O que aparece na leitura">
          <button v-for="(n, v) in views" :key="v" class="btn" role="radio" :aria-checked="view === v" :aria-pressed="view === v" @click="show(v)">{{ n }}</button>
        </div>
        <button class="icon" aria-label="Ajustar leitura" @click="settings = !settings">
          <PhSlidersHorizontal />
        </button>
        <button class="btn" @click="running = !running">
          <PhPause v-if="running" /><PhPlay v-else />{{ running ? 'Parar' : 'Rolar' }}
        </button>
      </template>
    </div>
    <div v-if="settings && mode !== 'preview'" class="reader-settings row wrap">
      <div class="views mobile" role="radiogroup" aria-label="O que aparece na leitura">
        <button v-for="(n, v) in views" :key="v" class="btn" role="radio" :aria-checked="view === v" :aria-pressed="view === v" @click="show(v)">{{ n }}</button>
      </div>
      <button class="btn" :aria-pressed="flip" @click="flip = !flip"><PhFlipHorizontal />Espelho</button>
      <label>Letra {{ font }}<input type="range" min="19" max="64" v-model="font" /></label>
      <label>Velocidade {{ speed }}<input type="range" min="8" max="110" v-model="speed" /></label>
      <div v-if="mics.length && ['idle', 'test'].includes(mode)" class="mics" role="radiogroup" aria-label="Microfone">
        <button v-for="m in mics" :key="m.id" class="btn" role="radio" :aria-checked="mic === m.id" :aria-pressed="mic === m.id" @click="pickMic(m.id)">
          <PhMicrophone />{{ m.name }}
        </button>
      </div>
    </div>
    <div v-if="warning" class="alert" role="alert">{{ warning }}</div>
    <template v-if="mode === 'preview' && audio">
      <div class="preview stack">
        <h2>Confira a tomada</h2>
        <input aria-label="Nome da tomada" v-model="name" />
        <Player ref="player" :audio="audio" v-bind="trim" :marks="db.pending?.comments" />
        <Trim :trim="trim" :duration="audio.pcm.length / audio.rate" />
        <div class="row wrap">
          <button
            class="btn"
            @click="
              player.stop();
              start(false, trim);
            "
          >
            <PhMicrophone />Regravar seleção</button
          ><button class="btn" @click="download(wav(audio), name + '.wav')">
            <PhDownloadSimple />Baixar WAV
          </button>
          <button v-if="full && !sure" class="btn danger" :disabled="saving" @click="sure = true"><PhTrash />Apagar de vez</button>
          <button v-if="full && sure" class="btn danger" :disabled="saving" @click="drop(true)"><PhTrash />Confirmar: apagar de vez</button>
        </div>
        <small>Regravar substitui a seleção e guarda a gravação de agora na Lixeira. O corte mantém o original.</small>
      </div>
      <footer class="dock">
        <button class="btn" :disabled="saving" @click="drop()">Descartar</button>
        <button class="primary" :disabled="saving || !name.trim()" @click="save">
          <PhCheck />Salvar tomada
        </button>
      </footer>
    </template>
    <template v-else>
      <div class="segments">
        <i v-for="(b, i) in p.blocks" :key="b.id" :data-color="i % 4" :class="{ now: index === i }"></i>
      </div>
      <div ref="scroller" class="scroll" @scroll="locate" :style="{ '--font': font + 'px' }">
        <div class="read-text" :class="{ flip, plain }">
          <p v-if="p.notes && !plain">{{ p.notes }}</p>
          <article v-for="(b, i) in p.blocks" :key="b.id" :data-color="i % 4">
            <div v-if="plain && extra(b)" class="aside">{{ extra(b) }}</div>
            <template v-if="!plain">
            <div class="overline">Tópico {{ i + 1 }}</div>
            <input v-if="edit" aria-label="Nome do tópico" v-model="b.title" />
            <h2 v-else>{{ b.title || 'Fala livre' }}</h2>
            <template v-for="(v, k) in b.dir"
              ><div class="hint" v-if="v || edit">
                <strong>{{ k }}</strong><input v-if="edit" v-model="b.dir[k]" :aria-label="k" /><span
                  v-else
                  >{{ v }}</span
                >
              </div></template
            >
            </template>
            <template v-if="view !== 'topicos' || edit">
              <textarea
                v-if="edit"
                aria-label="Editar fala"
                v-model="b.speech"
                class="speech"
                rows="4"
              ></textarea>
              <p v-else class="voice">{{ b.speech }}</p></template
            >
            <div v-if="!plain" class="next">
              Fim do tópico {{ i + 1 }}
              <strong v-if="p.blocks[i + 1]" :data-color="(i + 1) % 4"
                >A seguir · {{ p.blocks[i + 1].title }}</strong
              ><strong v-else>Fim do roteiro</strong>
            </div>
          </article>
        </div>
      </div>
      <footer class="dock">
        <template v-if="mode === 'idle'"
          ><button class="btn" @click="start(true)"><PhWaveform />Testar microfone</button
          ><button class="primary" @click="start()"><PhRecord weight="fill" />Gravar</button></template
        >
        <template v-else-if="['record', 'pause', 'test'].includes(mode)">
          <div class="levels">
            <strong :class="{ live: mode === 'record' }">{{
              mode === 'test' ? 'Teste' : time(elapsed)
            }}</strong>
            <div class="meter">
              <i v-for="(h, j) in meter" :key="j" :style="{ transform: `scaleY(${Math.max(5, h) / 100})` }"></i>
            </div>
            <small>{{ mode === 'pause' ? 'Em pausa' : level }}</small>
          </div>
          <button v-if="mode === 'test'" class="btn" @click="finish">Encerrar teste</button>
          <template v-else>
            <button v-if="!patching" class="btn" :aria-pressed="speaking" @click="mark">
              <PhChatCircle />{{ speaking ? 'Fim' : 'Recado' }}
            </button>
            <button class="btn" @click="pause">
              <PhPause v-if="mode === 'record'" /><PhPlay v-else />{{
                mode === 'record' ? 'Pausar' : 'Continuar'
              }}
            </button>
            <button
              class="primary"
              @click="
                if (comment) mark();
                finish();
              "
            >
              <PhStop weight="fill" />Finalizar
            </button>
          </template> </template
        ><span v-else>{{ mode === 'asking' ? 'Aguardando o microfone…' : 'Guardando o áudio…' }}</span>
      </footer>
    </template>
  </section>
</template>
