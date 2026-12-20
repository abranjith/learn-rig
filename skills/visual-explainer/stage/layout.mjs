/** Layout selection never synthesizes narrow geometry. Breakpoint is exclusive. */
export function layoutAt(layouts,width){return layouts.narrow&&width<(layouts.narrow.below??880)?'narrow':'wide';}
export function viewFor(layouts,scenario,layout){return scenario.views?.[layout]??layouts[layout].view;}
