<script setup lang="ts">
/**
 * New-report composer - anchored to the pending pin (UPopover reference + virtual
 * element), with an inline screenshot attach and a rich-text body (UEditor).
 */
import { computed, inject, nextTick, onUnmounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import type { Editor as TipTapEditor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { useStore } from '@/composables/useStore'
import type { WidgetStore } from '@/store/widget'
import { allows, capabilitiesFor } from '@/domain/capabilities'
import type { WalkthroughControls } from '@/composables/useWalkthrough'
import { usePinAnchor } from '@/composables/usePinAnchor'
import { getPinCoordinates } from '@/core/pin'
import { isHtmlEmpty } from '@/core/text'
import { captureTextSelection } from '@/core/text-selection'
import { collectSystemSections } from '@/core/system'
import { findEmptyHighlight, highlightNodeHTML } from '@/components/shared/ui/editor/highlightNode'
import { pageToViewport, pinToElementPixels, pinToPagePixels } from '@/domain/pin'
import { useCreateReport } from '@/resources/report/mutations'
import { useAssignCreatedReportMembers } from '@/resources/report/mentions'
import type { Priority } from '@/domain/priority'
import { ScreenshotCapture } from '@/core/capture/screenshot'
import Editor from '@/components/shared/ui/Editor.vue'
import MemberPopover from '@/components/shared/report/MemberPopover.vue'
import DuePopover from '@/components/shared/report/DuePopover.vue'
import PriorityPopover from '@/components/shared/report/PriorityPopover.vue'
import TourCard from '@/components/widget/walkthrough/TourCard.vue'
import {
    commandsSuggestionItems,
    insertsSuggestionItems,
    listsSuggestionItems,
} from '@/components/shared/ui/editor'
import type { EditorCustomHandlers, EditorSuggestionMenuItem } from '@nuxt/ui'
import { useToast } from '@nuxt/ui/composables/useToast'

const store = useStore<WidgetStore>()
const tour = inject<WalkthroughControls | null>('walkthrough', null)
const toast = useToast()

// State
const body = ref('')
const submitting = ref(false)
const priority = ref<Priority>('normal')
const thumbnailUrl = ref('')
const screenshotCapture = shallowRef<ScreenshotCapture>(new ScreenshotCapture())
const createReport = useCreateReport()
const { assign } = useAssignCreatedReportMembers()
const scrollTick = ref(0)
const isPasting = ref(false)
// Draft member selection - kept local, only persisted after the report exists.
const selectedMemberIds = ref<string[]>([])
const isMembersOpen = ref(false)
// Draft deadline; the control is hidden for a role without the UPDATE reach.
const selectedDueAt = ref<string | null>(null)
const isDueOpen = ref(false)
// Host callback sections, collected once when the composer opens.
const system = ref<Record<string, unknown>>({})
// The composer popover closes on an outside pointerdown, which fires before a nested
// popover's option click - keep it non-dismissible while any nested popover is open.
const isPriorityOpen = ref(false)
// Highlight-node capture: the modal stays open and the next page selection fills the node.
const isCapturingHighlight = ref(false)
const highlightEditor = shallowRef<TipTapEditor | null>(null)
const composerEditor = useTemplateRef<{ focusEnd: () => void }>('composer-editor')
let reselectBackup: { pos: number; attrs: Record<string, unknown> } | null = null

const customHandlers = {
    highlight: {
        canExecute: () => true,
        isActive: () => false,
        isDisabled: () => false,
        execute: (editor) => ({
            run: () => {
                const existing = findEmptyHighlight(editor.state.doc)
                if (existing !== null) {
                    editor.chain().focus().setNodeSelection(existing).run()
                } else {
                    editor.chain().focus().insertContent({ type: 'highlight', attrs: { text: '', occurrence: 0, display: '' } }).run()
                }
                const selection = editor.state.selection
                if (selection instanceof NodeSelection && selection.node.type.name === 'highlight') {
                    editor.commands.setTextSelection(Math.min(selection.to + 1, editor.state.doc.content.size))
                }
                highlightEditor.value = editor
                isCapturingHighlight.value = true
            },
        }),
    },
    /**
     * The suggestion menu / toolbar invoke `execute(editor, cmd).run()`, so execute
     * must return a runnable (a TipTap chain). Our screenshot actions aren't editor
     * commands, so return a minimal `{ run }` wrapper instead of a Promise.
     */
    attachScreenshot: {
        canExecute: () => !thumbnailUrl.value,
        execute: () => ({ run: () => { void attachScreenshot() } }),
        isActive: () => !!thumbnailUrl.value,
        isDisabled: () => !!thumbnailUrl.value
    },
    removeScreenshot: {
        canExecute: () => !!thumbnailUrl.value,
        execute: () => ({ run: () => { removeScreenshot() } }),
        isActive: () => !thumbnailUrl.value,
        isDisabled: () => !thumbnailUrl.value
    }
} satisfies EditorCustomHandlers

// Computed
const suggestionItems = computed<EditorSuggestionMenuItem[][]>(() => {
    const inserts: EditorSuggestionMenuItem[] = [...insertsSuggestionItems]
    // The /-menu screenshot actions follow the same feature gate as the toolbar button.
    if (store.feature('screenshots')) {
        if (!thumbnailUrl.value) {
            inserts.push({
                kind: 'attachScreenshot',
                label: 'Screenshot',
                icon: 'i-lucide-camera',
            })
        } else {
            inserts.push({
                kind: 'removeScreenshot',
                label: 'Remove screenshot',
                icon: 'i-lucide-camera-off',
            })
        }
    }
    return [
        listsSuggestionItems,
        inserts,
        commandsSuggestionItems,
    ]
})

const isBodyFilled = computed(() => !isHtmlEmpty(body.value))

const canConfigure = computed(() => allows(capabilitiesFor(store.auth.user?.role).update, true))

const open = computed({
    get: () => !!store.report.pending,
    set: (v: boolean) => { if (!v) cancel() },
})

const pendingDotStyle = computed(() => {
    const pending = store.report.pending
    if (!pending?.pin) return {}
    void scrollTick.value // Re-run on scroll
    const { pin, element } = pending
    if (element instanceof Element) {
        const r = element.getBoundingClientRect()
        // Fixed-position dot: element-relative pin in viewport space (no scroll offset).
        const { pageX, pageY } = pinToElementPixels(pin, r, 0, 0)
        return { left: `${pageX}px`, top: `${pageY}px` }
    }
    const { pageX, pageY } = pinToPagePixels(pin, document.documentElement.scrollWidth, document.documentElement.scrollHeight)
    const { viewportX, viewportY } = pageToViewport(pageX, pageY, window.scrollX, window.scrollY)
    return { left: `${viewportX}px`, top: `${viewportY}px` }
})

/**
 * Anchor the composer to the pending pin - a point within the annotated element, or a
 * virtual element from the pin's page coords. (Shared with Report.vue via usePinAnchor.)
 */
const { reference, side } = usePinAnchor({
    coords: () => {
        const p = store.report.pending
        if (!p?.pin) return null
        if (p.element instanceof Element) {
            const r = p.element.getBoundingClientRect()
            return pinToElementPixels(p.pin, r, window.scrollX, window.scrollY)
        }
        const c = getPinCoordinates(p)
        return c ? { pageX: c.pageX, pageY: c.pageY } : null
    },
    side: () => {
        const p = store.report.pending
        return p?.element instanceof Element && p.pin ? (p.pin.x > 50 ? 'right' : 'left') : 'left'
    },
})

// Watchers
watch(() => store.report.pending, (pinData) => {
    document.removeEventListener('scroll', _onPendingScroll)
    if (!pinData) return
    // Host callbacks run at composer open with the selected element.
    system.value = collectSystemSections(pinData.element instanceof Element ? pinData.element : null)
    scrollTick.value++
    document.addEventListener('scroll', _onPendingScroll, { passive: true })
    _enter()
})

onUnmounted(() => {
    document.removeEventListener('scroll', _onPendingScroll)
    document.removeEventListener('mouseup', onHighlightMouseUp, true)
    document.removeEventListener('keydown', onHighlightKeydown, true)
    store.highlightCapture = false
})

watch(isCapturingHighlight, armed => {
    store.highlightCapture = armed
    document.removeEventListener('mouseup', onHighlightMouseUp, true)
    document.removeEventListener('keydown', onHighlightKeydown, true)
    if (!armed) return
    document.addEventListener('mouseup', onHighlightMouseUp, true)
    document.addEventListener('keydown', onHighlightKeydown, true)
})

/** Another capture mode takes the overlay: disarming capture keeps pin mode alive. */
watch(() => store.mode, mode => {
    if (mode !== null && isCapturingHighlight.value) stopHighlightCapture()
})

// Functions
function stopHighlightCapture() {
    restoreReselect()
    isCapturingHighlight.value = false
    highlightEditor.value = null
}

/** Cancel a reselect without losing a quote that was already filled. */
function restoreReselect() {
    const backup = reselectBackup
    reselectBackup = null
    const editor = highlightEditor.value
    if (!backup || !editor) return
    editor.chain().focus().command(({ tr }) => {
        tr.setNodeMarkup(backup.pos, undefined, backup.attrs)
        return true
    }).run()
}

function onHighlightReselect(editor: TipTapEditor, pos?: number) {
    const node = typeof pos === 'number' ? editor.state.doc.nodeAt(pos) : null
    // Only a previously filled quote can be restored; a first-time empty node disappears on Escape.
    reselectBackup = typeof pos === 'number' && node && node.attrs.text
        ? { pos, attrs: { ...node.attrs } }
        : null
    if (typeof pos === 'number') {
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { text: '', display: '', occurrence: 0 }))
    }
    highlightEditor.value = editor
    isCapturingHighlight.value = true
}

