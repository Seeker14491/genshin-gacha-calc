1. **P2 — Plan replacement retains the previous plan’s edit lock.** [RadianceSetting.svelte:36](/home/seekr/projects/web+javascript/genshin-gacha-calc/src/lib/components/inputs/RadianceSetting.svelte:36)

   Start at **100%**, type **99.9999**, then load a same-page share hash specifying **50%** before Enter, `change`, or `blur`. The component remains mounted and `editing` stays true: the field displays **99.9999%** while the engine, slider and chip use **50%**. An edit ending through an eventless hide/show likewise never clears this flag. Synchronization requires a later commit event.

   I verified the replacement case using the component’s script and Svelte’s reactive runtime. The added browser test changes the setting only **after Enter has cleared `editing`**, so it misses this case.

No other verified issues found. Vitest could not start because Vite attempted a write on the read-only filesystem. Playwright tests were read only; no files were modified.