// The curves and pulls needed share one x frame (PullCharts.svelte): the same margins and the same
// range, so their gold and budget lines line up when the charts are stacked.
import type { ScaleLinear } from 'd3-scale';

/** Horizontal margins of both plots: the curves' y-axis labels left, the last x tick right. */
export const FRAME = { left: 46, right: 18 } as const;

/** What a drag of the gold line does: hold the range, move the pull count, let the range go. */
export interface DragHandlers {
	start(): void;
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
 * Dragging a pull count along a plot's x axis. The plot captures the pointer, so its own move and
 * up handlers must call `move` and `up`.
 */
export function axisDrag(get: () => Axis) {
	let active = false;
	const nAt = (clientX: number) => {
		const { plot, x, xmax } = get();
		const r = plot.getBoundingClientRect();
		return Math.round(Math.min(xmax, Math.max(0, x.invert(clientX - r.left - FRAME.left))));
	};
	return {
		nAt,
		get active() {
			return active;
		},
		down(e: PointerEvent) {
			if (e.button !== 0) return;
			e.preventDefault();
			e.stopPropagation();
			const { plot, on } = get();
			plot.setPointerCapture(e.pointerId);
			active = true;
			on.start();
			on.move(nAt(e.clientX));
		},
		/** True while dragging (the event is used). */
		move(e: PointerEvent): boolean {
			if (!active) return false;
			get().on.move(nAt(e.clientX));
			return true;
		},
		up(e: PointerEvent) {
			if (!active) return;
			const { on } = get();
			on.move(nAt(e.clientX));
			active = false;
			on.end();
		}
	};
}