function cancel() {
    stopHighlightCapture()
    store.report.pending = null
}

async function onSubmit() {
    if (!isBodyFilled.value || submitting.value) return
    submitting.value = true
    try {
        const screenshot = thumbnailUrl.value
            ? await screenshotCapture.value.getBlob().catch((err) => {
                console.warn('[redline] screenshot blob capture failed - submitting without screenshot', err)
                return null
            })
            : null
        const saved = await createReport.mutateAsync({
            body: withoutEmptyHighlights(body.value),
            priority: priority.value,
            dueAt: selectedDueAt.value,
            pin: store.report.pending?.pin ?? null,
            element: store.report.pending?.element ?? null,
            screenshot,
            system: system.value,
        })
        // Mentioned users join the explicitly picked ones (deduped) as members.
        // Only a role with the update reach may assign them; a guest's mentions are inert.
        if (canConfigure.value) await assign(saved.id, body.value, selectedMemberIds.value)
        toast.add({ title: 'Report submitted', color: 'success' })
        store.report.pending = null
        store.loadReports()
    } catch {
        toast.add({ title: 'Submit failed - please try again', color: 'error' })
    } finally {
        submitting.value = false
    }
}

async function attachScreenshot() {
    try {
        const el = store.report.pending?.element
        if (el instanceof Element) await screenshotCapture.value.captureElement(el)
        else await screenshotCapture.value.capture()
        thumbnailUrl.value = screenshotCapture.value.getThumbnailUrl?.() ?? ''
        toast.add({ title: 'Screenshot attached', color: 'success' })
    } catch (err) {
        if ((err as { code?: string })?.code !== 'DENIED') toast.add({ title: 'Screenshot failed', color: 'error' })
    }
}

