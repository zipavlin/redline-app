<script setup lang="ts">
/**
 * Atom NodeView for the highlight node: the quoted page text (never editable), a
 * left-border quote look, a reselect button and a hover X that removes the node.
 * The rendered content is explicitly non-selectable so the placeholder never looks
 * browser-selected; the atom itself can still be NodeSelection'd (ring).
 */
import { computed } from 'vue'
import { NodeViewWrapper, nodeViewProps } from '@tiptap/vue-3'

const props = defineProps(nodeViewProps)

const text = computed(() => (props.node.attrs.text as string | undefined) ?? '')
const display = computed(() => (props.node.attrs.display as string | undefined) || text.value)
const canReselect = computed(() => Boolean((props.extension.options as { reselect?: boolean }).reselect))
function reselect() {
    // The host (composer) owns the reset + capture arming; editors without a listener ignore it.
    const emitter = props.editor as unknown as { emit(event: string, payload: { editor: unknown; pos?: number }): void }
    emitter.emit('highlight:reselect', { editor: props.editor, pos: props.getPos() })
}
</script>

<template>
    <NodeViewWrapper
        as="div"
        data-component="highlight-node"
        contenteditable="false"
        class="group relative my-1 rounded-md border-l-4 border-primary bg-elevated/70 px-3 py-2 pr-16 text-sm select-none"
        :class="selected ? 'ring-2 ring-primary' : ''"
    >
        <p v-if="text" class="whitespace-pre-wrap break-words text-default select-none">{{ display }}</p>
        <p v-else class="text-xs italic text-muted select-none">Select text on the page to highlight</p>

        <UButton
            v-if="canReselect"
            class="absolute right-7 top-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-refresh-ccw"
            aria-label="Select text again"
            @click.stop="reselect()"
        />
        <UButton
            class="absolute right-1 top-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
            size="xs"
            color="neutral"
            variant="ghost"
            icon="i-lucide-x"
            aria-label="Remove highlight"
            @click.stop="deleteNode()"
        />
    </NodeViewWrapper>
</template>
