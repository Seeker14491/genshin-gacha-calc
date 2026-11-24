// Focus after removing a card from a list (objectives, tracked 4★s, budget cards): the removed
// card's remove button had it, so without a new place it falls to the page.
import { tick } from 'svelte';

/**
 * Once a card removed at `index` has left the list, focuses the remove button (`data-remove`) of the
 * card that took its place, or of the one before it when it was last; with no remove button left,
 * `fallback`, the list's add button. Both are read after the update, as the list can unmount with
 * its last card (or its last removable one).
 */
export async function focusAfterRemove(
	list: () => HTMLElement | null | undefined,
	index: number,
	fallback: () => HTMLElement | null | undefined
): Promise<void> {
	await tick();
	const buttons = list()?.querySelectorAll<HTMLElement>(':scope > li [data-remove]') ?? [];
	(buttons[Math.min(index, buttons.length - 1)] ?? fallback())?.focus();
}