function removeScreenshot() {
    thumbnailUrl.value = ''
    screenshotCapture.value = new ScreenshotCapture()
    toast.add({ title: 'Screenshot removed', color: 'info' })
}

/**
 * Clipboard-image paste from the editor. Runs the same PNG re-encode + upload path
 * as attachScreenshot() (screenshotCapture + thumbnailUrl), which onSubmit already
 * reads. Returns `true` (consume the paste) once the image is handed off; `false`
 * when a screenshot is already attached, so the paste falls through to the editor's
 * default handling (the existing screenshot is kept). Decode/encode failures show
 * an error toast and leave the composer untouched.
 */
function handleImagePaste(file: File): boolean {
    if (thumbnailUrl.value || isPasting.value) return false
    isPasting.value = true
    void ScreenshotCapture.fromBlob(file)
        .then((capture) => {
            screenshotCapture.value = capture
            thumbnailUrl.value = capture.getThumbnailUrl() ?? ''
            toast.add({ title: 'Screenshot attached', color: 'success' })
        })
        .catch(() => {
            toast.add({ title: 'Screenshot failed', color: 'error' })
        })
        .finally(() => { isPasting.value = false })
    return true
}

function _enter() {
    stopHighlightCapture()
    const highlight = store.report.pending?.highlight
    body.value = highlight ? `${highlightNodeHTML(highlight.text, highlight.display, highlight.occurrence)}<p></p>` : ''
    if (highlight) void nextTick(() => composerEditor.value?.focusEnd())
    priority.value = 'normal'
    thumbnailUrl.value = ''
    screenshotCapture.value = new ScreenshotCapture()
    selectedMemberIds.value = []
    isMembersOpen.value = false
    selectedDueAt.value = null
    isDueOpen.value = false
    isPriorityOpen.value = false
}

