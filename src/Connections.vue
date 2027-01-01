<script setup>
import { ref, computed, onMounted, onBeforeUnmount, watch } from 'vue';
import { size, stamp } from './script';
import { db, total, notify, isExample } from './store';
import { exportFolder } from './export';
import { app, downloads, native } from './native';
import { link, state, json, pair, forget, unlink, freeable, free, syncNow } from './sync';
import { play, snap } from './motion';
const props = defineProps({ active: Boolean });
const pc = computed(() => !app && link.state !== 'off');

/* ---- no computador: chamar um celular ---- */
const invite = ref(null),
  left = ref(0),
  copied = ref(false),
  arrived = ref(''),
  error = ref(''),
  card = ref();
let clock, known;
async function call() {
  error.value = arrived.value = '';
  try {
    known = new Set(link.devices.map((d) => d.id));
    invite.value = (await json('POST', '/api/convite')).data;
    clearInterval(clock);
    tick();
    clock = setInterval(tick, 1500);
  } catch (e) {
    error.value = e.message;
  }
}
async function tick() {
  left.value = Math.max(0, Math.ceil((invite.value.ate - Date.now()) / 60000));
  await state().catch(() => {});
  const fresh = link.devices.find((d) => !known.has(d.id));
  if (fresh) {
    arrived.value = fresh.nome;
    close();
    notify(fresh.nome + ' ligado');
  } else if (!left.value) close();
}
function close() {
  clearInterval(clock);
  invite.value = null;
}
async function cancel() {
  close();
  await json('DELETE', '/api/convite').catch(() => {});
}
async function copyLink() {
  try {
    await navigator.clipboard.writeText(invite.value.texto);
  } catch {
    // sem permissão da área de transferência: copia pelo campo selecionado
    const el = card.value.querySelector('.code');
    getSelection().selectAllChildren(el);
    document.execCommand('copy');
  }
  copied.value = true;
  setTimeout(() => (copied.value = false), 2500);
}
async function cut(d) {
  await json('DELETE', '/api/aparelhos/' + d.id);
  await state();
  notify(d.nome + ' desligado');
}
const openFolder = () => json('POST', '/api/pasta').catch((e) => notify(e.message));
watch(
  () => props.active,
  (on) => on && pc.value && state().catch(() => {}),
);

/* ---- no celular: achar o computador ---- */
const typed = ref(''),
  address = ref(''),
  code = ref(''),
  trying = ref(false);
async function join(text, where) {
  if (!text?.trim() || trying.value) return;
  trying.value = true;
  error.value = '';
  try {
    await pair(text.trim(), where?.trim());
    typed.value = code.value = address.value = '';
  } catch (e) {
    error.value = e.message;
  } finally {
    trying.value = false;
  }
}
native.colou = (text) => {
  typed.value = text;
  text.trim() ? join(text) : (error.value = 'Nada copiado. Copie o link no computador e mande para este celular.');
};
native.semCamera = () => (error.value = 'Sem acesso à câmera. Use o link.');
native.leu = (text) => join(text);
const spare = ref(0);
const measure = async () => (spare.value = ['off', 'looking'].includes(link.state) ? 0 : (await freeable()).reduce((n, t) => n + t.bytes, 0));
watch(() => [link.at, props.active], () => app && props.active && measure(), { immediate: true });
async function release() {
  try {
    notify(size(await free()) + ' liberados');
  } catch {
    notify('Precisa do computador por perto para conferir antes de apagar.');
  }
  measure();
}

/* ---- cópia e espaço ---- */
const supported = app || 'showDirectoryPicker' in window;
const copying = ref(false),
  message = ref(''),
  space = ref('');
