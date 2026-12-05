// A least-recently-used map: the engine's caches keep only their most recent entries, so editing a
// plan for a long session does not keep every slider value and pool size it has seen.

/** An entry's weight, and the most the entries may weigh together. */
export interface LruBudget<V> {
	weigh: (v: V) => number;
	max: number;
}

export class Lru<V> {
	private map = new Map<string, { v: V; w: number }>();
	private weight = 0;
	/**
	 * At most `max` entries, and with a budget, no more weight than it allows, but for the most recent
	 * entry.
	 */
	constructor(
		private readonly max: number,
		private readonly budget?: LruBudget<V>
	) {}

	get(key: string): V | undefined {
		const e = this.map.get(key);
		if (e !== undefined) {
			this.map.delete(key);
			this.map.set(key, e);
		}
		return e?.v;
	}

	set(key: string, v: V): void {
		this.drop(key);
		const w = this.budget?.weigh(v) ?? 0;
		this.map.set(key, { v, w });
		this.weight += w;
		while (
			this.map.size > 1 &&
			(this.map.size > this.max || (this.budget && this.weight > this.budget.max))
		)
			this.drop(this.map.keys().next().value!);
	}

	clear(): void {
		this.map.clear();
		this.weight = 0;
	}

	/** The entry for `key`, made and stored when missing. */
	getOr(key: string, make: () => V): V {
		let v = this.get(key);
		if (v === undefined) this.set(key, (v = make()));
		return v;
	}

	private drop(key: string): void {
		const e = this.map.get(key);
		if (!e) return;
		this.map.delete(key);
		this.weight -= e.w;
	}
}