function _onPendingScroll() {
    scrollTick.value++
}

/** An armed-but-unfilled node must never reach storage. */
function withoutEmptyHighlights(html: string): string {
    if (!html.includes('data-redline-highlight')) return html
    const template = document.createElement('template')
    template.innerHTML = html
    template.content.querySelectorAll('blockquote[data-redline-highlight=""]').forEach(node => node.remove())
    // The prefill trailer paragraph exists only to hold the caret; never save it.
    const last = template.content.lastElementChild
    if (last instanceof HTMLElement && last.tagName === 'P' && !last.textContent?.trim() && !last.innerHTML) last.remove()
    return template.innerHTML
}

/** Fills the awaiting node with the page selection, then disarms capture. */
function onHighlightMouseUp(event: MouseEvent) {
    if (event.button !== 0) return
    if ((event.target as Element | null)?.closest?.('redline-widget')) return

    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return

    const element = store.report.pending?.element
    const range = selection.getRangeAt(0)
    if (!(element instanceof Element) || !element.contains(range.startContainer) || !element.contains(range.endContainer)) {
        toast.add({ title: 'You can only select text inside the selected element.', color: 'error' })
        return
    }

    const capture = captureTextSelection(selection)
    if (!capture) return

    const editor = highlightEditor.value
    if (!editor) return
    const pos = findEmptyHighlight(editor.state.doc)
    if (pos === null) {
        // The node was removed (e.g. via its X) - nothing left to fill.
        stopHighlightCapture()
        return
    }
    editor.chain().focus().command(({ tr }) => {
        tr.setNodeMarkup(pos, undefined, {
            text: capture.text,
            display: capture.origin,
            occurrence: capture.occurrence,
        })
        return true
    }).run()
    reselectBackup = null
    stopHighlightCapture()
}

/** Esc while armed removes the still-empty node only - the composer stays open. */
function onHighlightKeydown(event: KeyboardEvent) {
    if (event.key !== 'Escape') return
    event.preventDefault()
    event.stopPropagation()

    const editor = highlightEditor.value
    const pos = editor ? findEmptyHighlight(editor.state.doc) : null
    if (reselectBackup) {
        // Escape during a reselect restores the existing quote; it never deletes it.
        restoreReselect()
    } else if (editor && pos !== null) {
        editor.chain().focus().command(({ tr }) => {
            tr.delete(pos, pos + 1)
            return true
        }).run()
    }
    stopHighlightCapture()
}
</script>

