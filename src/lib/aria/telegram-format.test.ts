import assert from "node:assert/strict";
import test from "node:test";
import { telegramMessages } from "./telegram-format.ts";

function assertValidHtml(message: string) {
  const open: string[] = [];
  for (const [, closing, tag] of message.matchAll(/<(\/?)([a-z]+)[^>]*>/g)) {
    if (closing) assert.equal(open.pop(), tag);
    else open.push(tag);
  }
  assert.deepEqual(open, []);
  assert.doesNotMatch(
    message.replace(/<\/?(b|i|code|a)\b[^>]*>/g, ""),
    /[<>]|&(?!amp;|lt;|gt;|quot;)/,
  );
}

test("Markdown syntax becomes Telegram formatting", () => {
  const [message] = telegramMessages(
    "# Title\n**bold *nested*** and `a<b` & [link](https://x.example/a_(b))\n- item\n\n| A | B |\n|---|---|\n| one | two |",
  );
  assertValidHtml(message);
  assert.doesNotMatch(message, /\*|`|\||^#|\]\(/m);
  assert.match(message, /<a href="https:\/\/x\.example\/a_\(b\)">/);
});

test("long formatted reports split into valid messages without losing content", () => {
  const report = [
    ...Array.from({ length: 600 }, (_, n) => `- **item${n}end** <&>`),
    `${"x<& ".repeat(3000)}lastend`,
  ].join("\n");
  const messages = telegramMessages(report);
  for (const message of messages) {
    assert.ok(message.length <= 4096);
    assertValidHtml(message);
  }
  const all = messages.join("\n");
  assert.equal(all.match(/item\d+end/g)?.length, 600);
  assert.equal(all.match(/&lt;&amp;/g)?.length, 3600);
  assert.match(all, /lastend/);
});
