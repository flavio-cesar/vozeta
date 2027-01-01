<script setup>
import { ref, onBeforeUnmount } from 'vue';
import { go, open, back } from './nav';
import { checkpoint, notify, takes, setStatus } from './store';
import { directions, estimate, time, block, words, markdown, parse, uid, copy } from './script';
const { p } = defineProps({ p: Object });
const raw = ref(''),
  show = ref(false),
  error = ref(''),
  removed = ref(null);

function toggle() {
  if (!show.value) {
    raw.value = markdown(p);
    show.value = true;
    return;
  }
  const data = parse(raw.value);
  if (data.length !== 1) {
    error.value = 'Mantenha um único título no formato ## 1 · Título.';
    return;
  }
  Object.assign(p, data[0]);
  show.value = false;
  error.value = '';
  checkpoint(p);
}
function save(quiet) {
  if (show.value) toggle();
  if (show.value) return;
  checkpoint(p);
  if (quiet !== true) notify('Versão salva');
}
function move(i, n) {
  p.blocks.splice(n, 0, ...p.blocks.splice(i, 1));
}
function read() {
  save(true);
  if (!show.value) go('read', p);
}
function erase(i) {
  removed.value = { i, b: p.blocks.splice(i, 1)[0] };
}
function undo() {
  p.blocks.splice(removed.value.i, 0, removed.value.b);
  removed.value = null;
}
onBeforeUnmount(() => checkpoint(p));
</script>
<template>
  <div class="toolbar">
    <button class="icon" aria-label="Voltar" @click="back()"><PhArrowLeft /></button>
    <span class="grow small desktop">Roteiros / Editor</span>
    <button
      class="icon"
      aria-label="Histórico"
      title="Histórico"
      @click="
        checkpoint(p);
        open('history', p);
      "
    >
      <PhClock />
    </button>
    <button class="icon" aria-label="Mais opções" @click="open('options', p)">
      <PhDotsThree weight="bold" />
    </button>
    <button class="btn" @click="save">Salvar<span class="desktop"> versão</span></button>
    <button class="primary" @click="read"><PhMicrophone />Ler e gravar</button>
  </div>
  <div class="paper">
    <div class="between wrap">
      <div class="row">
        <span class="small">{{ words(p).length }} palavras · {{ time(estimate(p)) }}</span
        ><button
          class="icon"
          title="Editar Markdown"
          aria-label="Editar Markdown"
          :aria-pressed="show"
          @click="toggle"
        >
          <PhCode />
        </button>
      </div>
      <label class="row"
        ><PhCalendarBlank /><input type="date" aria-label="Data planejada" v-model="p.date"
      /></label>
    </div>
    <template v-if="show">
      <textarea class="raw" aria-label="Markdown" v-model="raw"></textarea>
      <p class="danger">{{ error }}</p>
      <button class="primary" @click="toggle">Aplicar Markdown</button></template
    >
    <template v-else>
      <input
        class="heading"
        placeholder="Título do roteiro"
        aria-label="Título"
        v-model="p.title"
        maxlength="180"
      />
      <div class="row wrap">
        <button
          v-for="s in ['Escrever', 'Gravar']"
          class="btn"
          :class="{ chosen: p.status === s }"
          @click="setStatus(p, s)"
        >
          {{ s === 'Escrever' ? 'Em escrita' : 'Pronto para gravar' }}
        </button>
        <button v-if="takes(p).length" class="btn" @click="go('review', p, takes(p)[0])">
          <PhWaveform />Tomadas ({{ takes(p).length }})
        </button>
      </div>
      <textarea
        rows="1"
        placeholder="Adicionar uma orientação geral…"
        aria-label="Orientação geral"
        v-model="p.notes"
        class="plain notes"
      ></textarea>
      <article class="topic" v-for="(b, i) in p.blocks" :key="b.id" :data-color="i % 4">
        <div class="between">
          <span class="overline">Tópico {{ i + 1 }}</span>
          <div class="row tight">
            <button class="icon" aria-label="Subir tópico" :disabled="!i" @click="move(i, i - 1)">
              <PhArrowUp />
            </button>
            <button
              class="icon"
              aria-label="Descer tópico"
              :disabled="i === p.blocks.length - 1"
              @click="move(i, i + 1)"
            >
              <PhArrowDown />
            </button>
            <button
              class="icon"
              aria-label="Duplicar tópico"
              @click="p.blocks.splice(i + 1, 0, { ...copy(b), id: uid() })"
            >
              <PhCopy />
            </button>
            <button
              class="icon"
              aria-label="Remover tópico"
              :disabled="p.blocks.length === 1"
              @click="erase(i)"
            >
              <PhTrash />
            </button>
          </div>
        </div>
        <input
          class="subtitle"
          aria-label="Nome do tópico"
          v-model="b.title"
          placeholder="Nome do tópico"
        />
        <details :open="i === 0">
          <summary>Direção <PhCaretDown /></summary>
          <div class="directions">
            <label v-for="k in directions" :key="k"
              >{{ k }}<input v-model="b.dir[k]" placeholder="Adicionar…"
            /></label>
          </div>
        </details>
        <textarea
          class="plain speech"
          aria-label="Fala"
          rows="3"
          placeholder="Escreva a fala ou deixe em branco para improvisar…"
          v-model="b.speech"
        ></textarea>
      </article>
      <div class="row wrap">
        <button class="btn" @click="p.blocks.push(block())"><PhPlus />Adicionar tópico</button
        ><button v-if="removed" class="btn" @click="undo">Restaurar tópico</button>
      </div>
    </template>
  </div>
</template>
