<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useRedline } from '@/composables/useApi'
import { useStore } from '@/composables/useStore'
import type { DashboardStore } from '@/store/dashboard'

import AuthLogin from '@/components/shared/auth/AuthLogin.vue'
import AuthRegister from '@/components/shared/auth/AuthRegister.vue'

const { config } = useRedline()
const store = useStore<DashboardStore>()
const router = useRouter()

const isSessionMode = computed(() => (config as { loginMode?: string }).loginMode === 'session')

if (isSessionMode.value) {
    // Host-session mode has no credential form; the dashboard's own gate handles the non-authed state.
    router.replace('/')
} else {
    // This page owns the auth modals standalone: prime the callback so they render, then pick the initial view.
    store.auth.callback = () => {}
    store.auth.authView = (config as { canRegister?: boolean }).canRegister ? 'register' : 'login'

    // Cached identity, async session init and post-login activation all surface as auth.user turning truthy.
    watch(
        () => store.auth.user,
        u => {
            if (u) router.replace('/')
        },
        { immediate: true },
    )

    // Closing either modal (callback → null) leaves the page; setup already set it non-null, so this never fires on mount.
    watch(() => store.auth.callback, cb => {
        if (cb === null && !store.auth.user) router.replace('/')
    })

    onBeforeUnmount(() => {
        store.auth.authView = 'login'
        // Non-authed visitors who close the modal land on `/` with the dashboard gate open; authed users leave nothing behind.
        store.auth.callback = store.auth.user ? null : () => {}
    })
}
</script>

<template>
    <div v-if="!isSessionMode" class="flex min-h-screen items-center justify-center bg-default p-4">
        <AuthLogin />
        <AuthRegister />
    </div>
</template>
