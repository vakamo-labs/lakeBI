<template>
  <!-- eslint-disable-next-line vue/no-v-html -- sanitized with DOMPurify -->
  <div class="lb-text" v-html="html" />
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

const props = defineProps<{ text: string }>();
const html = computed(() => DOMPurify.sanitize(marked.parse(props.text ?? '', { async: false }) as string));
</script>

<style scoped>
.lb-text {
  height: 100%;
  overflow: auto;
}
.lb-text :deep(h1) {
  font-size: 1.5rem;
  margin: 0;
}
.lb-text :deep(h2) {
  font-size: 1.2rem;
  margin: 0;
}
.lb-text :deep(p) {
  margin: 0 0 0.5em;
}
</style>
