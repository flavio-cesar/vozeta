<script setup>
import { ref, computed, shallowRef, watch } from 'vue';
import { notify, takes } from './store';
import { go, page, back } from './nav';
import { time, uid, size, words, stamp, copy } from './script';
import { download } from './native';
import { source, processVoice, mix, wav } from './audio';
import Player from './Player.vue';
import Trim from './Trim.vue';
import Timeline from './Timeline.vue';
const { t, p } = defineProps({ p: Object, t: Object });
const raw = shallowRef(),
  sound = shallowRef(),
  player = ref(),
  cursor = ref(t.start),
  text = ref(''),
  general = ref(false),
  trimOpen = ref(false),
  err = ref(''),
  opinion = ref(''),
  blind = ref(false),
  choice = ref(t.voice);
const list = computed(() => takes(p));
const removed = ref(null);
const presets = ['Original', 'Presença', 'Suave'];
const order = ref([...presets]);
const sentences = computed(() => {
  if (t.timing?.length) {
    const lines = [];
    for (const word of t.timing) {
      let prev = lines.at(-1);
      if (!prev || /[.!?]$/.test(prev.s) || prev.s.length >= 95) lines.push({ s: word.w, at: word.ini });
      else prev.s += ' ' + word.w;
    }
    return lines;
  }
  const script = t.script || p,
    total = words(script).length || 1;
  let n = 0;
  return script.blocks.flatMap((b) =>
    b.speech
      .split(/(?<=[.!?])\s+|\n+/)
      .filter(Boolean)
      .map((s) => {
        const at = (t.duration * n) / total;
        n += s.trim().split(/\s+/).length;
        return { s, at };
      }),
  );
});
// O ponteiro anda 60 vezes por segundo no Player; aqui bastam 10 para acender a frase certa
let seen = 0;
function follow(x) {
  const now = performance.now();
  if (now - seen < 100 && Math.abs(x - cursor.value) < 0.4) return;
  seen = now;
  cursor.value = x;
}
let generation = 0;
async function refresh() {
  if (!raw.value) return;
  const key = ++generation;
  try {
    const result = page.value === 'voice' ? processVoice(raw.value, choice.value) : await mix(t, raw.value);
    if (key === generation) sound.value = result;
  } catch (e) {
    err.value = e.message;
  }
}
source(t)
  .then((x) => {
    raw.value = x;
    refresh();
  })
  .catch((e) => (err.value = e.message));
