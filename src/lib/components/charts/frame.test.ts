import { describe, expect, it } from 'vitest';
import { scaleLinear } from 'd3-scale';
import { axisDrag, FRAME, type DragHandlers } from './frame';

/** Two plots on one x frame, sharing the range as PullCharts.svelte does. */
function charts(natural: () => number, start = 0) {
	const log: string[] = [];
	let held: number | null = null;
	let at = start;
	const xmax = () => held ?? natural();
	const on: DragHandlers = {
		start: () => {
			if (held !== null) return false;
			held = xmax();
			return true;
		},
		move: (n) => {
			at = n;
			log.push(`move ${n}`);
		},
		end: () => (held = null)
	};
	const plot = (left: number) => {
		const captured = new Set<number>();
		const el = {
			getBoundingClientRect: () => ({ left }),
			setPointerCapture: (id: number) => captured.add(id)
		} as unknown as HTMLElement;
		const axis = axisDrag(() => ({
			plot: el,
			x: scaleLinear().domain([0, xmax()]).range([0, 400]),
			xmax: xmax(),
			on
		}));
		return { axis, captured, left };
	};
	return {
		a: plot(0),
		b: plot(1000),
		log,
		get at() {
			return at;
		},
		get held() {
			return held;
		}
	};
}

/** A pointer event at `px` pixels into a plot's x range. */
function ev(type: string, pointerId: number, plotLeft: number, px: number, button = 0) {
	return {
		type,
		pointerId,
		button,
		clientX: plotLeft + FRAME.left + px,
		preventDefault() {},
		stopPropagation() {}
	} as unknown as PointerEvent;
}

describe('axisDrag', () => {
	it('drags with one pointer, clamped to the range, and moves to where it is let go', () => {
		const c = charts(() => 400);
		const { axis, captured, left } = c.a;
		axis.down(ev('pointerdown', 1, left, 100));
		expect(captured.has(1)).toBe(true);
		expect(axis.active).toBe(true);
		expect(c.at).toBe(100);
		expect(axis.move(ev('pointermove', 1, left, 600))).toBe(true);
		expect(c.at).toBe(400);
		axis.up(ev('pointerup', 1, left, 250));
		expect(c.at).toBe(250);
		expect(axis.active).toBe(false);
		expect(c.held).toBe(null);
		expect(axis.move(ev('pointermove', 1, left, 50))).toBe(false);
		expect(c.at).toBe(250);
	});

	it('ignores a second pointer on the same plot until the first lets go', () => {
		const c = charts(() => 400);
		const { axis, captured, left } = c.a;
		axis.down(ev('pointerdown', 1, left, 100));
		axis.down(ev('pointerdown', 2, left, 300));
		expect(captured.has(2)).toBe(false);
		expect(c.at).toBe(100);
		expect(axis.move(ev('pointermove', 2, left, 350))).toBe(true); // used, but not followed
		expect(c.at).toBe(100);
		axis.up(ev('pointerup', 2, left, 350));
		expect(axis.active).toBe(true);
		expect(c.held).toBe(400);
		axis.move(ev('pointermove', 1, left, 200));
		expect(c.at).toBe(200);
	});

	it('refuses a drag on the other plot, which cannot release the held range', () => {
		// The natural range follows the count, as xMax does past the last guarantee: the count
		// starts at 400 on a plan whose guarantees end at 250.
		const c = charts(() => Math.max(250, c.at), 400);
		c.a.axis.down(ev('pointerdown', 1, c.a.left, 300));
		expect(c.held).toBe(400);
		expect(c.at).toBe(300);
		c.b.axis.down(ev('pointerdown', 2, c.b.left, 200));
		expect(c.b.axis.active).toBe(false);
		expect(c.b.captured.size).toBe(0);
		c.b.axis.up(ev('pointerup', 2, c.b.left, 200));
		expect(c.held).toBe(400);
		// Still the held range: halfway is 200 of 400, not 125 of 250.
		c.a.axis.move(ev('pointermove', 1, c.a.left, 200));
		expect(c.at).toBe(200);
		c.a.axis.up(ev('pointerup', 1, c.a.left, 200));
		expect(c.held).toBe(null);
		c.b.axis.down(ev('pointerdown', 2, c.b.left, 100));
		expect(c.b.axis.active).toBe(true);
	});

	it('ends without moving on a cancel or a lost capture', () => {
		const c = charts(() => 400);
		const { axis, left } = c.a;
		for (const type of ['pointercancel', 'lostpointercapture']) {
			axis.down(ev('pointerdown', 1, left, 100));
			axis.up(ev(type, 1, left, -FRAME.left)); // clientX 0
			expect(c.at).toBe(100);
			expect(axis.active).toBe(false);
			expect(c.held).toBe(null);
		}
	});

	it('takes only the main button', () => {
		const c = charts(() => 400);
		c.a.axis.down(ev('pointerdown', 1, c.a.left, 100, 2));
		expect(c.a.axis.active).toBe(false);
		expect(c.log).toEqual([]);
	});
});
