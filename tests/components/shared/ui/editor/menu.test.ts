import { describe, expect, it } from 'vitest'
import { insertsSuggestionItems, listsSuggestionItems } from '@/components/shared/ui/editor'

function kinds(items: { kind?: string }[]) {
    return items.map(item => item.kind).filter(Boolean)
}

describe('editor suggestion menu', () => {
    it('offers the highlight item in the insert group', () => {
        expect(kinds(insertsSuggestionItems)).toContain('highlight')
    })

    it('no longer offers plain blockquote or the task list', () => {
        expect(kinds(insertsSuggestionItems)).not.toContain('blockquote')
        expect(kinds(listsSuggestionItems)).not.toContain('taskList')
    })
})
