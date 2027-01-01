<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch, nextTick } from 'vue';
import brand from '../marca/marca.json';
import {
  db,
  active,
  total,
  problem,
  toast,
  toastAction,
  online,
  create,
  notify,
  duplicate,
  folder,
  purge,
  exportScript,
  homeForPending,
  checkpoint,
  busy,
} from './store';
import { go, page, path, tab, tabs, current, selected, open, dialog, target, search } from './nav';
import { enter, leave, play, slide } from './motion';
import { app } from './native';
import { link as net, json, onlyHere, confirmThere, revive } from './sync';
import { size, parse, stamp, markdown, scriptOf } from './script';
import Home from './Home.vue';
import Editor from './Editor.vue';
import Reader from './Reader.vue';
import Review from './Review.vue';
import Library from './Library.vue';
import Connections from './Connections.vue';
const sections = [
  ['home', 'Início', 'PhHouse'],
  ['scripts', 'Roteiros', 'PhNotePencil'],
  ['takes', 'Gravações', 'PhWaveform'],
  ['queue', 'Aprovações', 'PhCheckCircle'],
  ['library', 'Biblioteca', 'PhMusicNotes'],
  ['links', 'Conexões', 'PhPlugsConnected'],
  ['archive', 'Arquivados', 'PhArchive'],
  ['trash', 'Lixeira', 'PhTrash'],
];
const main = sections.slice(0, 4),
  rest = sections.slice(4);
const title = (id) => sections.find((s) => s[0] === id)[1];
// Cada aba é montada na primeira visita e continua viva: voltar é instantâneo e a rolagem fica onde estava.
const opened = ref([tab.value]);
watch(tab, async (id) => {
  if (!opened.value.includes(id)) opened.value.push(id);
  await nextTick();
  const el = document.querySelector('.pane.on');
  if (el && !layer.value) enter(el, 'fade');
});
// A camada por cima das abas: 1 para roteiro e tomada, 2 para o leitor
const layer = computed(() => {
  const p = current.value;
  if (!p || p.folder) return null;
  if (page.value === 'read') return { key: 'read' + p.id, depth: 2, move: 'up' };
  if (page.value === 'edit') return { key: 'edit' + p.id, depth: 1, move: 'right' };
  if (['review', 'voice', 'mix'].includes(page.value) && selected.value)
    return { key: 'review' + selected.value.id, depth: 1, move: 'right' };
  return null;
});
const step = ref(null); // o que muda nesta troca
watch(layer, (now, old) => {
  if (now?.key === old?.key) return;
  step.value = { now, before: old };
}, { flush: 'sync' });
const phone = matchMedia('(max-width: 960px)');
const entering = () => {
  const { now, before } = step.value || {};
  if (!now || !phone.matches) return 'fade';
  if (!before || now.depth > before.depth) return now.move;
  return now.depth === before.depth ? 'fade' : 'none';
};
const leaving = () => {
  const { now, before } = step.value || {};
  if (!before || !phone.matches) return 'none';
  return !now || now.depth < before.depth ? before.move : 'hold';
};
const covered = ref(false); // leitor aberto e parado: as abas de baixo saem do desenho
const onEnter = async (el, done) => {
  await enter(el, entering());
  done();
  covered.value = layer.value?.depth === 2;
};
const onLeave = async (el, done) => {
  covered.value = false;
  el.style.zIndex = leaving() === 'hold' ? 0 : 5;
  await leave(el, leaving());
  done();
};
const mark = computed(() => {
  const i = main.findIndex((s) => s[0] === tab.value);
  return i < 0 ? main.length : i;
});
// Com o teclado aberto a barra sai do caminho em vez de subir junto
const typing = ref(false);
const kind = (el) => el?.matches?.('textarea, input:not([type=range]):not([type=file]):not([type=date])');
addEventListener('focusin', (e) => (typing.value = phone.matches && kind(e.target)));
addEventListener('focusout', () => setTimeout(() => (typing.value = phone.matches && kind(document.activeElement)), 60));
// Preenchido pela ligação com o outro aparelho
const link = computed(() => {
  const near = net.devices.filter((d) => d.agora).length;
  if (net.sending) return { title: 'Enviando', text: net.sending, on: true };
  if (app)
    return {
      title: net.name || 'Computador',
      text: { off: 'Não ligado', looking: 'Link guardado', linking: 'Procurando…', on: net.waiting ? net.waiting + ' na fila' : 'Em dia', away: 'Fora de alcance' }[net.state],
      on: net.state === 'on',
      alert: net.state === 'away' && net.waiting > 0,
    };
  return {
    title: 'Estúdio local',
    text: near ? (near > 1 ? near + ' celulares ligados' : 'Celular ligado') : 'Neste computador',
    on: near > 0 || !net.devices.length,
  };
});
const linked = computed(() => app && !['off', 'looking'].includes(net.state));
async function wipe(item) {
  if (linked.value && onlyHere(item) >= 0) {
    try {
      if (!(await confirmThere(item))) {
        dialog.value = '';
        return notify('O computador não tem mais este áudio. Ele vai subir de novo.');
      }
    } catch {
      if (!onlyHere(item)) return notify('Precisa do computador por perto para conferir antes de excluir.');
    }
  }
  dialog.value = '';
  if (net.state === 'on' && !app && (item.takes || item.kind)) await json('DELETE', '/api/itens/' + item.id);
  // Roteiro que o computador conhece some só daqui. O que nunca subiu sai dos dois lados: lá não há o que guardar
  await purge(item, linked.value && (item.takes ? onlyHere(item) >= 0 : onlyHere(item) === 0));
}
function purgeText(item) {
  if (linked.value) {
    const n = onlyHere(item);
    if (!n) return 'sai deste celular. No computador continua na lixeira.';
    if (n < 0 || !item.takes) return 'ainda não chegou ao computador. Excluir agora apaga a única cópia.';
    return `sai deste celular. ${n === 1 ? 'Um áudio ainda não chegou' : n + ' áudios ainda não chegaram'} ao computador, e excluir agora apaga a única cópia.`;
  }
  return net.folder
    ? 'sai do painel e não volta. O áudio que já chegou vai para .sistema/apagados: para liberar o espaço, apague lá. O que ainda está só no celular volta para a Lixeira.'
    : 'e os arquivos associados serão apagados. Essa ação é permanente.';
}
const count = computed(() => active.value.filter((p) => p.status === 'Revisar').length);
const name = ref(''),
  err = ref(''),
  file = ref(),
  modal = ref(),
  sheet = ref();
