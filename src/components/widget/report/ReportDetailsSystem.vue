<script setup lang="ts">
import { computed } from 'vue'
import type { SelectedReport } from '@/store/widget/selection'
import { systemSections } from '@/domain/systemTree'

const props = defineProps<{ report: SelectedReport }>()

// Render from the prop; the report is never copied into reactive state.
const sections = computed(() => systemSections(props.report.system))
</script>

<template>
    <div class="flex flex-col gap-1 px-1">
        <template v-if="sections.length">
            <UAccordion 
                :items="sections"
                value-key="key"
                type="multiple"
                :ui="{item: 'border-b-muted', trigger: 'py-1.5'}"
             >
                <template #content="{ item }">
                    <div class="flex flex-col gap-1 pb-1.5 pl-1">
                        <ReportDetailsSystemNode v-if="item.value !== undefined" :node="item" />
                        <template v-else>
                            <ReportDetailsSystemNode
                                v-for="child in item.children"
                                :key="child.key"
                                :node="child"
                            />
                        </template>
                    </div>
                </template>
            </UAccordion>
        </template>
        <div v-else class="flex items-center justify-between text-sm">
            <span class="text-muted font-mono">System</span>
            <span class="text-default">-</span>
        </div>
    </div>
</template>
