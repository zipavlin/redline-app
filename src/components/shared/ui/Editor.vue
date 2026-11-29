<script setup lang="ts">
/**
 * Shared TipTap editor: `/` suggestions, `@` mentions, bubble toolbar, link popover
 * and Ctrl/⌘+Enter submit. The model is an HTML string; the host owns the outer
 * wrapper and the submit button.
 */
import { computed, nextTick, onUnmounted, ref, watch } from 'vue'
import type { Editor as TipTapEditor, FocusPosition } from '@tiptap/vue-3'
import type { EditorProps } from '@tiptap/pm/view'
import type { EditorMentionMenuItem, EditorSuggestionMenuItem, EditorToolbarItem, EditorCustomHandlers } from '@nuxt/ui'
import { isHtmlEmpty } from '@/core/text'
import { pickPastedImage } from '@/core/capture/paste'
import { useStore } from '@/composables/useStore'
import { capabilitiesFor } from '@/domain/capabilities'
import { useUserMentionSearch } from '@/resources/user/queries'
import EditorLinkPopover from '@/components/shared/ui/EditorLinkPopover.vue'
import { HighlightNode } from '@/components/shared/ui/editor/highlightNode'
import {
    commandsSuggestionItems,
    insertsSuggestionItems,
    linkToolbarItems,
    listsSuggestionItems,
    marksToolbarItems,
} from '@/components/shared/ui/editor'

const props = withDefaults(defineProps<{
    placeholder?: string
    loading?: boolean
    autofocus?: FocusPosition
    suggestionItems?: EditorSuggestionMenuItem[][]
    toolbarItems?: EditorToolbarItem[][]
    handlers?: EditorCustomHandlers
    /**
     * Optional clipboard-image hook: when the user pastes an image file, the file is
     * handed here instead of ProseMirror's default handling. Return `false` to let
     * the default paste behaviour run (text/other content still lands in the editor).
     * With no handler passed, pasted images behave exactly as before (default PM
     * handling, no images inserted - the `image` extension is disabled).
     */
    handleImagePaste?: (file: File) => boolean | void
    /**
     * Enable the `@` mention autocomplete (server-searched). Guests never get the
     * menu - the capability row denies it, and `GET /user` requires auth - but the
     * TipTap mention extension stays inert, so bodies already containing mention
     * nodes still render.
     */
    mention?: boolean
    /** Composer reselect: lets the highlight NodeView ask the host to arm page capture. */
    onHighlightReselect?: (editor: TipTapEditor, pos?: number) => void
}>(), {
    placeholder: '',
    loading: false,
    autofocus: 'end',
    toolbarItems: () => [marksToolbarItems, linkToolbarItems],
    mention: true,
})

const emit = defineEmits<{ submit: [] }>()

const body = defineModel<string>({ default: '' })
const rootEl = ref<HTMLElement | null>(null)
// UEditor exposes its TipTap instance; the host uses it to move the caret after a prefill.
const ueditor = ref<{ editor?: TipTapEditor } | null>(null)
const focusEndRequested = ref(false)
const store = useStore()
const searchMentions = useUserMentionSearch()
const mentionItems = ref<EditorMentionMenuItem[]>([])
// The term of the latest issued search - guards against out-of-order responses.
let latestMentionTerm = ''

const isEmpty = computed(() => isHtmlEmpty(body.value))
const showMentionMenu = computed(() => props.mention && capabilitiesFor(store.auth.user?.role).mention)
/** Composers without a highlight handler (comment/video/annotation) get no dead menu item. */
const resolvedSuggestionItems = computed(() => props.suggestionItems ?? [
    listsSuggestionItems,
    insertsSuggestionItems.filter(item => item.kind !== 'highlight' || !!props.handlers?.highlight),
    commandsSuggestionItems,
])
/** Reselect is opt-in per editor: only the composer passes the handler. */
const highlightExtensions = computed(() => [HighlightNode.configure({ reselect: !!props.onHighlightReselect })])

function focusEnd() {
    focusEndRequested.value = true
    void focusEndWhenReady()
}

async function focusEndWhenReady() {
    await nextTick()
    const editor = ueditor.value?.editor
    if (!editor) return
    focusEndRequested.value = false
    editor.chain().focus('end').run()
}

watch(() => ueditor.value?.editor, editor => {
    if (editor && focusEndRequested.value) void focusEndWhenReady()
}, { immediate: true })

