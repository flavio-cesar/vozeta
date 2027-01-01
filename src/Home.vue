<script setup>
import { computed, ref } from 'vue';
import { db, active, takes, trashed, unshelve } from './store';
import { link } from './sync';
import { go, open, search as query } from './nav';
const props = defineProps({ page: String, active: Boolean });
const page = computed(() => props.page);
// aba parada não refaz a lista enquanto a pessoa busca em outra
const search = computed(() => (props.active ? query.value : ''));
const filter = ref('Todos');
import { time, estimate, dateText, markdown, size, stamp, day } from './script';
const hero = computed(
  () =>
    active.value
      .filter((x) => x.status === 'Gravar')
      .sort((a, b) => (a.date || 'z').localeCompare(b.date || 'z'))[0],
);
const folder = computed(() => ({ trash: 'trash', archive: 'archive' })[page.value] || '');
const list = computed(() =>
  db.projects.filter(
    (x) => x.folder === folder.value && (!['queue'].includes(page.value) || x.status === 'Revisar'),
  ),
);
const filters = ['Todos', 'Escrever', 'Gravar', 'Revisar', 'Aprovado'];
const sort = ref(false),
  dates = ref(false);
const titles = { Escrever: 'Escrever', Gravar: 'Gravar', Revisar: 'Revisar', Aprovado: 'Aprovados' };
const clean = (x) =>
  x
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
const match = (x) => clean(x).includes(clean(search.value.trim()));
const results = computed(() => {
  const items = list.value.filter(
    (p) =>
      (filter.value === 'Todos' || p.status === filter.value) &&
      match(markdown(p)) &&
      (!dates.value || p.date),
  );
  return sort.value ? items.sort((a, b) => (a.date || 'z').localeCompare(b.date || 'z')) : items;
});
function action(p) {
  const t = (p.status === 'Aprovado' && takes(p).find((t) => t.id === p.decisionTake)) || takes(p)[0];
  if (p.folder) open('options', p);
  else if (p.status === 'Gravar') go('read', p);
  else if (t && ['Revisar', 'Aprovado'].includes(p.status)) go('review', p, t);
  else go('edit', p);
}
const recordings = computed(() =>
  active.value
    .flatMap((p) => p.takes.map((t) => ({ p, t })))
    .filter(
      ({ p, t }) =>
        !!t.deleted === (page.value === 'trash') && !db.gone.includes(t.id) && match(t.name + ' ' + p.title),
    ),
);
const sounds = computed(() => db.assets.filter((a) => a.deleted && match(a.name)));
function restore(p, t) {
  if (t.discarded) return unshelve(p, t);
  t.deleted = false;
  if (takes(p).length === 1) p.status = 'Revisar';
}
const cover = (p) => 'url(/capa' + p.cover + '.webp)';
const mini = (p) => '/mini' + p.cover + '.webp';
</script>
<template>
  <section class="feature" v-if="page === 'home' && hero && !search" :style="{ '--cover': cover(hero) }">
    <div class="overline"><i></i>Próxima gravação</div>
    <h2>{{ hero.title }}</h2>
    <div class="meta">
      <span><PhCalendarBlank />{{ dateText(hero.date) }}</span
      ><b>·</b
      ><span
        ><PhListBullets />{{ hero.blocks.length }}
        {{ hero.blocks.length === 1 ? 'tópico' : 'tópicos' }}</span
      ><b>·</b><span><PhClock />{{ time(estimate(hero)) }}</span>
    </div>
    <div class="row">
      <button class="primary" @click="go('read', hero)"><PhMicrophone weight="bold" />Ler e gravar</button
      ><button class="ghost" @click="go('edit', hero)"><PhPencilSimple />Editar roteiro</button>
    </div>
  </section>
  <section v-if="page !== 'takes'">
    <div class="between section-head" v-if="page === 'home'">
      <h2>{{ search ? 'Resultados' : 'Meus roteiros' }}</h2>
      <button class="link" @click="go('scripts')">Ver todos <PhArrowRight /></button>
    </div>
    <div
      class="between tools"
      :class="{ alltools: page === 'scripts' }"
      v-if="['home', 'scripts'].includes(page)"
    >
      <div class="filters">
        <button v-for="s in filters" :class="{ on: filter === s }" @click="filter = s" :key="s">
          {{ titles[s] || s }}
          <span>{{ s === 'Todos' ? list.length : list.filter((p) => p.status === s).length }}</span>
        </button>
      </div>
      <div class="row">
        <button
          class="icon"
          title="Somente com data"
          aria-label="Somente com data"
          :aria-pressed="dates"
          @click="dates = !dates"
        >
          <PhCalendarBlank /></button
        ><button
          class="icon"
          title="Ordenar por data"
          aria-label="Ordenar por data"
          :aria-pressed="sort"
          @click="sort = !sort"
        >
          <PhArrowsDownUp />
        </button>
      </div>
    </div>
    <div class="table" v-if="results.length">
      <div class="project-row labels">
        <span>Roteiro</span><span>Etapa</span><span>Data</span><span>Tomadas</span>
      </div>
      <div
        class="project-row"
        v-for="p in results.slice(0, page === 'home' && filter === 'Todos' && !search ? 6 : undefined)"
        :key="p.id"
      >
        <button class="project-title" @click="action(p)">
          <img class="cover" :src="mini(p)" alt="" decoding="async" width="68" height="48" /><span class="truncate"
            ><strong>{{ p.title || 'Sem título' }}</strong
            ><small
              >{{ p.blocks.length }} {{ p.blocks.length === 1 ? 'tópico' : 'tópicos' }} <span>·</span>
              {{ time(estimate(p)) }}</small
            ></span
          >
        </button>
        <button class="stage" @click="action(p)">
          <span :data-status="p.status"><i></i>{{ p.status }}</span>
        </button>
        <span class="date" :class="{ today: p.date === day() }"
          ><PhCalendarBlank />{{ dateText(p.date) }}</span
        >
        <button
          class="recordings"
          :aria-label="'Tomadas de ' + p.title"
          :disabled="!takes(p).length || !!p.folder"
          @click="go('review', p, takes(p)[0])"
        >
          <PhWaveform />{{ takes(p).length }}
        </button>
        <button class="icon" :aria-label="'Opções de ' + p.title" @click="open('options', p)">
          <PhDotsThree weight="bold" />
        </button>
      </div>
    </div>
    <div class="empty" v-else-if="page !== 'trash' || (!recordings.length && !sounds.length)">
      <PhFolder />
      <h3>
        {{
          search
            ? 'Nenhum resultado'
            : page === 'queue'
              ? 'Tudo revisado'
              : page === 'trash'
                ? 'Lixeira vazia'
                : 'Nenhum roteiro aqui'
        }}
      </h3>
      <button v-if="search" class="btn" @click="query = ''">Limpar busca</button>
    </div>
  </section>
  <section v-if="['takes', 'trash'].includes(page)">
    <p v-if="page === 'trash' && trashed" class="small">
      {{ size(trashed) }} em áudio na Lixeira. Nada é apagado sozinho: para liberar espaço, exclua de vez.
    </p>
    <div v-if="recordings.length" class="line between" v-for="{ t, p } in recordings" :key="t.id">
      <button class="item grow" @click="page === 'trash' ? restore(p, t) : go('review', p, t)">
        <PhWaveform /><span
          ><strong>{{ p.title }} · {{ t.name }} {{ t.fav ? '★' : '' }}</strong
          ><small>{{ page === 'trash' && t.discarded ? 'Descartada · ' : '' }}{{ time(t.end - t.start) }} · {{ size(t.bytes) }} · {{ stamp(t.date) }}</small></span
        >
      </button>
      <template v-if="page === 'trash'"
        ><button class="icon" aria-label="Restaurar tomada" @click="restore(p, t)">
          <PhArrowCounterClockwise /></button
        ><button class="icon danger" aria-label="Excluir tomada de vez" @click="open('purge', t)">
          <PhTrash /></button
      ></template>
      <button class="icon" v-else aria-label="Ouvir tomada" @click="go('review', p, t)"><PhPlay /></button>
    </div>
    <div class="empty" v-else-if="page === 'takes'">
      <PhWaveform />
      <h3>Nenhuma gravação</h3>
      <button class="btn" @click="go('scripts')">Escolher roteiro</button>
    </div>
    <div v-if="page === 'trash'" class="line between" v-for="a in sounds" :key="a.id">
      {{ a.name }}
      <div class="row">
        <button class="btn" @click="a.deleted = false">Restaurar</button
        ><button class="icon danger" aria-label="Excluir som de vez" @click="open('purge', a)">
          <PhTrash />
        </button>
      </div>
    </div>
  </section>
</template>
