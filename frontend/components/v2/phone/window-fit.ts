/**
 * For the two windows v1 and v2 share (Log a touchpoint, Record an ask). Every class here
 * acts only inside Experience v2 (`data-ui="v2"` on <html>, which windows follow), so a v1
 * organisation's windows look exactly as before. In v2 the window is never taller than the
 * screen and scrolls inside itself, and under 768px its buttons and fields are 44px tall.
 * That last rule reaches every button and field in the window except the shared close X, so a
 * small control added to either window later (a tick box, a switch) needs its own look at 375px.
 */
/**
 * For a v2 window you type in. Under 768px it opens 16px below the top of the screen instead
 * of in the middle: a phone's keyboard covers the lower half without resizing the page, so a
 * centred window would lose its buttons under it. From 768px the window stays centred. Only
 * for v2-only windows (it is not scoped to `data-ui="v2"`).
 */
export const V2_WINDOW_TOP = "max-md:top-4 max-md:translate-y-0"

export const V2_WINDOW_FIT =
  "[[data-ui=v2]_&]:max-h-[85dvh] [[data-ui=v2]_&]:overflow-y-auto max-md:[[data-ui=v2]_&_button:not([data-slot=dialog-close])]:min-h-11 max-md:[[data-ui=v2]_&_input]:min-h-11"