async function backup() {
  copying.value = true;
  message.value = '';
  try {
    const parent = app ? downloads() : await window.showDirectoryPicker({ mode: 'readwrite' });
    const folder = await exportFolder(parent);
    message.value = 'Cópia verificada em ' + (app ? 'Downloads, pasta ' : '') + folder;
  } catch (e) {
    if (e.name !== 'AbortError') message.value = 'Falha na cópia. ' + e.message;
  } finally {
    copying.value = false;
  }
}
const samples = computed(() => db.projects.filter(isExample));
function clean() {
  const out = new Set(samples.value.map((p) => p.id));
  db.projects = db.projects.filter((p) => !out.has(p.id));
  notify('Exemplos retirados');
}
onMounted(async () => {
  const stats = await navigator.storage?.estimate();
  if (app) space.value = size(app.livre());
  else if (stats) space.value = size(stats.quota - stats.usage);
});
onBeforeUnmount(() => clearInterval(clock));
const pop = (el) => play(el, { opacity: [0, 1], transform: ['scale(.94)', 'none'] }, snap);
</script>
<template>
  <div class="connections">
    <!-- Celular -->
    <template v-if="app">
      <section v-if="link.state === 'off'" class="stack join">
        <h2>Ligar ao computador</h2>
        <p>
          No painel do computador, abra <strong>Conexões</strong> e toque em <strong>Ligar um celular</strong>. Recebeu
          um link? Copie e toque em <strong>Colar o link</strong>.
        </p>
        <button class="primary big" :disabled="trying" @click="app.lerQR()"><PhQrCode />Ler o QR Code</button>
        <button class="btn big" :disabled="trying" @click="app.colar()">
          <PhClipboardText />{{ trying ? 'Procurando o computador…' : 'Colar o link' }}
        </button>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
        <details>
          <summary>Digitar à mão<PhCaretDown /></summary>
          <form class="stack" @submit.prevent="join(code, address)">
            <label>Endereço<input v-model="address" placeholder="192.168.0.10:4819" autocapitalize="off" /></label>
            <label>Código<input v-model="code" placeholder="ABCDE-12345" autocapitalize="characters" /></label>
            <button class="btn" :disabled="trying || !code || !address">Ligar</button>
          </form>
        </details>
      </section>
      <section v-else-if="link.state === 'looking'" class="stack">
        <h2>Link guardado</h2>
        <p>
          {{ link.why }} O link continua guardado e o celular liga sozinho quando alcançar o computador. Pode usar o
          aplicativo normalmente.
        </p>
        <div class="row wrap">
          <button class="btn" @click="syncNow()"><PhArrowsClockwise />Tentar agora</button>
          <button class="btn danger" @click="forget">Esquecer o link</button>
        </div>
      </section>
      <section v-else class="stack">
        <div class="peer">
          <span class="badge" :data-state="link.state"><PhMonitor /></span>
          <div class="grow">
            <strong>{{ link.name || 'Computador' }}</strong>
            <small v-if="link.state === 'on'">{{
              link.sending
                ? `Enviando ${link.sending}, ${Math.floor(link.progress * 100)}%. Deixe o aplicativo aberto até aparecer “tudo enviado”.`
                : link.waiting
                  ? link.waiting + ' na fila para enviar'
                  : 'Em dia, tudo enviado'
            }}</small>
            <small v-else-if="link.state === 'away'"
              >Fora de alcance. {{ link.why }}
              {{ link.waiting ? (link.waiting > 1 ? link.waiting + ' gravações esperando' : '1 gravação esperando') + ' o computador.' : 'Volta sozinho quando alcançar.' }}</small
            >
            <small v-else>Procurando…</small>
          </div>
          <button class="icon" aria-label="Sincronizar agora" @click="syncNow()"><PhArrowsClockwise /></button>
        </div>
        <div class="bar" v-if="link.sending"><i :style="{ transform: `scaleX(${link.progress})` }"></i></div>
        <div class="row wrap">
          <button v-if="link.state === 'away'" class="btn" :disabled="trying" @click="app.colar()">
            <PhClipboardText />{{ trying ? 'Procurando o computador…' : 'Colar o link' }}
          </button>
          <button v-if="spare" class="btn" @click="release">Liberar {{ size(spare) }} já enviados</button>
          <button class="btn danger" @click="unlink">Desligar</button>
        </div>
        <p v-if="error" class="alert" role="alert">{{ error }}</p>
      </section>
    </template>

    <!-- Computador -->
    <section v-else-if="pc" class="stack">
      <h2><PhDevices />Celular</h2>
      <Transition :css="false" @enter="pop">
        <div v-if="invite" ref="card" class="invite">
          <svg :viewBox="`-3 -3 ${invite.lado + 6} ${invite.lado + 6}`" role="img" aria-label="QR Code para ligar o celular">
            <path :d="invite.desenho" />
          </svg>
          <div class="stack">
            <h3>No celular, abra Mais, Conexões</h3>
            <p>Leia este QR Code, ou copie o link, mande para o celular e toque em <strong>Colar o link</strong>.</p>
            <button class="primary" @click="copyLink">
              <PhCheck v-if="copied" /><PhCopy v-else />{{ copied ? 'Link copiado' : 'Copiar link' }}
            </button>
            <p class="small">
              Vale por {{ left }} min e liga um celular só. Se o Windows perguntar, marque redes privadas e públicas e
              permita.
            </p>
            <details>
              <summary>Digitar à mão<PhCaretDown /></summary>
              <p>
                Endereço <code>{{ invite.endereco || 'sem rede' }}</code> Código <code>{{ invite.codigo }}</code>
              </p>
            </details>
            <span class="code">{{ invite.texto }}</span>
            <button class="btn" @click="cancel">Cancelar</button>
          </div>
        </div>
      </Transition>
      <p v-if="arrived && !invite"><strong>{{ arrived }}</strong> ligado. Os roteiros já estão indo para lá.</p>
      <p v-if="error" class="alert" role="alert">{{ error }}</p>
      <div v-for="d in link.devices" :key="d.id" class="peer">
        <span class="badge" :data-state="d.agora ? 'on' : 'away'"><PhDeviceMobile /></span>
        <div class="grow">
          <strong>{{ d.nome }}</strong
          ><small>{{ d.agora ? 'Ligado agora' : d.vistoEm ? 'Visto em ' + stamp(d.vistoEm) : 'Ainda não falou' }}</small>
        </div>
        <button class="btn" @click="cut(d)">Desligar</button>
      </div>
      <button v-if="!invite" :class="link.devices.length ? 'btn' : 'primary'" @click="call">
        <PhQrCode />Ligar um celular
      </button>
    </section>

    <section v-if="pc" class="line stack">
      <h2><PhFolder />Arquivos</h2>
      <p>
        Roteiros e gravações ficam em <code>{{ link.folder }}</code>
      </p>
      <p>Um texto <strong>.md</strong> posto na pasta <strong>Entrada</strong> vira roteiro aqui e no celular.</p>
      <div class="row wrap">
        <button class="btn" @click="openFolder"><PhFolder />Abrir a pasta</button>
      </div>
    </section>

    <section class="line stack">
      <h2><PhHardDrives />{{ app ? 'Neste celular' : 'Neste navegador' }}</h2>
      <p>
        {{ size(total) }} em gravações e sons · {{ space }} livres.
        {{
          app
            ? 'Desinstalar o aplicativo apaga o que ainda não foi para o computador.'
            : pc
              ? ''
              : 'Limpar os dados do site apaga a biblioteca local.'
        }}
      </p>
      <div class="row wrap">
        <button v-if="supported" class="btn" :disabled="copying || !!db.pending" @click="backup">
          <PhDownloadSimple />{{ copying ? 'Copiando…' : app ? 'Copiar para Downloads' : 'Copiar para uma pasta' }}
        </button>
        <button v-if="samples.length" class="btn" @click="clean">Tirar os {{ samples.length }} exemplos</button>
      </div>
      <p role="status" v-if="message">{{ message }}</p>
    </section>
  </div>
</template>
