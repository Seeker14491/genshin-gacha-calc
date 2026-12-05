import { describe, expect, it } from 'vitest';
import { Lru } from './lru';

describe('Lru', () => {
	it('keeps the most recently used entries', () => {
		const lru = new Lru<number>(2);
		lru.set('a', 1);
		lru.set('b', 2);
		lru.get('a');
		lru.set('c', 3);
		expect([lru.get('a'), lru.get('b'), lru.get('c')]).toEqual([1, undefined, 3]);
	});

	it('keeps within a weight budget, and always the newest entry', () => {
		const lru = new Lru<number>(10, { weigh: (v) => v, max: 5 });
		lru.set('a', 2);
		lru.set('b', 2);
		lru.set('c', 2);
		expect(lru.get('a')).toBeUndefined();
		expect([lru.get('b'), lru.get('c')]).toEqual([2, 2]);
		// Replacing an entry counts its new weight only.
		lru.set('b', 1);
		lru.set('d', 2);
		expect([lru.get('b'), lru.get('c'), lru.get('d')]).toEqual([1, 2, 2]);
		lru.set('e', 9);
		expect(['b', 'c', 'd', 'e'].map((k) => lru.get(k))).toEqual([
			undefined,
			undefined,
			undefined,
			9
		]);
		lru.clear();
		lru.set('f', 5);
		expect(lru.get('f')).toBe(5);
	});
});
