/**
 * Settings slice - presentation preferences persisted to localStorage (config fallback);
 * the dashboard only reads `theme`, the widget-only fields are harmless there.
 */
import { reactive, watch } from 'vue'
import { identity } from '@/core/storage'
import type { RedlineContext } from '@/composables/useApi'

export interface Settings {
    theme: string
    position: string
    expanded: boolean
}

export function settingsSlice(redline?: Partial<RedlineContext>) {
    const cfg = (redline?.config ?? { theme: 'dark', position: 'bottom-right', expanded: false }) as {
        theme?: string
        position?: string
        expanded?: boolean
    }
    const settings = reactive<Settings>({
        theme: identity.getTheme() ?? cfg.theme ?? 'dark',
        position: identity.getPosition() ?? cfg.position ?? 'bottom-right',
        expanded: identity.isToolbarExpanded() ?? cfg.expanded ?? false,
    })

    watch(() => settings.theme, theme => identity.saveTheme(theme))
    watch(() => settings.position, position => identity.savePosition(position))
    watch(() => settings.expanded, expanded => identity.saveToolbarExpanded(expanded))

    return { settings }
}
