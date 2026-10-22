// The curves and pulls needed share one x frame (PullCharts.svelte): the same margins and the same
// range, so their gold and budget lines line up when the charts are stacked.
import type { ScaleLinear } from 'd3-scale';

/** Horizontal margins of both plots: the curves' y-axis labels left, the last x tick right. */
export const FRAME = { left: 46, right: 18 } as const;

/**
 * What a drag of the gold line does: hold the range, move the pull count, let the range go. `start`
 * returns false to refuse the drag (the other chart's line is already being dragged).
 */
export interface DragHandlers {
	start(): boolean;
	move(n: number): void;
	end(): void;
}

interface Axis {
	plot: HTMLElement;
	x: ScaleLinear<number, number>;
	xmax: number;
	on: DragHandlers;
}

/**
 * Dragging a pull count along a plot's x axis, by one pointer at a time. The plot captures the
 * pointer, so its own move, up, cancel and lost-capture handlers must call `move` and `up`.
 */
export function axisDrag(get: () => Axis) {
	/** The pointer dragging; other pointers are ignored until it lets go. */
	let id: number | null = null;
	const nAt = (clientX: number) => {
		const { plot, x, xmax } = get();
		const r = plot.getBoundingClientRect();
		return Math.round(Math.min(xmax, Math.max(0, x.invert(clientX - r.left - FRAME.left))));
	};
	return {
		nAt,
		get active() {
			return id !== null;
		},
		down(e: PointerEvent) {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			const { plot, on } = get();
			if (id !== null || !on.start()) return;
			id = e.pointerId;
			plot.setPointerCapture(e.pointerId);
			on.move(nAt(e.clientX));
		},
		/** True while dragging (the event is used, whichever pointer it is from). */
		move(e: PointerEvent): boolean {
			if (id === null) return false;
			if (e.pointerId === id) get().on.move(nAt(e.clientX));
			return true;
		},
		up(e: PointerEvent) {
			if (id === null || e.pointerId !== id) return;
			const { on } = get();
			// A cancel or a lost capture has no position to go to.
			if (e.type === 'pointerup') on.move(nAt(e.clientX));
			id = null;
			on.end();
		}
	};
}
