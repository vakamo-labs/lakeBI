<template>
  <v-alert type="warning" variant="tonal" density="compact" class="lb-pp" data-test="page-problem" :title="error.headline">
    <div v-if="error.explanation !== error.headline" class="lb-pp__text">{{ rest }}</div>
    <div class="mt-1">
      <a v-if="error.raw" href="#" class="lb-pp__more" @click.prevent="open = !open">{{ open ? 'Hide' : 'Show' }} what the engine reported</a>
    </div>
    <pre v-if="open && error.raw" class="lb-pp__raw">{{ error.raw }}</pre>
  </v-alert>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { VAlert } from 'vuetify/components';
import type { SplitError } from '../engine/errors';

const props = defineProps<{ error: SplitError }>();
const open = ref(false);
/** The explanation after its first sentence (the headline is the title). */
const rest = computed(() => props.error.explanation.slice(props.error.headline.replace(/…$/, '').length).trim());
</script>

<style scoped>
.lb-pp {
  flex: none;
  margin: 0 0 8px;
}
.lb-pp__text {
  font-size: 13px;
  white-space: pre-wrap;
}
.lb-pp__more {
  font-size: 12px;
  color: inherit;
  opacity: 0.8;
}
.lb-pp__raw {
  margin-top: 6px;
  font-size: 11.5px;
  white-space: pre-wrap;
  word-break: break-word;
  opacity: 0.8;
}
</style>
