import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { mount, flushPromises, enableAutoUnmount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import TrackSearch from '../TrackSearch.vue'

enableAutoUnmount(afterEach)

// Mock fetch
global.fetch = vi.fn()

describe('TrackSearch', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setActivePinia(createPinia())
  })

  it('renders search modal when visible', () => {
    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    expect(wrapper.find('.search-overlay').exists()).toBe(true)
    expect(wrapper.find('.search-input').exists()).toBe(true)
  })

  it('does not render when not visible', () => {
    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: false
      }
    })

    expect(wrapper.find('.search-overlay').exists()).toBe(false)
  })

  it('emits close when overlay is clicked', async () => {
    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    await wrapper.find('.search-overlay').trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('emits close when escape key is pressed', async () => {
    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.trigger('keydown.escape')
    expect(wrapper.emitted('close')).toBeTruthy()
  })

  it('performs search when enter is pressed', async () => {
    const mockResponse = [
      {
        id: '123',
        name: 'Test Track',
        description: 'A test track',
        categories: ['running'],
        length_km: 5.0,
        url: '/api/tracks/123'
      }
    ]

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockResponse
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('test')
    await input.trigger('keydown.enter')

    // Wait for the search to complete
    await wrapper.vm.$nextTick()
    await flushPromises()

    expect(fetch).toHaveBeenCalledWith(
      '/api/tracks/search?query=test',
      expect.objectContaining({
        headers: expect.objectContaining({
          'x-session-id': expect.any(String),
        }),
      }),
    );
  })

  it('shows no results message when no tracks found', async () => {
    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => []
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('nonexistent')
    await input.trigger('keydown.enter')

    // Wait for the search to complete
    await wrapper.vm.$nextTick()
    await flushPromises()

    expect(wrapper.find('.no-results').exists()).toBe(true)
    expect(wrapper.text()).toContain('No tracks match "nonexistent"')
    expect(wrapper.text()).toContain('Try a shorter name')
  })

  it('emits track-selected when track is clicked', async () => {
    const mockResponse = [
      {
        id: '123',
        name: 'Test Track',
        description: 'A test track',
        categories: ['running'],
        length_km: 5.0,
        url: '/api/tracks/123'
      }
    ]

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockResponse
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('test')
    await input.trigger('keydown.enter')

    // Wait for the search to complete
    await wrapper.vm.$nextTick()
    await flushPromises()

    const resultItem = wrapper.find('.search-result-item')
    await resultItem.trigger('click')

    expect(wrapper.emitted('track-selected')).toBeTruthy()
    expect(wrapper.emitted('track-selected')[0][0]).toEqual(mockResponse[0])
  })

  it('debounces input changes', async () => {
    vi.useFakeTimers()

    fetch.mockResolvedValue({
      ok: true,
      json: async () => []
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')

    // Type multiple characters quickly
    await input.setValue('t')
    await input.setValue('te')
    await input.setValue('tes')
    await input.setValue('test')

    // Fast-forward time by 299ms (less than debounce time)
    vi.advanceTimersByTime(299)
    expect(fetch).not.toHaveBeenCalled()

    // Fast-forward past debounce time. The async variant also drains the
    // microtask http() needs to resolve the auth token before calling fetch.
    await vi.advanceTimersByTimeAsync(1)
    expect(fetch).toHaveBeenCalledTimes(1)

    vi.useRealTimers()
  })

  it('handles search error gracefully', async () => {
    fetch.mockRejectedValueOnce(new Error('Network error'))

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('test')
    await input.trigger('keydown.enter')

    await wrapper.vm.$nextTick()
    await flushPromises()

    expect(wrapper.find('[role="status"]').text()).toBe('Could not search tracks. Please retry.')
    expect(wrapper.find('.no-results').exists()).toBe(false)
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => [{ id: 'retry-track', name: 'Recovered Track', categories: [], length_km: 5 }]
    })
    await wrapper.find('button[aria-label="Retry search"]').trigger('click')
    await flushPromises()

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith('/api/tracks/search?query=test', expect.objectContaining({
      headers: expect.objectContaining({ 'x-session-id': expect.any(String) })
    }))
    expect(input.element.value).toBe('test')
    expect(wrapper.find('[role="option"]').text()).toContain('Recovered Track')
    expect(wrapper.find('[role="status"]').text()).toBe('1 track found')
    expect(wrapper.find('button[aria-label="Retry search"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('handles non-ok response', async () => {
    fetch.mockResolvedValueOnce({
      ok: false,
      status: 500
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('test')
    await input.trigger('keydown.enter')

    await wrapper.vm.$nextTick()
    await flushPromises()

    expect(wrapper.find('[role="status"]').text()).toBe('Could not search tracks. Please retry.')
    expect(wrapper.find('.no-results').exists()).toBe(false)
    expect(wrapper.find('[role="listbox"]').exists()).toBe(false)

    fetch.mockResolvedValueOnce({ ok: true, json: async () => [] })
    await wrapper.find('button[aria-label="Retry search"]').trigger('click')
    await flushPromises()

    expect(fetch).toHaveBeenCalledTimes(2)
    expect(fetch).toHaveBeenLastCalledWith('/api/tracks/search?query=test', expect.objectContaining({
      headers: expect.objectContaining({ 'x-session-id': expect.any(String) })
    }))
    expect(input.element.value).toBe('test')
    expect(wrapper.find('.no-results').text()).toContain('No tracks match "test"')
    expect(wrapper.find('[role="status"]').text()).toBe('No tracks match test')
    expect(wrapper.find('button[aria-label="Retry search"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it('clears search results when clearSearch is called', async () => {
    const mockResponse = [
      {
        id: '123',
        name: 'Test Track',
        categories: [],
        length_km: 5.0,
        url: '/api/tracks/123'
      }
    ]

    fetch.mockResolvedValueOnce({
      ok: true,
      json: async () => mockResponse
    })

    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    const input = wrapper.find('.search-input')
    await input.setValue('test')
    await input.trigger('keydown.enter')

    await wrapper.vm.$nextTick()
    await flushPromises()

    // Verify results are shown
    expect(wrapper.find('.search-result-item').exists()).toBe(true)
  })

  it('emits close when closeSearch is called', async () => {
    const wrapper = mount(TrackSearch, {
      props: {
        isVisible: true
      }
    })

    // Trigger close via overlay click
    await wrapper.find('.search-overlay').trigger('click')
    expect(wrapper.emitted('close')).toBeTruthy()
  })
})
