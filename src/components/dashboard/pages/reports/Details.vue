<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useStore } from '@/composables/useStore'
import { useConfirm } from '@/composables/useConfirm'
import { type Status } from '@/domain/status'
import { allows, capabilitiesFor } from '@/domain/capabilities'
import type { DashboardStore } from '@/store/dashboard'
import { useComments } from '@/resources/comment/queries'
import { useAddCommentMutation } from '@/resources/comment/mutations'
import { useUpdateReportBodyMutation, useArchiveReportMutation, useRestoreReportMutation, useReportStatusMutation, useReportPriorityMutation } from '@/resources/report/mutations'
import { useMentionMemberSync } from '@/resources/report/mentions'
import CommentForm from '@/components/shared/comment/CommentForm.vue'
import CommentList from '@/components/shared/comment/CommentList.vue'
import Prose from '@/components/shared/ui/Prose.vue'
import InlineEditor from '@/components/shared/ui/InlineEditor.vue'
import PopoverMenu from '@/components/shared/ui/PopoverMenu.vue'
import MemberPopover from '@/components/shared/report/MemberPopover.vue'
import DuePopover from '@/components/shared/report/DuePopover.vue'
import StatusChanger from '@/components/shared/ui/StatusChanger.vue'
import ReportDetailsSystem from '@/components/widget/report/ReportDetailsSystem.vue'
import ReportDetailsScreenshot from '@/components/widget/report/ReportDetailsScreenshot.vue'
import ReportDetailsVideo from '@/components/widget/report/ReportDetailsVideo.vue'
import { useToast } from '@nuxt/ui/composables/useToast'
import {Priority} from "@/domain/priority";
import PriorityBadge from "@/components/shared/report/PriorityBadge.vue";

const store = useStore<DashboardStore>()
const { confirm } = useConfirm()
const toast = useToast()

const isEditing = ref(false)
type DetailsPanel = 'system' | 'screenshot' | 'video' | null
const detailsPanel = ref<DetailsPanel>(store.auth.user?.isDeveloper ? 'system' : null)
const draft = ref('')

const addComment = useAddCommentMutation()
const { data: commentsData } = useComments(() => store.report.active?.id ?? '')
const updateBody = useUpdateReportBodyMutation()
const archiveReport = useArchiveReportMutation()
const restoreReport = useRestoreReportMutation()
const statusMutation = useReportStatusMutation()
const priorityMutation = useReportPriorityMutation()
const { sync: syncMentions } = useMentionMemberSync()

// Auth context for comment actions + report body edit/delete gates.
const user = computed(() => {
    const u = store.auth.user
    return u ? { id: u.id, isAdmin: u.isAdmin, isDeveloper: u.isDeveloper } : null
})
const activeAuthorId = computed(() => store.report.active?.author?.id ?? null)
const isAuthor = computed(() => !!store.auth.user && store.auth.user.id === activeAuthorId.value)
const capabilities = computed(() => capabilitiesFor(store.auth.user?.role))
// Body editing is author-only; delete is author OR admin (mirror backend policy).
const canEdit = computed(() => isAuthor.value)
const canDelete = computed(() => allows(capabilities.value.delete, isAuthor.value))
const isArchived = computed(() => !!store.report.active?.deleted_at)
// Archived reports are read-only; archive and restore ride the same DELETE gate.
const canArchive = computed(() => canDelete.value && !isArchived.value)
const canRestore = computed(() => canDelete.value && isArchived.value)
const canEditLive = computed(() => canEdit.value && !isArchived.value)
// The role's UPDATE reach (status, priority, members, due date): own work for a
// reporter or a guest's denial, any report for a developer/admin.
const canManageReport = computed(() => allows(capabilities.value.update, isAuthor.value))
const canManageLive = computed(() => canManageReport.value && !isArchived.value)
/** Comment reach rides the report view: a guest reads and writes only own reports. */
const canComment = computed(() => allows(capabilities.value.comment, isAuthor.value))
const optionsItems = computed(() => {
    const items: {
        label: string
        icon: string
        color?: 'error'
        onClick: () => void
    }[] = []
    if (canEditLive.value) {
        items.push({ label: 'Edit', icon: 'i-lucide-pencil', onClick: startEdit })
    }
    if (canArchive.value) {
        items.push({ label: 'Archive', icon: 'i-lucide-archive', onClick: archiveReportAction })
    }
    if (canRestore.value) {
        items.push({ label: 'Restore', icon: 'i-lucide-archive-restore', onClick: restoreReportAction })
    }
    return items
})
const comments = computed(() => commentsData.value ?? [])

