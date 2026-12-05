// The door's tools and what is said beside them (src/ui/components/companion/door-tools.ts):
// web_search and read_page mount where the provider can search, and the
// paragraph on when to search rides with them; elsewhere the line saying search
// is unavailable rides instead (docs/info/24). Run: scripts/t.sh.

import { expect, test } from "bun:test";
import { providers } from "../../../../src/ai/providers";
import { DRAW_PICTURE_PROMPT, liveDrawPictureTools } from "../../../../src/pictures/tool";
import { DEFAULT_SETTINGS } from "../../../../src/platform/app/settings";
import { openDoorTurn } from "../../../../src/soul";
import { ABOUT_APP_TOOL } from "../../../../src/soul/intro";
import { doorTools, doorToolsPrompt, type DoorToolPorts } from "../../../../src/ui/components/companion/door-tools";
import { VISUAL_GUIDE } from "../../../../src/visuals/guide";
import { WEB_SEARCH_PROMPT, WEB_SEARCH_UNAVAILABLE_PROMPT } from "../../../../src/websearch/prompt";
import { installAppData } from "../../../support/appdata-fake";
import { toolText } from "../../../support/tool-text";

function ports(settings: DoorToolPorts["settings"]): DoorToolPorts {
  return {
    threadId: "door-t",
    date: "2026-10-18",
    raiseCard: () => {},
    links: [],
    settings,
  };
}

test("the door says when to search where it can, and that it cannot where it cannot", () => {
  const searching = doorTools(
    ports({ defaultProviderId: "anthropic-api", defaultModelId: providers["anthropic-api"].getModels()[0].id, everydayModelId: null }),
  );
  const names = searching.map((t) => t.name);
  expect(names).toContain("web_search");
  expect(names).toContain("read_page");
  expect(doorToolsPrompt(searching)).toBe([WEB_SEARCH_PROMPT, VISUAL_GUIDE].filter(Boolean).join("\n\n"));

  const notSearching = doorTools(
    ports({ defaultProviderId: "groq", defaultModelId: providers.groq.getModels()[0].id, everydayModelId: null }),
  );
  expect(notSearching.map((t) => t.name)).not.toContain("web_search");
  expect(doorToolsPrompt(notSearching)).toBe([WEB_SEARCH_UNAVAILABLE_PROMPT, VISUAL_GUIDE].filter(Boolean).join("\n\n"));
});

test("about_app at the door lists draw_picture when the surface mounts it", async () => {
  installAppData();
  const door = ports(DEFAULT_SETTINGS);
  for (const ready of [false, true]) {
    const drawing = await liveDrawPictureTools({ threadId: door.threadId, ready: async () => ready });
    const tools = doorTools({ ...door, drawing });
    const turn = await openDoorTurn({
      settings: DEFAULT_SETTINGS,
      threadId: door.threadId,
      date: door.date,
      tools,
      prompt: doorToolsPrompt(tools),
    });
    const about = turn!.tools.find((tool) => tool.name === ABOUT_APP_TOOL)!;
    expect(turn!.tools.some((tool) => tool.name === "draw_picture")).toBe(ready);
    expect(turn!.systemPrompt.includes(DRAW_PICTURE_PROMPT)).toBe(ready);
    expect(toolText(await about.execute({})).includes("- draw_picture: Draw a picture")).toBe(ready);
    expect(turn!.tools.map((tool) => tool.name)).toContain("render_visual");
    expect(turn!.systemPrompt).toContain(VISUAL_GUIDE);
    expect(toolText(await about.execute({}))).toContain("- render_visual: Place one interactive explanation");
  }
});
