<script setup>
import { computed, ref } from 'vue';
import { db } from './store';
import { time, uid, words } from './script';
const { t, cursor } = defineProps({ t: Object, cursor: Number });
const emit = defineEmits(['play']);
const sounds = computed(() => db.assets.filter((a) => !a.deleted));
const find = (id) => db.assets.find((a) => a.id === id);
const picker = ref(false),
  selected = ref(t.clips[0]),
  tokens = computed(() => t.timing?.map((x) => x.w) || words(t.script));
function choose(a) {
  if (picker.value === 'add') {
    t.clips.push({ id: uid(), asset: a.id, gain: 45, at: Math.min(t.duration - 0.01, cursor) });
    selected.value = t.clips.at(-1);
  } else selected.value.asset = a.id;
  picker.value = false;
}
function move(e, c) {
  if (e.type === 'pointermove' && !e.currentTarget.hasPointerCapture(e.pointerId)) return;
  if (e.type === 'pointerdown') {
    e.currentTarget.setPointerCapture(e.pointerId);
    selected.value = c;
  }
  const r = e.currentTarget.getBoundingClientRect();
  delete c.word;
  c.at = Math.max(0, Math.min(t.duration - 0.01, ((e.clientX - r.left) / r.width) * t.duration));
}
function remove() {
  t.clips.splice(t.clips.indexOf(selected.value), 1);
  selected.value = null;
  picker.value = false;
}
</script>
<template>
  <div class="between">
    <h3>Faixas</h3>
    <button class="btn" @click="picker = picker === 'add' ? false : 'add'"><PhPlus />Inserir som</button>
  </div>
  <div class="row wrap" v-if="picker">
    <button v-for="a in sounds" class="btn" @click="choose(a)">{{ a.name }}</button><small
      v-if="!sounds.length"
      >Adicione um som à biblioteca.</small
    >
  </div>
  <div class="tracks">
    <div class="track voice-track">
      <PhMicrophone />Voz · {{ t.gain }}%<input
        type="range"
        min="0"
        max="120"
        aria-label="Volume da voz"
        v-model.number="t.gain"
      />
    </div>
    <button
      v-for="c in t.clips"
      :key="c.id"
      :aria-label="find(c.asset)?.name"
      class="track"
      :class="{ chosen: selected === c }"
      @pointerdown="move($event, c)"
      @pointermove="move($event, c)"
      @click="selected = c"
    >
      <i
        :style="{
          left: (c.at / t.duration) * 100 + '%',
          width: (find(c.asset)?.duration / t.duration) * 100 + '%',
        }"
      ></i
      ><strong>{{ find(c.asset)?.name }} · {{ time(c.at) }}</strong>
    </button>
    <div class="needle" :style="{ left: (cursor / t.duration) * 100 + '%' }"></div>
  </div>
  <template v-if="selected">
    <div class="between wrap">
      <strong>{{ find(selected.asset)?.name }}</strong>
      <div class="row">
        <button class="btn" @click="picker = picker === 'swap' ? false : 'swap'">Trocar</button
        ><button class="btn danger" @click="remove">Retirar</button>
      </div>
    </div>
    <label
      >Entrada · {{ selected.at.toFixed(2) }} s<input
        type="range"
        aria-label="Entrada do som"
        step=".01"
        min="0"
        :max="t.duration - 0.01"
        v-model.number="selected.at"
    /></label>
    <label
      >Volume · {{ selected.gain }}%<input
        type="range"
        aria-label="Volume do som"
        min="0"
        max="120"
        v-model.number="selected.gain"
    /></label>
    <details>
      <summary>
        Alinhar à palavra · {{ t.timing ? 'tempo importado' : 'tempo estimado' }} <PhCaretDown />
      </summary>
      <div class="row wrap tight">
        <button
          v-for="(word, i) in tokens"
          class="word"
          @click="
            selected.at = t.timing?.[i]?.ini ?? (t.duration * i) / tokens.length;
            selected.word = i;
            emit('play', selected.at);
          "
        >
          {{ word }}
        </button>
      </div>
    </details>
  </template>
</template>
