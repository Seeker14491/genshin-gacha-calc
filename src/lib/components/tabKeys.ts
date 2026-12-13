/** Move focus and activate the adjacent tab, wrapping at either end of a horizontal tablist. */
export function onTabKey(event: KeyboardEvent & { currentTarget: HTMLButtonElement }) {
	const tab = event.currentTarget;
	const list = tab.parentElement!;
	let next: Element | null;
	switch (event.key) {
		case 'ArrowRight':
			next = tab.nextElementSibling ?? list.firstElementChild;
			break;
		case 'ArrowLeft':
			next = tab.previousElementSibling ?? list.lastElementChild;
			break;
		case 'Home':
			next = list.firstElementChild;
			break;
		case 'End':
			next = list.lastElementChild;
			break;
		default:
			return;
	}
	if (next instanceof HTMLButtonElement) {
		event.preventDefault();
		next.focus();
		next.click();
	}
}
