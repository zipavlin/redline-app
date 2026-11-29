<script setup lang="ts">
/**
 * Footer-styled priority popover for the widget create flows: picking closes only this
 * popover, never the surrounding modal. The parent owns the value.
 */
import { computed } from 'vue'
import { PRIORITIES, priorityColor, priorityLabel, type Priority } from '@/domain/priority'

const model = defineModel<Priority>({ default: 'normal' })

const popoverOpen = defineModel<boolean>('open', { default: false })

const triggerColor = computed(() => priorityColor(model.value))

function select(priority: Priority) {
    popoverOpen.value = false
    if (priority === model.value) return
    model.value = priority
}
</script>

<template>
    <UPopover
        v-model:open="popoverOpen"
        :content="{ side: 'top', align: 'start' }"
        arrow
    >
        <UTooltip :text="`Priority: ${model}`" arrow>
            <UButton
                :color="triggerColor"
                :variant="['high', 'critical'].includes(model) ? 'subtle' : 'ghost'"
                size="sm"
                square
                icon="i-lucide-flag"
                :aria-label="`Priority: ${model}`"
            />
        </UTooltip>
        <template #content>
            <div class="flex flex-col p-1 gap-1">
                <UButton
                    v-for="option in PRIORITIES"
                    :key="option"
                    :color="priorityColor(option)"
                    :variant="option === model ? 'soft' : 'ghost'"
                    :label="priorityLabel(option)"
                    size="sm"
                    class="justify-start"
                    @click="select(option)"
                />
            </div>
        </template>
    </UPopover>
</template>
