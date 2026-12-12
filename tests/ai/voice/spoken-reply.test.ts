import { expect, test } from "bun:test";
import { createSpokenReply } from "../../../src/ai/voice/spoken-reply";

function parse(...chunks: string[]) {
  const corrections: string[] = [];
  const reply = createSpokenReply((text) => corrections.push(text));
  const text = chunks.map((chunk) => reply.push(chunk)).join("") + reply.finish();
  return { text, corrections };
}

const spoken = "我想聊 le livre, no, el poema 🐝";
const header = `\ufeff \t<heard>${spoken}</heard> \t\r\n`;

test("strips the metadata line across any chunk boundary", () => {
  const output = `${header}¡Claro!\n我们聊哪一首？`;
  const expected = { text: "¡Claro!\n我们聊哪一首？", corrections: [spoken] };
  for (let at = 0; at <= output.length; at++) expect(parse(output.slice(0, at), output.slice(at))).toEqual(expected);
  expect(parse(...output)).toEqual(expected);
});

test("emits one correction when the header is followed only by a tool or stream end", () => {
  expect(parse("<heard>Bonjour</heard>")).toEqual({ text: "", corrections: ["Bonjour"] });
});

test.each(["", "  ", "  <", "普通回答", "<healthy> fine", "\n\nNo metadata."])(
  "preserves a reply with no metadata line %j",
  (text) => expect(parse(...text)).toEqual({ text, corrections: [] }),
);

test.each([
  "<heard></heard>\n",
  "<heard>  </heard>\n",
  "<heard mode=\"speech\">secret</heard>\n",
  "<heard>line one\nline two</heard>\n",
  "<heard><secret></heard>\n",
  "<heard>metadata</heard>",
  `<heard>${"x".repeat(5000)}</heard>\n`,
])("suppresses invalid or uncertain metadata", (prefix) => {
  expect(parse(...`${prefix}Okay.`)).toEqual({ text: "Okay.", corrections: [] });
});

test("does not expose incomplete metadata", () => {
  expect(parse(" <hear")).toEqual({ text: "", corrections: [] });
  expect(parse("<heard>truncated secret")).toEqual({ text: "", corrections: [] });
});
