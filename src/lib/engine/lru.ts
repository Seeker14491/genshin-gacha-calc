// A least-recently-used map: the engine's caches keep only their most recent entries, so editing a
// plan for a long session does not keep every slider value and pool size it has seen.

export class Lru<V> {
	private map = new Map<string, V>();
	constructor(private readonly max: number) {}

	get(key: string): V | undefined {
		const v = this.map.get(key);
		if (v !== undefined) {
			this.map.delete(key);
			this.map.set(key, v);
		}
		return v;
	}

	set(key: string, v: V): void {
		this.map.delete(key);
		if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value!);
		this.map.set(key, v);
	}

	clear(): void {
		this.map.clear();
	}

	/** The entry for `key`, made and stored when missing. */
	getOr(key: string, make: () => V): V {
		let v = this.get(key);
		if (v === undefined) this.set(key, (v = make()));
		return v;
	}
}