watch(() => [page.value, choice.value, t.gain, t.voice, JSON.stringify(t.clips)], refresh);
watch(
  () => [t.gain, t.voice, t.start, t.end, JSON.stringify(t.clips)],
  () => {
    if (p.status === 'Aprovado') {
      p.status = 'Revisar';
      notify('Áudio alterado. Revise a nova versão.');
    }
  },
);
const timingFile = ref();
async function importTiming(e) {
  try {
    const arr = JSON.parse(await e.target.files[0].text());
    if (
      !Array.isArray(arr) ||
      !arr.length ||
      !arr.every(
        (x, i) =>
          typeof x.w === 'string' &&
          Number.isFinite(x.ini) &&
          Number.isFinite(x.fim) &&
          x.ini >= 0 &&
          x.fim >= x.ini &&
          x.fim <= t.duration + 0.1 &&
          (!i || x.ini >= arr[i - 1].ini),
      )
    )
      throw Error();
    t.timing = arr.map(({ w, ini, fim }) => ({ w, ini, fim }));
    notify('Palavras alinhadas');
  } catch {
    notify('Confira os campos w, ini e fim e a duração da tomada.');
  } finally {
    e.target.value = '';
  }
}
function comment() {
  if (!text.value.trim()) return;
  t.comments.push({
    id: uid(),
    body: text.value.trim(),
    at: general.value ? null : cursor.value,
    by: 'Você',
  });
  text.value = '';
  notify('Recado salvo');
}
function decide(status) {
  if (text.value.trim()) comment();
  t.decisions.unshift({
    id: uid(),
    date: Date.now(),
    status,
    stars: t.stars,
    opinion: opinion.value,
    at: cursor.value,
    version: t.scriptVersion || p.versions[0]?.id,
    voice: t.voice,
    clips: copy(t.clips),
    start: t.start,
    end: t.end,
    gain: t.gain,
  });
  p.decisionTake = t.id;
  p.status = status === 'Aprovado' ? 'Aprovado' : status === 'Recusado' ? 'Gravar' : 'Escrever';
  opinion.value = '';
  notify(status);
}
function remove() {
  if (p.status === 'Aprovado' && (!p.decisionTake || p.decisionTake === t.id)) p.status = 'Revisar';
  t.deleted = true;
  if (!list.value.length) {
    p.status = 'Gravar';
    go('edit', p);
  } else go('review', p, list.value[0]);
}
function toggleBlind() {
  blind.value = !blind.value;
  order.value = blind.value ? [...presets].sort(() => Math.random() - 0.5) : [...presets];
  if (blind.value) choice.value = order.value[0];
}
function prefer() {
  t.voice = choice.value;
  blind.value = false;
  order.value = [...presets];
  notify('Padrão desta tomada: ' + t.voice);
}
function changes(a, b) {
  const labels = [];
  if (a.voice !== b.voice) labels.push('tratamento');
  if (a.gain !== b.gain) labels.push('volume da voz');
  if (a.start !== b.start || a.end !== b.end) labels.push('corte');
  if (JSON.stringify(a.clips) !== JSON.stringify(b.clips)) labels.push('faixas');
  if (a.version !== b.version) labels.push('roteiro');
  return labels.length
    ? 'Mudou em relação à anterior: ' + labels.join(', ')
    : 'Mesma montagem da decisão anterior.';
}
function downloadAudio(full) {
  download(
    full ? wav(raw.value) : wav(sound.value, t.start, t.end),
    t.name + (full ? '-original' : '-corte') + '.wav',
  );
}
function listen(at) {
  if (at >= t.end || at < t.start) return notify('Este ponto está fora do corte.');
  player.value?.play(at);
}
</script>
<template>
  <div class="toolbar">
    <button class="icon" aria-label="Voltar" @click="back()"><PhArrowLeft /></button>
    <span class="grow truncate desktop">{{ p.title }}</span>
    <button class="btn" @click="go('edit', p)"><PhNotePencil />Roteiro</button>
    <button class="primary" @click="go('read', p)"><PhMicrophone />Nova tomada</button>
  </div>
  <div class="review">
    <div class="row wrap small">
      <span :data-status="p.status"><i></i>{{ p.status }}</span
      ><span v-if="t.demo">Áudio de exemplo · tons sintetizados</span>
    </div>
    <h1>{{ p.title }}</h1>
    <p class="last-review" v-if="t.scriptVersion && p.versions[0]?.id !== t.scriptVersion">
      Esta tomada usa uma versão anterior do roteiro.
    </p>
    <div v-if="t.decisions.length" class="last-review">
      <strong>{{ t.decisions[0].status }}</strong> · {{ stamp(t.decisions[0].date)
      }}<span v-if="t.decisions[0].opinion"> · {{ t.decisions[0].opinion }}</span>
    </div>
    <div class="filters tabs">
      <button
        v-for="[id, label] in [
          ['review', 'Revisão'],
          ['voice', 'Tratamento'],
          ['mix', 'Montagem'],
        ]"
        :class="{ on: page === id }"
        @click="go(id, p, t)"
      >
        {{ label }}
      </button>
    </div>
    <div class="review-grid">
      <div class="stack">
        <div class="row wrap" v-if="list.length > 1">
          <button v-for="x in list" :class="{ chosen: x.id === t.id }" class="btn" @click="go(page, p, x)">
            {{ x.name }} {{ x.fav ? '★' : '' }}
          </button>
        </div>
        <div class="audio-box stack">
          <div class="between">
            <input class="take-title" aria-label="Nome da tomada" v-model="t.name" />
            <button class="icon" aria-label="Favorita" :aria-pressed="t.fav" @click="t.fav = !t.fav">
              <PhStar :weight="t.fav ? 'fill' : 'regular'" />
            </button>
            <button class="icon" aria-label="Mover tomada para a lixeira" @click="remove">
              <PhTrash />
            </button>
          </div>
          <small>{{ time(t.end - t.start) }} · {{ size(t.bytes) }} · {{ stamp(t.date) }}</small>
          <Player
            v-if="sound"
            ref="player"
            :audio="sound"
            :start="t.start"
            :end="t.end"
            :marks="t.comments"
            @cursor="follow"
          />
          <p v-else>{{ err || 'Preparando áudio…' }}</p>
          <div class="between wrap" v-if="sound">
            <button class="btn" @click="trimOpen = !trimOpen"><PhScissors />Aparar</button>
            <div class="row tight">
              <button
                class="icon"
                aria-label="Baixar original"
                title="Baixar original"
                @click="downloadAudio(true)"
              >
                <PhDownloadSimple /></button
              ><button class="btn" @click="downloadAudio(false)">Baixar corte</button>
            </div>
          </div>
          <Trim v-if="trimOpen" :trim="t" :duration="t.duration" />
        </div>
        <template v-if="page === 'voice'">
          <div class="between">
            <h3>Comparar voz</h3>
            <button class="btn" :aria-pressed="blind" @click="toggleBlind">Às cegas</button>
          </div>
          <small>Prévia local com nível RMS aproximado. Troque durante a escuta.</small>
          <div class="row wrap">
            <button
              v-for="(x, i) in order"
              :key="x"
              class="btn grow"
              :class="{ chosen: choice === x }"
              @click="choice = x"
            >
              {{ blind ? 'ABC'[i] : x }}
            </button>
          </div>
          <button class="primary" @click="prefer">Usar como padrão</button>
        </template>
        <Timeline v-else-if="page === 'mix'" :t="t" :cursor="cursor" @play="listen" />
        <template v-else>
          <div class="between">
            <h3>Fala</h3>
            <div class="row tight">
              <small>{{ t.timing ? 'Tempos importados' : 'Tempos estimados' }}</small><button
                class="icon"
                title="Importar tempos por palavra"
                aria-label="Importar tempos por palavra"
                @click="timingFile.click()"
              >
                <PhUploadSimple /></button
              ><input type="file" accept=".json" ref="timingFile" hidden @change="importTiming" />
            </div>
          </div>
          <div class="sentences">
            <button
              v-for="(s, i) in sentences"
              :key="i"
              @click="listen(s.at)"
              :class="{ lit: cursor >= s.at && cursor < (sentences[i + 1]?.at ?? t.duration) }"
            >
              <small>{{ time(s.at) }}</small>{{ s.s }}</button
            ><small v-if="!sentences.length">Esta tomada foi improvisada.</small>
          </div>
        </template>
        <details>
          <summary>Histórico de decisões ({{ t.decisions.length }})<PhCaretDown /></summary>
          <div class="line" v-for="(d, i) in t.decisions" :key="d.id">
            <strong>{{ d.status }} · {{ d.stars }}/5</strong
            ><small
              >{{ stamp(d.date) }} · {{ d.voice }} · {{ d.clips.length }} sons · {{ time(d.start) }} a
              {{ time(d.end) }}</small
            >
            <p>{{ d.opinion }}</p>
            <p v-if="t.decisions[i + 1]" class="small">{{ changes(d, t.decisions[i + 1]) }}</p>
            <button
              class="btn"
              @click="
                Object.assign(t, {
                  start: d.start,
                  end: d.end,
                  voice: d.voice,
                  gain: d.gain,
                  clips: copy(d.clips),
                });
                p.status = 'Revisar';
                notify('Montagem recuperada');
              "
            >
              Retomar montagem
            </button>
          </div>
        </details>
      </div>
      <div class="stack feedback">
        <div class="between">
          <h3>Recados</h3>
          <button
            class="link"
            v-if="removed"
            @click="
              t.comments.push(removed);
              removed = null;
            "
          >
            Restaurar recado
          </button>
        </div>
        <div class="comment" v-for="c in t.comments" :key="c.id">
          <div class="between">
            <button v-if="c.at != null" class="link" @click="listen(c.at)">
              <PhPlay />{{ time(c.at) }}</button
            ><span v-else>Geral</span><small>{{ c.by }}</small
            ><button
              class="icon"
              aria-label="Remover recado"
              @click="removed = t.comments.splice(t.comments.indexOf(c), 1)[0]"
            >
              <PhX />
            </button>
          </div>
          <textarea class="plain" v-model="c.body" aria-label="Editar recado" rows="1"></textarea>
        </div>
        <form class="stack" @submit.prevent="comment">
          <textarea aria-label="Recado" v-model="text" placeholder="Escreva um recado…" rows="2"></textarea>
          <div class="between">
            <button type="button" class="btn" @click="general = !general">
              {{ general ? 'Geral' : time(cursor) }} <PhArrowsDownUp /></button
            ><button class="btn" :disabled="!text.trim()">Salvar recado</button>
          </div>
        </form>
        <div class="divider"></div>
        <h3>Avaliação</h3>
        <div class="stars">
          <button
            class="icon"
            v-for="n in 5"
            :aria-label="'Nota ' + n"
            :key="n"
            @click="t.stars = t.stars === n ? 0 : n"
          >
            <PhStar :weight="n <= t.stars ? 'fill' : 'regular'" />
          </button>
        </div>
        <textarea
          v-model="opinion"
          rows="2"
          aria-label="Opinião"
          placeholder="O que achou desta versão?"
        ></textarea>
        <div class="decisions stack">
          <button class="primary" @click="decide('Aprovado')"><PhCheck />Aprovar</button>
          <div class="row">
            <button class="btn grow" @click="decide('Mudança solicitada')">Pedir mudança</button
            ><button class="btn danger" @click="decide('Recusado')">Recusar</button>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
