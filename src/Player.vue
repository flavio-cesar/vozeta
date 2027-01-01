<script setup>
import { computed, onMounted, onBeforeUnmount, ref, watch } from 'vue';
import { playAt, peaks } from './audio';
import { time } from './script';
const props = defineProps({
  audio: Object,
  autoplay: Boolean,
  start: { default: 0 },
  end: Number,
  marks: Array,
});
const emit = defineEmits(['cursor']);
const cursor = ref(props.start),
  playing = ref(false);
const length = computed(() => props.audio.pcm.length / props.audio.rate);
const limit = computed(() => props.end ?? length.value);
const bars = computed(() => peaks(props.audio, 180));
let track, frame;
function stop() {
  track?.stop();
  track = null;
  cancelAnimationFrame(frame);
  playing.value = false;
}
function update() {
  if (track) {
    cursor.value = Math.min(limit.value, track.time());
    frame = requestAnimationFrame(update);
  }
}
function play(at) {
  stop();
  cursor.value = at >= limit.value || at < props.start ? props.start : at;
  track = playAt(props.audio, cursor.value, limit.value, () => {
    stop();
    cursor.value = limit.value;
  });
  playing.value = true;
  update();
}
function seek(x) {
  const pos = Math.max(props.start, Math.min(limit.value, +x));
  if (playing.value) play(pos);
  else cursor.value = pos;
}
watch(cursor, (x) => emit('cursor', x));
watch(
  () => [props.start, props.end],
  () => {
    stop();
    cursor.value = props.start;
  },
);
watch(
  () => props.audio,
  () => {
    if (playing.value) play(cursor.value);
    else seek(cursor.value);
  },
);
onMounted(() => {
  if (props.autoplay) play(props.start);
});
onBeforeUnmount(stop);
defineExpose({ play, stop, cursor });
</script>
<template>
  <div class="player">
    <button
      class="round"
      :aria-label="playing ? 'Pausar áudio' : 'Ouvir áudio'"
      @click="playing ? stop() : play(cursor)"
    >
      <PhPause v-if="playing" weight="fill" /><PhPlay v-else weight="fill" />
    </button>
    <div class="grow">
      <div class="wave">
        <div v-memo="[bars, start, limit]" class="bars">
          <i
            v-for="(h, j) in bars"
            :key="j"
            :style="{ transform: `scaleY(${h / 100})` }"
            :class="{ cut: j / 180 < start / length || j / 180 > limit / length }"
          ></i>
        </div>
        <div class="bars done" :style="{ clipPath: `inset(0 ${100 - (cursor / length) * 100}% 0 ${(start / length) * 100}%)` }">
          <i v-for="(h, j) in bars" v-memo="[h]" :key="j" :style="{ transform: `scaleY(${h / 100})` }"></i>
        </div>
        <span
          v-for="mark in marks?.filter((x) => x.at != null)"
          :key="mark.id"
          :style="{ left: (mark.at / length) * 100 + '%' }"
        ></span>
        <input
          aria-label="Posição no áudio"
          type="range"
          min="0"
          :max="length"
          step=".01"
          :value="cursor"
          @input="seek($event.target.value)"
        />
      </div>
      <div class="between small">
        <span>{{ time(cursor) }}</span><span>{{ time(limit) }}</span>
      </div>
    </div>
  </div>
</template>
