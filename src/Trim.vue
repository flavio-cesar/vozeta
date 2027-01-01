<script setup>
const { trim, duration } = defineProps({ trim: Object, duration: Number });
const fmt = (n) => Number(n).toFixed(2).replace('.', ',') + ' s';
</script>
<template>
  <div class="trim">
    <label
      >Início · {{ fmt(trim.start)
      }}<input
        aria-label="Início"
        type="range"
        min="0"
        :max="duration"
        step="0.01"
        :value="trim.start"
        @input="trim.start = Math.max(0, Math.min(trim.end - 0.01, +$event.target.value))"
    /></label>
    <label
      >Fim · {{ fmt(trim.end)
      }}<input
        aria-label="Fim"
        type="range"
        min="0"
        :max="duration"
        step="0.01"
        :value="trim.end"
        @input="trim.end = Math.min(duration, Math.max(trim.start + 0.01, +$event.target.value))"
    /></label>
    <button
      class="btn"
      @click="
        trim.start = 0;
        trim.end = duration;
      "
    >
      Redefinir
    </button>
  </div>
</template>