watch(() => store.report.active?.id, () => {
    draft.value = ''
    isEditing.value = false
})

/** No-op while editing; a mid-edit 'Edit' click must not discard the draft. */
function startEdit() {
    if (isEditing.value || isArchived.value) return
    isEditing.value = true
}

async function saveBody(html: string) {
    const id = store.report.active?.id
    if (updateBody.isPending.value || !id) return
    try {
        await updateBody.mutateAsync({ id, body: html })
        void syncMentions({ reportId: id, html })
        isEditing.value = false
        toast.add({ title: 'Report updated', color: 'success' })
    } catch {
        toast.add({ title: 'Could not update report', color: 'error' })
    }
}

async function archiveReportAction() {
    const id = store.report.active?.id
    if (!id || archiveReport.isPending.value) return
    const ok = await confirm(
        'Archive report',
        'It leaves the working list. You can restore it from the archived view.',
        { confirmLabel: 'Archive' },
    )
    if (!ok) return
    try {
        await archiveReport.mutateAsync(id)
        store.report.active = null
        toast.add({ title: 'Report archived', color: 'success' })
    } catch {
        toast.add({ title: 'Could not archive report', color: 'error' })
    }
}

async function restoreReportAction() {
    const id = store.report.active?.id
    if (!id || restoreReport.isPending.value) return
    try {
        await restoreReport.mutateAsync(id)
        store.report.active = null
        toast.add({ title: 'Report restored', color: 'success' })
    } catch {
        toast.add({ title: 'Could not restore report', color: 'error' })
    }
}

async function submitComment(body: string) {
    const id = store.report.active?.id
    if (!id) return
    try {
        await addComment.mutateAsync({ reportId: id, body })
        void syncMentions({ reportId: id, html: body })
        draft.value = ''
    } catch {
        toast.add({ title: 'Could not add comment', color: 'error' })
    }
}

async function setStatus(status: string) {
    if (!store.report.active) return
    try {
        await statusMutation.mutateAsync({ id: store.report.active.id, status })
        if (status === 'resolved') toast.add({ title: 'Marked as resolved', color: 'success' })
    } catch {
        toast.add({ title: 'Could not update status', color: 'error' })
    }
}

async function setPriority(priority: string) {
    if (priorityMutation.isPending.value || !store.report.active) return
    try {
        await priorityMutation.mutateAsync({ id: store.report.active.id, priority })
    } catch {
        toast.add({ title: 'Could not update priority', color: 'error' })
    }
}

function isPanel(panel?: string): boolean {
    return detailsPanel.value === panel
}

function openDetails(panel: DetailsPanel) {
    detailsPanel.value = detailsPanel.value === panel ? null : panel
}
</script>

