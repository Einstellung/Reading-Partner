// The tablet/desktop shell's left sidebar, minus React (docs/51): which items it
// has, which screen each one opens, and which one is lit for the screen that is
// showing. None of it touches the DOM, so the rendering can change without
// re-deriving any of it (CLAUDE.md).
//
// HomeScreen lives here because this is what maps it to the sidebar, and a type
// in a .tsx would drag React into every test that wants to assert the mapping.

// The launch layer in front of the library. "library" belongs to App, which
// renders the shelf; it is in the union so the two navigate through one setter.
// "settings" is one of them too: it is a page of the content area with the
// sidebar still beside it, not a screen laid over the app (docs/51).
export type HomeScreen =
  | "vestibule"
  | "library"
  | "settings";

export type ShellNavId = "today" | "topics" | "settings";

// Top to bottom, in the order a day uses them: what is open now, what came in
// overnight, everything else. Settings is a nav id but not one of these — it is
// pinned to the bottom of the sidebar, away from the day's three.
// The label is a catalog key, looked up at render so a language switch redraws it.
export interface ShellNavItem {
  id: ShellNavId;
  labelKey:
    | "shell.nav.today"
    | "shell.nav.topics";
}

export const SHELL_NAV_ITEMS: readonly ShellNavItem[] = [
  { id: "today", labelKey: "shell.nav.today" },
  { id: "topics", labelKey: "shell.nav.topics" },
];

export function shellNavItems(): ShellNavItem[] {
  return [...SHELL_NAV_ITEMS];
}

// The screen a request actually lands on.
export function reachableScreen(screen: HomeScreen, _shown: Record<string, boolean | undefined> = {}): HomeScreen {
  return screen;
}

export function hiddenByExperiments(_screen: string, _shown: Record<string, boolean | undefined>): boolean {
  return false;
}

// Where an item goes. The shelf is what Topics opens; a topic that is already
// open stays open, which is App's business and not this table's.
export function screenForNav(id: ShellNavId): HomeScreen {
  switch (id) {
    case "today":
      return "vestibule";
    case "topics":
      return "library";
    case "settings":
      return "settings";
  }
}

// Which item is lit.
// Null while the reader is open, where the sidebar is not drawn at all.
export function activeNavFor(screen: HomeScreen | null): ShellNavId | null {
  switch (screen) {
    case "vestibule":
      return "today";
    case "library":
      return "topics";
    case "settings":
      return "settings";
    default:
      return null;
  }
}
