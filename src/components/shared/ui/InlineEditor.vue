<script setup lang="ts">
/**
 * Inline body editor: seeds from `initial` on mount, emits `save(html)` or
 * `cancel`; the host owns the mutation.
 */
import { computed, ref } from 'vue'
import Editor from '@/components/shared/ui/Editor.vue'

const props = withDefaults(defineProps<{
    /** Initial HTML content - seeds the editor on mount (not reactive). */
    initial?: string
    /** True while the save mutation is in flight - disables cancel + save. */
    loading?: boolean
    placeholder?: string
}>(), {
    initial: '',
    loading: false,
    placeholder: 'Edit…',
})

const emit = defineEmits<{ save: [html: string]; cancel: [] }>()

const body = ref(props.initial)

/** Empty check from the editor's exposed `isEmpty`, the same source the submit guard uses. */
const editorEl = ref<{ isEmpty: boolean } | null>(null)
const isEmpty = computed(() => editorEl.value?.isEmpty ?? true)

function onSave() {
    if (props.loading || isEmpty.value) return
    emit('save', body.value)
}

function onCancel() {
    if (props.loading) return
    emit('cancel')
}
</script>

<template>
    <UChatPrompt
        :loading="loading"
        variant="outline"
        :rows="1"
        :max-rows="4"
        @submit="onSave"
        :ui="{ root: 'pb-1 gap-1' }"
    >
        <template #body>
            <Editor
                ref="editorEl"
                v-model="body"
                :placeholder="placeholder"
                :loading="loading"
                @submit="onSave"
            />

            <slot name="data" />

            <USeparator />

            <div class="flex justify-between gap-2 -mx-1.5">
                <UButton
                    size="xs"
                    variant="ghost"
                    icon="i-lucide-x"
                    label="Cancel"
                    aria-label="Cancel editing"
                    :disabled="loading"
                    :ui="{ base: 'rounded-md' }"
                    @click="onCancel"
                />
                <UButton
                    size="xs"
                    icon="i-lucide-save"
                    :loading="loading"
                    :disabled="isEmpty"
                    label="Save"
                    aria-label="Save changes"
                    :ui="{ base: 'rounded-md' }"
                    @click="onSave"
                />
            </div>
        </template>
    </UChatPrompt>
</template>