<template>
    <UDashboardPanel
        id="reports-details"
        :default-size="20"
        :ui="{ body: 'sm:p-4', root: 'bg-default' }"
        v-if="store.report.active"
    >
        <template #header>
            <div class="p-4 pb-0">
                <div class="flex items-center justify-between gap-2">
                    <UUser
                        class="min-w-0 flex-1"
                        :ui="{ wrapper: 'min-w-0', name: 'truncate', description: 'truncate' }"
                        :name="store.report.active.author?.name ?? 'Unknown'"
                        :avatar="{alt: store.report.active.author?.name}"
                        :description="store.report.active.author?.email"
                    />
                    <UBadge
                        v-if="isArchived"
                        variant="subtle"
                        color="neutral"
                        icon="i-lucide-archive"
                        class="shrink-0"
                    >
                        Archived
                    </UBadge>
                    <UDashboardSidebarToggle size="xs" class="-mt-1 shrink-0" />
                    <MemberPopover
                        :report-id="store.report.active.id"
                        :members="store.report.active.members ?? []"
                        :can-edit="canManageLive"
                        :author-id="activeAuthorId"
                    />
                    <DuePopover
                        :report-id="store.report.active.id"
                        :due-at="store.report.active.due_at ?? null"
                        :status="store.report.active.status"
                        :can-edit="canManageLive"
                    />
                    <PopoverMenu
                        v-if="canEdit || canDelete"
                        placement="bottom"
                        :trigger="{ icon: 'i-lucide-ellipsis', size: 'xs', variant: 'ghost' }"
                        :items="optionsItems"
                    />
                    <UButton
                        icon="i-lucide-x"
                        size="xs"
                        class="-mt-1 shrink-0"
                        aria-label="Close report"
                        @click="store.report.active = null"
                    />
                </div>

                <ProgressStatusDivider
                    :status="store.report.active.status as Status"
                    :priority="store.report.active.priority as Priority"
                >
                    <template #tag>
                        <PriorityBadge
                            :priority="store.report.active.priority"
                            :editable="canManageLive"
                            :loading="priorityMutation.isPending.value"
                            @change="setPriority"
                        />
                    </template>
                </ProgressStatusDivider>
            </div>
        </template>
        <template #body>
            <InlineEditor
                v-if="isEditing"
                :initial="store.report.active.body ?? ''"
                :loading="updateBody.isPending.value"
                @save="saveBody"
                @cancel="isEditing = false"
            />
            <Prose v-else :html="store.report.active.body" class="text-md" />
            <CommentList :comments="comments" :report-id="store.report.active.id" :user="user" :read-only="isArchived" />
        </template>
        <template #footer>
            <div class="flex flex-col gap-2 p-4">
                <CommentForm
                    v-if="canComment && !isArchived"
                    v-model="draft"
                    @submit="submitComment"
                />

                <UPageCard variant="subtle" :ui="{ container: 'p-0 sm:p-0', header: 'w-full p-1 mb-0', body: 'w-full p-2 border-t border-default' }">
                    <template #header>
                        <div class="flex items-center justify-between">
                            <div class="flex items-center gap-1">
                                <UTooltip text="System info" arrow>
                                    <UButton
                                        v-if="store.auth.user?.isDeveloper"
                                        size="sm"
                                        :variant="isPanel('system') ? 'subtle' : 'soft'"
                                        square
                                        icon="i-lucide-square-terminal"
                                        aria-label="System info"
                                        :color="isPanel('system') ? 'primary' : 'neutral'"
                                        @click="openDetails('system')"
                                    />
                                </UTooltip>
                                <UTooltip text="Screenshot" arrow>
                                    <UButton
                                        v-if="store.report.active.screenshot"
                                        size="sm"
                                        :variant="isPanel('screenshot') ? 'subtle' : 'soft'"
                                        square
                                        icon="i-lucide-image"
                                        aria-label="Screenshot"
                                        :color="isPanel('screenshot') ? 'primary' : 'neutral'"
                                        @click="openDetails('screenshot')"
                                    />
                                </UTooltip>
                                <UTooltip text="Video" arrow>
                                    <UButton
                                        v-if="store.report.active.video"
                                        size="sm"
                                        :variant="isPanel('video') ? 'subtle' : 'soft'"
                                        square
                                        icon="i-lucide-square-play"
                                        aria-label="Video"
                                        :color="isPanel('video') ? 'primary' : 'neutral'"
                                        @click="openDetails('video')"
                                    />
                                </UTooltip>
                            </div>
                            <UButton
                                variant="ghost"
                                size="sm"
                                v-if="detailsPanel"
                                icon="i-lucide-chevron-up"
                                @click="detailsPanel = null"
                            />
                        </div>
                    </template>
                    <template #body v-if="detailsPanel">
                        <ReportDetailsSystem v-if="isPanel('system')" :report="store.report.active" />
                        <ReportDetailsScreenshot v-else-if="isPanel('screenshot')" :report="store.report.active" />
                        <ReportDetailsVideo v-else-if="isPanel('video')" :report="store.report.active" />
                    </template>
                </UPageCard>

                <USeparator position="start" class="mt-4" label="Actions" />

                <div class="flex flex-wrap items-center justify-between gap-2">
                    <UTooltip text="Open report on page" arrow>
                        <UButton
                            size="sm"
                            variant="subtle"
                            icon="i-lucide-square-arrow-out-up-right"
                            :to="store.getUrlWithQuery(store.report.active.url, { 'redline-report': store.report.active.id })"
                            target="_blank"
                        />
                    </UTooltip>
                    <StatusChanger
                        :authorized="canManageLive"
                        :status="store.report.active.status"
                        :role="store.auth.user?.role ?? null"
                        :loading="statusMutation.isPending.value"
                        @change="setStatus"
                    />
                </div>
            </div>
        </template>
    </UDashboardPanel>
</template>