<template>
    <!-- Pending pin dot -->
    <div
        v-if="store.report.pending"
        class="fixed pointer-events-none rounded-full bg-primary ring-2 ring-white/30 z-5"
        style="width:10px;height:10px;transform:translate(-50%,-50%)"
        :style="pendingDotStyle"
    />

    <UPopover
        v-if="store.report.pending"
        v-model:open="open"
        :reference="reference"
        :content="{ side, align: 'start', sideOffset: 12 }"
        :modal="false"
        :dismissible="!isCapturingHighlight && !isMembersOpen && !isDueOpen && !isPriorityOpen"
        :ui="{ content: 'w-80' }"
        data-component="create-report"
    >
        <template #content>
            <div class="flex flex-col">
                <!-- In here, not the toolbar column: a card outside this popover is an outside click that dismisses it. -->
                <div v-if="tour?.active" class="px-3 pt-3">
                    <TourCard />
                </div>
                <div class="p-3">
                    <UChatPrompt
                        :loading="submitting"
                        variant="outline"
                        :rows="1"
                        :max-rows="4"
                        @submit="onSubmit"
                    >
                        <template #body>
                            <Editor
                                ref="composer-editor"
                                v-model="body"
                                :loading="submitting"
                                placeholder="Describe your change or issue ..."
                                :suggestion-items="suggestionItems"
                                :handlers="customHandlers"
                                :on-highlight-reselect="onHighlightReselect"
                                :handle-image-paste="store.feature('screenshots') ? handleImagePaste : undefined"
                                @submit="onSubmit"
                            />
                        </template>
                    </UChatPrompt>
                </div>

                <div class="flex items-center justify-between gap-1 px-3 pb-3">
                    <div class="flex items-center gap-1">
                        <UButton
                            v-if="!thumbnailUrl && store.feature('screenshots')"
                            size="sm"
                            color="neutral"
                            variant="ghost"
                            icon="i-lucide-camera"
                            aria-label="Attach screenshot"
                            @click="attachScreenshot"
                        />
                        <template v-else-if="thumbnailUrl">
                            <div class="relative flex items-center">
                                <div class="rounded-xl bg-default z-1">
                                    <UButton
                                        size="sm"
                                        color="primary"
                                        variant="subtle"
                                        icon="i-lucide-camera-off"
                                        aria-label="Remove screenshot"
                                        @click="removeScreenshot"
                                    />
                                </div>
                                <img
                                    :src="thumbnailUrl"
                                    alt="Screenshot"
                                    class="rounded-xl object-cover border border-default aspect-square h-6.5 -translate-x-3 -mr-3" />
                            </div>
                        </template>

                        <!-- Members -->
                        <MemberPopover
                            v-if="canConfigure"
                            v-model:member-ids="selectedMemberIds"
                            v-model:open="isMembersOpen"
                            placement="top-start"
                            size="sm"
                        />

                        <!-- Priority -->
                        <PriorityPopover v-if="canConfigure" v-model="priority" v-model:open="isPriorityOpen" />

                        <!-- Due -->
                        <DuePopover
                            v-if="canConfigure"
                            v-model:due-at="selectedDueAt"
                            v-model:open="isDueOpen"
                            placement="top-start"
                            size="sm"
                        />
                    </div>
                    <UButton
                        color="success"
                        variant="solid"
                        icon="i-lucide-send"
                        :disabled="!isBodyFilled"
                        :loading="submitting"
                        @click="onSubmit"
                    >
                        Submit
                    </UButton>
                </div>
            </div>
        </template>
    </UPopover>
</template>
