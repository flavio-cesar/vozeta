<script setup>
import { computed, ref, shallowRef } from 'vue';
import { db, addAsset, notify } from './store';
import { search } from './nav';
import { source, decode } from './audio';
import { time } from './script';
import Player from './Player.vue';
const info = ref(null),
  file = ref(null),
  filter = ref('Todos'),
  error = ref(''),
  loading = ref(false),
  picked = ref(),
  audio = shallowRef();
const items = computed(() =>
  db.assets.filter(
    (a) =>
      !a.deleted &&
      (filter.value === 'Todos' || a.kind === filter.value || (filter.value === 'Favoritos' && a.fav)) &&
      (a.name + ' ' + a.origin + ' ' + a.license).toLowerCase().includes(search.value.toLowerCase()),
  ),
);
function edit(a) {
  info.value = a ? { ...a } : { name: '', origin: '', license: '', kind: 'Efeito' };
  file.value = null;
  error.value = '';
}
async function save() {
  loading.value = true;
  try {
    if (info.value.id)
      Object.assign(
        db.assets.find((a) => a.id === info.value.id),
        info.value,
      );
    else {
      const data = await decode(file.value);
      await addAsset(file.value, { ...info.value, duration: data.pcm.length / data.rate });
    }
    info.value = null;
    notify('Som salvo');
  } catch {
    error.value = 'Falha ao importar. Confira o arquivo e o espaço disponível.';
  } finally {
    loading.value = false;
  }
}
async function listen(a) {
  audio.value = null;
  if (picked.value === a) {
    picked.value = null;
    return;
  }
  picked.value = a;
  try {
    const data = await source(a);
    if (picked.value === a) audio.value = data;
  } catch {
    notify('Não foi possível ler o áudio');
  }
}
</script>
<template>
  <div class="between wrap">
    <div class="filters">
      <button
        v-for="f in ['Todos', 'Música', 'Efeito', 'Favoritos']"
        :class="{ on: filter === f }"
        @click="filter = f"
      >
        {{ f }}
      </button>
    </div>
    <button class="primary" @click="edit()"><PhPlus />Importar som</button>
  </div>
  <form class="stack line" v-if="info" @submit.prevent="save">
    <label v-if="!info.id"
      >Arquivo<input
        type="file"
        accept="audio/*"
        required
        @change="
          file = $event.target.files[0];
          if (file) info.name = file.name;
        "
    /></label>
    <div class="row">
      <button
        type="button"
        class="btn"
        v-for="k in ['Música', 'Efeito']"
        :class="{ chosen: info.kind === k }"
        @click="info.kind = k"
      >
        {{ k }}
      </button>
    </div>
    <label>Nome<input required v-model="info.name" /></label>
    <label>Origem<input required v-model="info.origin" /></label>
    <label>Licença<input required v-model="info.license" /></label>
    <p v-if="error">{{ error }}</p>
    <div class="row">
      <button class="btn" type="button" @click="info = null">Cancelar</button
      ><button class="primary" :disabled="loading">Salvar som</button>
    </div>
  </form>
  <section class="line" v-for="a in items" :key="a.id">
    <div class="between">
      <button class="item grow" @click="listen(a)">
        <PhHeadphones /><span
          ><strong>{{ a.name }}</strong
          ><small>{{ a.kind }} · {{ time(a.duration) }} · {{ a.origin }} · {{ a.license }}</small></span
        >
      </button>
      <div class="row tight">
        <button class="icon" aria-label="Favorito" :aria-pressed="a.fav" @click="a.fav = !a.fav">
          <PhStar :weight="a.fav ? 'fill' : 'regular'" /></button
        ><button class="icon" aria-label="Editar som" @click="edit(a)"><PhPencilSimple /></button
        ><button
          class="icon"
          aria-label="Remover som"
          @click="
            a.deleted = true;
            notify('Som na lixeira');
          "
        >
          <PhTrash />
        </button>
      </div>
    </div>
    <Player v-if="picked === a && audio" :audio="audio" :key="a.id" autoplay />
  </section>
  <div v-if="!items.length" class="empty">Nenhum som encontrado.</div>
</template>
