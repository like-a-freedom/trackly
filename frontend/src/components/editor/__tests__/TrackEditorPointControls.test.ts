import { describe, it, expect } from 'vitest';
import { nextTick } from 'vue';
import { mount } from '@vue/test-utils';
import TrackEditorPointControls from '../TrackEditorPointControls.vue';
import type { LatLngTuple } from '@/types';
const points: LatLngTuple[] = [
    [0, 0],
    [0, 0.001],
    [0, 0.002],
    [0, 0.003],
    [0, 0.004],
];
const create = (props = {}) =>
    mount(TrackEditorPointControls, { props: { points, anchors: [0, 2, 4], ...props } });

describe('TrackEditorPointControls anchor list', () => {
    it('follows the map selection on mount and after subsequent changes', async () => {
        const w = create({ selectedPointIndex: 4 });
        expect(w.get('[data-testid="anchor-select-4"]').attributes('aria-current')).toBe('true');
        await w.setProps({ selectedPointIndex: 2 });
        expect(w.get('[data-testid="anchor-select-2"]').attributes('aria-current')).toBe('true');
        expect(w.emitted('focus')).toBeUndefined();
    });
    it('lists only anchors with travelled distance and route positions', () => {
        const w = create();
        const rows = w.findAll('[data-testid="anchor-row"]');
        expect(rows).toHaveLength(3);
        expect(rows[0]!.text()).toContain('Start');
        expect(rows[2]!.text()).toContain('Finish');
        expect(rows[1]!.text()).toContain('0.22 km');
        expect(rows[2]!.text()).toContain('0.44 km');
    });
    it('selects an anchor and emits its actual geometry index', async () => {
        const w = create();
        await w.get('[data-testid="anchor-select-2"]').trigger('click');
        expect(w.emitted('focus')?.at(-1)).toEqual([2]);
        expect(w.get('[data-testid="anchor-select-2"]').attributes('aria-current')).toBe('true');
        await w.get('[aria-label="Show selected point on map"]').trigger('click');
        await w.get('[aria-label="Delete selected anchor"]').trigger('click');
        expect(w.emitted('focus')?.at(-1)).toEqual([2]);
        expect(w.emitted('delete')?.at(-1)).toEqual([2]);
    });
    it('moves an anchor using geometry indices and preserves selection after successful routing', async () => {
        const w = create();
        await w.get('[data-testid="anchor-select-2"]').trigger('click');
        await w.get('[aria-label="Move selected point down"]').trigger('click');
        expect(w.emitted('reorder')).toEqual([[2, 1]]);
        const reordered: LatLngTuple[] = [points[0]!, points[4]!, [0, 0.003], points[2]!];
        await w.setProps({ points: reordered, anchors: [0, 1, 3] });
        await nextTick();
        expect(w.get('[data-testid="anchor-select-3"]').attributes('aria-current')).toBe('true');
        expect(w.get('[aria-label="Move selected point down"]').attributes('disabled')).toBeDefined();
        await w.get('[aria-label="Show selected point on map"]').trigger('click');
        expect(w.emitted('focus')?.at(-1)).toEqual([3]);
    });
    it('does not move the selection after a rejected reorder', async () => {
        const w = create();
        await w.get('[data-testid="anchor-select-2"]').trigger('click');
        await w.get('[aria-label="Move selected point down"]').trigger('click');
        await w.setProps({ points: points.map((point) => [...point] as LatLngTuple) });
        expect(w.get('[data-testid="anchor-select-2"]').attributes('aria-current')).toBe('true');
    });
    it('disables moves beyond either end of the sequence', async () => {
        const w = create();
        expect(w.get('[aria-label="Move selected point up"]').attributes('disabled')).toBeDefined();
        await w.get('[data-testid="anchor-select-4"]').trigger('click');
        expect(w.get('[aria-label="Move selected point down"]').attributes('disabled')).toBeDefined();
    });
    it('keeps the DOM bounded for thousands of anchors and exposes the final page', async () => {
        const many = Array.from({ length: 2041 }, (_, index) => [0, index / 100000] as LatLngTuple);
        const w = create({ points: many, anchors: many.map((_, index) => index) });
        expect(w.findAll('[data-testid="anchor-row"]')).toHaveLength(20);
        expect(w.get('[aria-label="Previous points page"]').attributes('disabled')).toBeDefined();
        await w.get('[aria-label="Last points page"]').trigger('click');
        expect(w.findAll('[data-testid="anchor-row"]')).toHaveLength(1);
        expect(w.get('[data-testid="anchor-select-2040"]').text()).toContain('Finish');
        expect(w.get('[aria-label="Next points page"]').attributes('disabled')).toBeDefined();
    });
    it('follows a moved point across page boundaries after the parent commits the change', async () => {
        const many = Array.from({ length: 41 }, (_, index) => [0, index / 1000] as LatLngTuple);
        const w = create({ points: many, anchors: many.map((_, index) => index) });
        await w.get('[data-testid="anchor-select-19"]').trigger('click');
        await w.get('[aria-label="Move selected point down"]').trigger('click');
        const reordered = [...many];
        [reordered[19], reordered[20]] = [reordered[20]!, reordered[19]!];
        await w.setProps({ points: reordered });
        await nextTick();
        expect(w.get('[data-testid="anchor-select-20"]').attributes('aria-current')).toBe('true');
        expect(w.get('nav').text()).toContain('2 / 3');
    });
    it('ignores invalid and duplicate anchor indices and handles removing all points', async () => {
        const w = create({ anchors: [4, -1, 2, 2, 100, 0] });
        expect(w.findAll('[data-testid="anchor-row"]')).toHaveLength(3);
        await w.setProps({ points: [], anchors: [] });
        expect(w.text()).toContain('Add points on the map');
        expect(w.find('[data-testid="anchor-row"]').exists()).toBe(false);
    });
    it('offers recalculation only with a ready routing graph and two anchors', async () => {
        const w = create({ canReroute: true, routingProfile: 'hiking' });
        expect(w.get('[data-testid="points-reroute"]').text()).toBe('Recalculate · Hiking');
        await w.get('[data-testid="points-reroute"]').trigger('click');
        expect(w.emitted('reroute')).toHaveLength(1);
        await w.setProps({ canReroute: false });
        expect(w.find('[data-testid="points-reroute"]').exists()).toBe(false);
        await w.setProps({ canReroute: true, anchors: [0] });
        expect(w.find('[data-testid="points-reroute"]').exists()).toBe(false);
    });
    it('retains the coordinate form and all existing point actions below the list', async () => {
        const w = create();
        expect(w.get('details').element.open).toBe(false);
        await w.get('input[aria-label="Latitude"]').setValue('55');
        await w.get('input[aria-label="Longitude"]').setValue('37');
        await w.get('form').trigger('submit');
        expect(w.emitted('add')).toEqual([[55, 37]]);
        await w.get('input[aria-label="Point number"]').setValue(2);
        await w.get('[data-testid="coordinate-promote"]').trigger('click');
        expect(w.emitted('promote')).toEqual([[1]]);
        await w.get('[data-testid="coordinate-fragment"]').trigger('click');
        expect(w.emitted('fragment')).toEqual([[1]]);
        await w.get('input[aria-label="Point number"]').setValue(3);
        await w.get('input[aria-label="Latitude"]').setValue('56');
        await w.get('[data-testid="coordinate-move"]').trigger('click');
        expect(w.emitted('move')?.at(-1)).toEqual([2, 56, 0.002]);
    });
});
