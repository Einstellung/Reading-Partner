// draw_picture: the companion draws a picture into the conversation, with the
// image model the reader's own provider account offers (ai/image-generation.ts).
//
// Mounted only where this device can draw. The call returns at once: the
// receipt names the picture, the chat draws it from that receipt
// (ui/components/chat/chatParts.ts) and follows the record as the drawing
// lands (draw.ts), so the answer streams on while the image is made.

import { Type } from "typebox";
import type { AgentTool } from "../legion/durable/contract";
import { imageGenerationReady } from "../ai/image-generation";
import { t } from "../i18n";
import { startPicture } from "./draw";
import { newPictureId } from "./store";

export const DRAW_PICTURE_TOOL = "draw_picture";

export const DRAW_PICTURE_PROMPT =
  "Pictures: draw_picture puts a picture into the conversation. Use it when a picture makes an idea " +
  "easier to grasp — an intuition, a scene, a metaphor, the shape of something — not to decorate. " +
  "At most one picture per answer unless the reader asks for more. Image models get exact labels, " +
  "numbers and precise geometry wrong, so never rely on the picture for those: say the exact part in " +
  "words. No need to announce the picture beyond what reads naturally; it appears in a minute.";

export interface DrawPictureToolDeps {
  /** Start the drawing and answer the picture's id once its pending record is kept. */
  start(input: { prompt: string; caption: string }): Promise<string>;
}

const CAPTION_MAX = 120;

export function buildDrawPictureTool(deps: DrawPictureToolDeps): AgentTool {
  return {
    name: DRAW_PICTURE_TOOL,
    label: () => t("chat.picture.toolLabel"),
    effect: "write",
    description:
      "Draw a picture into the conversation, shown to the reader under your answer. Returns at once; " +
      "the picture is drawn in the background and appears when ready (10-60 s), so carry on with the " +
      "answer and do not describe its details as if you had seen it. Write the prompt for an image " +
      "model: what is in the picture, its composition and style. Keep text, labels and numbers out of it.",
    parameters: Type.Object({
      prompt: Type.String({ description: "What to draw, written for an image model." }),
      caption: Type.Optional(
        Type.String({ description: "A short caption shown with the picture, in the reader's language." }),
      ),
    }),
    async execute(args) {
      const prompt = String(args.prompt ?? "").trim();
      if (!prompt) throw new Error("draw_picture needs a prompt.");
      const caption = String(args.caption ?? "").trim().slice(0, CAPTION_MAX);
      const id = await deps.start({ prompt, caption });
      return {
        text: "Drawing started; the picture appears in the conversation when it is ready.",
        receipt: { label: "Drew a picture", summary: caption, link: { kind: "picture", id } },
      };
    },
  };
}

export interface LiveDrawPictureOptions {
  bookId?: string;
  threadId?: string;
  ready?: () => Promise<boolean>;
}

/** The tool on this device: none where the provider cannot draw or its credential is not at hand. */
export async function liveDrawPictureTools(options: LiveDrawPictureOptions = {}): Promise<AgentTool[]> {
  const ready = await (options.ready ?? (() => imageGenerationReady()))().catch(() => false);
  if (!ready) return [];
  const about = {
    ...(options.bookId ? { bookId: options.bookId } : {}),
    ...(options.threadId ? { threadId: options.threadId } : {}),
  };
  return [
    buildDrawPictureTool({
      start: async (input) => {
        const id = newPictureId();
        await startPicture(id, { ...input, ...about });
        return id;
      },
    }),
  ];
}
