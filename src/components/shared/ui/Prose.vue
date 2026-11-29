<script setup lang="ts">
/**
 * Renders rich-text HTML the backend already sanitized; `.redline-prose` carries
 * the styling on both surfaces.
 */
defineProps<{ html?: string | null }>()
</script>

<template>
    <div class="redline-prose" v-html="html ?? ''" />
</template>