interface ReselectEmitter {
    on(event: string, callback: (payload: { editor: TipTapEditor; pos?: number }) => void): void
    off(event: string, callback: (payload: { editor: TipTapEditor; pos?: number }) => void): void
}

function forwardHighlightReselect({ editor, pos }: { editor: TipTapEditor; pos?: number }) {
    props.onHighlightReselect?.(editor, pos)
}

watch(() => ueditor.value?.editor, (editor, previous) => {
    ;(previous as unknown as ReselectEmitter | undefined)?.off('highlight:reselect', forwardHighlightReselect)
    ;(editor as unknown as ReselectEmitter | undefined)?.on('highlight:reselect', forwardHighlightReselect)
}, { immediate: true })

onUnmounted(() => {
    ;(ueditor.value?.editor as unknown as ReselectEmitter | undefined)?.off('highlight:reselect', forwardHighlightReselect)
})

defineExpose({ isEmpty, focusEnd })

/**
 * Render the suggestion menu in the widget's in-shadow portal target: the editor's
 * parent is clipped by the report/comment `overflow`, and appending to `document.body`
 * in the widget would escape the shadow root and lose all Tailwind styling. The
 * dashboard has no shadow root, so there it falls back to <body>.
 */
function resolveSuggestionContainer(): HTMLElement {
    const root = rootEl.value?.getRootNode() as ParentNode | undefined
    const portal = root?.querySelector?.('[data-redline-portal]') as HTMLElement | null
    return portal ?? document.body
}

/**
 * Feed the debounced server search into the mention menu, ignoring results for a
 * superseded term. The previous items stay on screen deliberately: the menu runs with
 * `ignore-filter`, so an emptied list would close it mid-typing and let Enter insert a
 * newline instead of a mention.
 */
async function onMentionSearch(term: string): Promise<void> {
    latestMentionTerm = term
    const rows = await searchMentions(term)
    if (term !== latestMentionTerm) return
    mentionItems.value = rows.map((row) => ({
        id: row.id,
        label: row.name ?? row.id,
        avatar: { alt: row.name ?? '' },
    }))
}

/** Seed the bare-`@` list so it opens at once and Enter picks a candidate instead of a newline. */
watch(showMentionMenu, (show) => {
    if (show && mentionItems.value.length === 0) void onMentionSearch('')
}, { immediate: true })

/** The editor swallows key events before any host wrapper, so wire Ctrl/⌘+Enter straight into ProseMirror. */
const editorProps: EditorProps = {
    handleKeyDown(_view, event) {
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
            event.preventDefault()
            if (!props.loading && !isEmpty.value) emit('submit')
            return true
        }
        return false
    },
    /**
     * Pasted images must not reach ProseMirror (the `image` extension is off), so hand
     * any image file to the host; `false` lets the default paste run.
     */
    handlePaste(_view, event) {
        const file = pickPastedImage(event.clipboardData?.items ?? [])
        if (!file || !props.handleImagePaste) return false
        return props.handleImagePaste(file) !== false
    },
}
</script>

<template>
    <div ref="rootEl" class="relative w-full">
        <UEditor
            ref="ueditor"
            v-model="body"
            v-slot="{ editor }"
            :autofocus="autofocus"
            :placeholder="placeholder"
            :image="false"
            :editor-props="editorProps"
            :extensions="highlightExtensions"
            :handlers="handlers"
            :starter-kit="{
                heading: false,
                dropcursor: {
                    color: 'var(--ui-primary)',
                    width: 2
                },
                link: {
                    openOnClick: false
                }
            }"
            class="w-full text-sm leading-1 text-(--ui-text)"
            :class="{'pr-8': !isEmpty}"
        >
            <UEditorSuggestionMenu :editor="editor" :items="resolvedSuggestionItems" :append-to="resolveSuggestionContainer" />
            <UEditorMentionMenu
                v-if="showMentionMenu"
                :editor="editor"
                :items="mentionItems"
                :ignore-filter="true"
                :limit="8"
                :append-to="resolveSuggestionContainer"
                plugin-key="mentionMenu"
                @update:search-term="onMentionSearch"
            />
            <UEditorToolbar layout="bubble" :editor="editor" :items="toolbarItems">
                <template #link>
                    <EditorLinkPopover :editor="editor" />
                </template>
            </UEditorToolbar>
        </UEditor>

        <!-- In-editor overlay area for a floating action (e.g. the comment send button). -->
        <slot :is-empty="isEmpty" />
    </div>
</template>