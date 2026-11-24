<script setup lang="ts">
import type { SystemNode } from '@/domain/systemTree'

defineProps<{ node: SystemNode }>()
</script>

<template>
    <div v-if="node.value !== undefined" class="flex items-center justify-between gap-1 text-xs">
        <span class="text-muted font-mono">{{ node.label }}</span>
        <span class="text-default text-right break-all">{{ node.value }}</span>
    </div>
    <UCollapsible v-else>
        <UButton
            variant="ghost"
            size="sm"
            class="w-full justify-between px-0"
            trailing-icon="i-lucide-chevron-down"
            :aria-label="`Toggle ${node.label}`"
        >
            <span class="text-muted font-mono">{{ node.label }}</span>
        </UButton>
        <template #content>
            <div class="flex flex-col gap-1 pb-1.5 pl-1.5">
                <ReportDetailsSystemNode v-for="child in node.children" :key="child.key" :node="child" />
            </div>
        </template>
    </UCollapsible>
</template>