function key(e) {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k' && !busy.value && !dialog.value) {
    e.preventDefault();
    if (tab.value === 'links' || layer.value) go('scripts');
    setTimeout(() => document.querySelector('.pane.on input[type=search]')?.focus(), 90);
  }
}
// A tela de baixo volta a responder na hora; a folha termina de descer por cima, sem prender nada
const shown = ref('');
let turn = 0,
  sinking;
const from = () => (phone.matches ? { transform: ['translate3d(0,100%,0)', 'none'] } : { opacity: [0, 1], transform: ['scale(.97)', 'none'] });
const back = (f) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, [...v].reverse()]));
watch(dialog, async (val) => {
  const now = ++turn,
    was = shown.value && !sinking;
  name.value = '';
  err.value = '';
  if (val) {
    sinking?.cancel();
    sinking = null;
    modal.value.classList.remove('leaving');
    shown.value = val;
    await nextTick();
    if (now !== turn) return;
    if (!modal.value.open) modal.value.showModal();
    modal.value.querySelector('[autofocus]')?.focus();
    if (was) return;
    play(modal.value.querySelector('.veil'), { opacity: [0, 1] }, { duration: 180, easing: 'linear' });
    await play(sheet.value, from());
  } else if (was) {
    modal.value.close();
    modal.value.classList.add('leaving');
    play(modal.value.querySelector('.veil'), { opacity: [1, 0] }, { duration: 160, easing: 'linear' });
    const done = (sinking = sheet.value.animate(drag ? { transform: [`translate3d(0,${drag}px,0)`, 'translate3d(0,100%,0)'] } : back(from()), { ...slide, duration: slide.duration * 0.7, fill: 'forwards' }));
    await done.finished.catch(() => {});
    drag = 0;
    if (sinking !== done) return;
    sinking = null;
    shown.value = '';
    modal.value?.classList.remove('leaving');
  }
});
// Puxar a folha para baixo com o dedo também fecha
let drag = 0;
function pull(e) {
  if (!phone.matches || e.target.closest('button')) return;
  const y = e.clientY,
    t = performance.now(),
    el = sheet.value,
    grip = e.currentTarget;
  grip.setPointerCapture(e.pointerId);
  const move = (m) => {
    drag = Math.max(0, m.clientY - y);
    el.style.transform = `translate3d(0,${drag}px,0)`;
  };
  const end = () => {
    grip.removeEventListener('pointermove', move);
    grip.removeEventListener('pointerup', end);
    grip.removeEventListener('pointercancel', end);
    el.style.transform = '';
    if (drag > 90 || drag / (performance.now() - t) > 0.6) return (dialog.value = '');
    if (drag) el.animate({ transform: [`translate3d(0,${drag}px,0)`, 'none'] }, slide);
    drag = 0;
  };
  grip.addEventListener('pointermove', move);
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}
onMounted(() => window.addEventListener('keydown', key));
onBeforeUnmount(() => window.removeEventListener('keydown', key));
function add() {
  if (name.value.trim()) go('edit', create({ title: name.value.trim() }));
}
async function importFile(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const data = parse(await f.text());
    if (!data.length) throw Error('Use um título com # ou uma folha com ## 1 · Título.');
    const p = data
      .reverse()
      .map((d) => create(d))
      .at(-1);
    if (data.length === 1) go('edit', p);
    else go('scripts');
    notify(data.length === 1 ? 'Roteiro importado' : data.length + ' roteiros importados');
  } catch (x) {
    err.value = x.message;
  } finally {
    e.target.value = '';
  }
}
async function agentVersion(e) {
  const f = e.target.files[0];
  if (!f) return;
  try {
    const rows = parse(await f.text());
    if (rows.length !== 1) throw Error('Selecione um Markdown com apenas um roteiro.');
    checkpoint(target.value);
    target.value.versions.splice(1, 0, {
      ...rows[0],
      id: crypto.randomUUID(),
      by: 'Agente · arquivo',
      at: Date.now(),
    });
    open('history', target.value);
    await nextTick();
    historyIndex.value = 1;
  } catch (error) {
    err.value = error.message;
  }
}
const diff = computed(() => {
  const versions = target.value?.versions;
  if (!versions || !versions[historyIndex.value]) return [];
  const next = markdown(versions[historyIndex.value]).split('\n');
  const old = markdown(versions[historyIndex.value ? 0 : 1] || versions[0]).split('\n');
  return [
    ...old.filter((l) => l && !next.includes(l)).map((l) => '− ' + l),
    ...next.filter((l) => l && !old.includes(l)).map((l) => '+ ' + l),
  ];
});
function changeFolder(name) {
  folder(target.value, name);
  if (!name) revive(target.value);
  dialog.value = '';
  if (layer.value || current.value) go('scripts');
}
function restoreVersion(v) {
  checkpoint(target.value);
  Object.assign(target.value, scriptOf(v));
  checkpoint(target.value, 'Restauração');
  dialog.value = '';
  notify('Versão restaurada');
}
const historyIndex = ref(0);
watch(dialog, () => (historyIndex.value = 0));
</script>
<template>
  <div class="shell" :class="{ covered }">
    <aside>
      <button class="brand" @click="go('home')">
        <svg width="39" height="35" viewBox="0 0 42 36" fill="none">
          <path
            d="M3 12v12m7-18v23M17 3v30M24 10v16M31 5v20M38 10v7"
            stroke="currentColor"
            stroke-width="5"
            stroke-linecap="round"
          /></svg
        >{{ brand.nome }}
      </button>
      <nav>
        <template v-for="([id, label, icon], i) in sections" :key="id">
          <div v-if="i === 4 || i === 6" class="divider"></div>
          <button :class="{ active: tab === id }" @click="go(id)">
            <component :is="icon" :weight="tab === id ? 'fill' : 'regular'" />{{ label
            }}<b class="counter" v-if="id === 'queue' && count">{{ count }}</b>
          </button>
        </template>
      </nav>
      <div class="foot">
        <button @click="go('links')">
          <PhHardDrives /><span
            ><strong>Armazenamento</strong><small>{{ size(total) }} em arquivos</small></span
          ><PhCaretRight />
        </button>
        <div class="divider"></div>
        <button @click="go('links')">
          <span class="avatar"><PhMonitor /></span
          ><span
            ><strong>{{ link.title }}</strong><small><i class="dot" :data-on="link.on"></i>{{ link.text }}</small></span
          >
        </button>
      </div>
    </aside>
    <main>
      <section
        v-for="id in opened"
        :key="id"
        class="pane"
        :class="{ on: id === tab }"
        :inert="id !== tab || !!layer || undefined"
      >
        <div class="inner">
          <header class="top">
            <h1>{{ title(id) }}</h1>
            <label class="search" v-if="id !== 'links'"
              ><PhMagnifyingGlass /><input
                aria-label="Buscar"
                :value="id === tab ? search : ''"
                @input="search = $event.target.value"
                :placeholder="id === 'library' ? 'Buscar sons' : 'Buscar roteiros'"
                type="search" /><kbd v-if="!search">Ctrl K</kbd></label
            >
            <button v-if="!['library', 'links'].includes(id)" class="primary new" @click="open('new')">
              <PhPlus weight="bold" />Novo roteiro
            </button>
          </header>
          <div class="alerts" v-if="!online || (db.pending && !busy)">
            <div v-if="!online">Sem internet. Os dados ficam neste navegador.</div>
            <div v-if="db.pending && !busy" class="between">
              Gravação interrompida ou pendente.<button
                class="btn"
                @click="go('read', revive(homeForPending()))"
              >
                Recuperar áudio
              </button>
            </div>
          </div>
          <Library v-if="id === 'library'" />
          <Connections v-else-if="id === 'links'" :active="id === tab" />
          <Home v-else :page="id" :active="id === tab" />
        </div>
      </section>
      <div v-if="problem" class="problem" role="alert">
        {{ problem }}<button class="icon" aria-label="Fechar aviso" @click="problem = ''"><PhX /></button>
      </div>
      <nav class="tabbar" :class="{ away: typing }" :inert="!!layer || undefined" aria-label="Seções">
        <i class="mark" :style="{ '--i': mark }"></i>
        <button
          v-for="[id, label, icon] in main"
          :key="id"
          :class="{ active: tab === id }"
          :aria-current="tab === id ? 'page' : undefined"
          @click="go(id)"
        >
          <span><component :is="icon" :weight="tab === id ? 'fill' : 'regular'" /><b v-if="id === 'queue' && count">{{ count }}</b></span
          >{{ label }}
        </button>
        <button :class="{ active: mark === main.length }" @click="open('more')">
          <span><PhList :weight="mark === main.length ? 'bold' : 'regular'" /><i v-if="link.alert" class="dot" data-on="false"></i></span>Mais
        </button>
      </nav>
      <Transition :css="false" @enter="onEnter" @leave="onLeave">
        <section
          v-if="layer"
          :key="layer.key"
          class="pane layer"
          :class="{ reading: layer.depth === 2 }"
          :style="{ zIndex: layer.depth === 2 ? 8 : 3 }"
        >
          <Reader v-if="layer.depth === 2" :p="current" />
          <div v-else class="inner detail">
            <Editor v-if="page === 'edit'" :p="current" />
            <Review v-else :p="current" :t="selected" />
          </div>
        </section>
      </Transition>
    </main>
    <dialog ref="modal" @cancel.prevent="dialog = ''">
      <div class="veil" @click="dialog = ''"></div>
      <section v-if="shown" ref="sheet" class="modal-body">
        <div class="between grip" @pointerdown="pull">
          <h2>
            {{
              {
                new: 'Novo roteiro',
                options: target?.title,
                history: 'Histórico',
                purge: 'Excluir de vez?',
                more: 'Mais',
              }[shown]
            }}
          </h2>
          <button class="icon" aria-label="Fechar" @click="dialog = ''"><PhX /></button>
        </div>
        <div v-if="shown === 'more'" class="options">
          <button v-for="[id, label, icon] in rest" :key="id" :class="{ chosen: tab === id }" @click="go(id)">
            <component :is="icon" :weight="tab === id ? 'fill' : 'regular'" />{{ label }}
            <small v-if="id === 'links'"><i class="dot" :data-on="link.on"></i>{{ link.text }}</small>
          </button>
        </div>
        <form v-if="shown === 'new'" @submit.prevent="add" class="stack">
          <label
            >Título<input
              autofocus
              v-model="name"
              required
              maxlength="180"
              placeholder="Dê um título ao roteiro"
          /></label>
          <button class="primary" :disabled="!name.trim()">Criar roteiro <PhArrowRight /></button>
          <button class="btn" type="button" @click="file.click()">
            <PhUploadSimple />Importar Markdown
          </button>
          <input hidden type="file" ref="file" accept=".md,.markdown,.txt" @change="importFile" />
          <p v-if="err">{{ err }}</p>
        </form>
        <div v-if="shown === 'options'" class="options">
          <template v-if="!target.folder">
            <button @click="go('edit', target)"><PhPencilSimple />Editar roteiro</button>
            <button @click="go('read', target)"><PhMicrophone />Ler e gravar</button>
            <button @click="go('edit', duplicate(target))"><PhCopy />Duplicar</button>
            <button
              @click="
                checkpoint(target);
                open('history', target);
              "
            >
              <PhClock />Histórico
            </button>
            <button @click="file.click()"><PhUploadSimple />Comparar Markdown do agente</button>
            <input type="file" ref="file" hidden accept=".md,.txt" @change="agentVersion" /><small
              v-if="err"
              >{{ err }}</small
            >
            <button
              @click="
                exportScript(target);
                dialog = '';
              "
            >
              <PhDownloadSimple />Baixar Markdown
            </button>
            <button :disabled="db.pending?.project === target.id" @click="changeFolder('archive')">
              <PhArchive />Arquivar
            </button>
          </template>
          <button v-else @click="changeFolder('')"><PhArrowCounterClockwise />Restaurar</button>
          <button
            v-if="target.folder !== 'trash'"
            :disabled="db.pending?.project === target.id"
            class="danger"
            @click="changeFolder('trash')"
          >
            <PhTrash />Mover para a lixeira
          </button>
          <button v-else class="danger" :disabled="db.pending?.project === target.id" @click="open('purge', target)"><PhTrash />Excluir de vez</button>
        </div>
        <div v-if="shown === 'purge'" class="stack">
          <p>
            “{{ target.title || target.name }}”
            {{ purgeText(target) }}
          </p>
          <button
            class="primary"
            @click="
              wipe(target);
            "
          >
            Confirmar exclusão
          </button>
        </div>
        <div v-if="shown === 'history'" class="stack">
          <div class="versions">
            <button
              v-for="(v, i) in target.versions"
              :key="v.id"
              :class="{ chosen: i === historyIndex }"
              @click="historyIndex = i"
            >
              v{{ target.versions.length - i }} · {{ v.by }} · {{ stamp(v.at) }}
            </button>
          </div>
          <details v-if="diff.length" open>
            <summary>
              Mudanças de texto {{ historyIndex ? 'em relação à atual' : 'desde a anterior'
              }}<PhCaretDown />
            </summary>
            <pre>{{ diff.join('\n') }}</pre>
          </details>
          <details :open="!diff.length">
            <summary>Texto completo<PhCaretDown /></summary>
            <pre>{{ markdown(target.versions[historyIndex]) }}</pre>
          </details>
          <button class="primary" @click="restoreVersion(target.versions[historyIndex])">
            Restaurar esta versão
          </button>
        </div>
      </section>
    </dialog>
    <Transition name="toast"><div class="toast" :class="{ acts: toastAction }" v-if="toast" role="status">
      <span>{{ toast }}</span
      ><button v-if="toastAction" @click="toastAction.run()">{{ toastAction.name }}</button>
    </div></Transition>
  </div>
</template>
