// The one control language for chrome floating over content
// (docs/ui/pure-ui-v2-plan.md, D; docs/ui/1030). The reader's top bar is
// frosted capsules floating over the page — navigation, the tool rack, the
// call controls with the AI entry and More — and every control in a capsule is
// the same round button: 32px on a fine pointer and 44px under a coarse one
// (Button's `size="icon"`), an 18px line glyph, the same hover tint, the same
// spring press. The phone draws its keys from the same strings (its bars, the
// back and Settings keys in Lumen's row, the call key), so a button on the
// phone presses and looks like one on the iPad. There is no second set.
//
// Class strings rather than a component: the controls are a Button, a Button
// under a Radix trigger and the pen rack's toggles, and each keeps its own
// element, aria and handler.

// Every glyph in the bar draws at this size.
export const BAR_ICON = 18;

// The frosted capsule a group of controls sits in. Under a coarse pointer the
// controls grow to 44px and fill the bar's height, so the padding goes and the
// edge becomes an inset ring that takes no room.
// pointer-events-auto: the bar around the capsules lets presses through to the
// page (reader/use-reader-chrome.ts); the capsules take them back.
const GLASS = "bg-glass shadow-raised backdrop-blur-md";

export const BAR_GROUP =
  `pointer-events-auto inline-flex shrink-0 items-center gap-0.5 rounded-full border border-glass-border ${GLASS} p-0.5 ` +
  "coarse:border-0 coarse:p-0 coarse:ring-1 coarse:ring-inset coarse:ring-glass-border";

// The same capsule with the coarse geometry at every pointer, for the phone
// shell's keys, which keep their 44px when the phone shell is forced on a
// desktop (`?shell=phone`). Its controls are `size="icon-touch"`.
export const BAR_GROUP_TOUCH =
  `pointer-events-auto inline-flex shrink-0 items-center gap-0.5 rounded-full ring-1 ring-inset ring-glass-border ${GLASS}`;

// The capsule's surface alone, for a bar that lays its controls out itself
// (the phone reader's bottom bar).
export const CHROME_SURFACE = `rounded-full border border-glass-border ${GLASS}`;

// One control in a capsule, at rest. Meant for `variant="ghost" size="icon"`:
// the hover tint replaces the ghost's; the press is Button's own spring
// (`transition-spring press-spring`, ui/button.tsx).
export const BAR_CONTROL =
  "relative flex-none rounded-full text-muted-foreground " +
  "can-hover:hover:bg-muted/70 can-hover:hover:text-foreground";

// A control that is on (the sidebar toggle, the picked pen, More while its menu
// is open): a chip of the page's own white lifted out of the glass.
export const BAR_CONTROL_ON =
  "bg-background text-foreground shadow-raised can-hover:hover:bg-background can-hover:hover:text-foreground";

// The same, for a control whose open state is Radix's `data-state` rather than
// a prop of ours. Spelled out in full: Tailwind only sees whole class names.
export const BAR_CONTROL_OPEN =
  "data-[state=open]:bg-background data-[state=open]:text-foreground data-[state=open]:shadow-raised";

// A status dot on a control's corner. Colour at the call site.
export const BAR_DOT = "pointer-events-none absolute top-1 right-1 h-2 w-2 rounded-full ring-2 ring-background";

// A small frosted capsule for a line of text drawn over the page (the phone's
// page line), so it stays legible over whatever body text runs under it. The
// fill is the paper itself at 95%, not --glass-bg: at the glass's 80% a line of
// ink under the chip still reads through it.
export const GLASS_CHIP =
  "rounded-full border border-glass-border bg-background/95 px-2 py-px shadow-raised backdrop-blur-xl";

// A text control in a capsule (the Update pill in the reader's bar): a
// `float-capsule` button at the capsule's control height, on the glass rather
// than on its own surface.
export const BAR_PILL = "h-8 bg-transparent shadow-none coarse:h-11";
