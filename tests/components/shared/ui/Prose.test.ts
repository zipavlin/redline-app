import { describe, expect, it } from 'vitest'
import { mount } from '@vue/test-utils'
import Prose from '@/components/shared/ui/Prose.vue'

/**
 * Renders `v-html` unsanitized: a stored mention span reaches the chip rule with its `data-id`
 * intact. Sanitization happens on write, and that allowlist decides whether a span survives.
 */
describe('Prose mention markup', () => {
    it('keeps a mention span and its data-id through rendering', () => {
        const wrapper = mount(Prose, {
            props: {
                html: '<p>Hi <span data-type="mention" class="mention" data-id="u1" data-label="Ada">@Ada</span></p>',
            },
        })

        const mention = wrapper.find('.redline-prose .mention')
        expect(mention.exists()).toBe(true)
        expect(mention.attributes('data-id')).toBe('u1')
        expect(mention.text()).toBe('@Ada')
    })

    it('renders nothing for a null body', () => {
        const wrapper = mount(Prose)

        expect(wrapper.find('.redline-prose').text()).toBe('')
    })
})
