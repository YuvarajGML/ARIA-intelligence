// Telegram does not render Markdown headings or tables, so reports are converted to its HTML subset.
// Every output line has balanced tags, which lets long reports be split safely between lines.

const escapeHtml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const INLINE =
  /`([^`]+)`|\[((?:\[[^\]]*\]|[^[\]])+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)|\*\*(?=\S)(.+?)(?<=\S)\*\*(?!\*)|(?<![\w*])\*(?=[^\s*])([^*]+?)(?<=\S)\*(?![\w*])/;

function inline(text: string): string {
  const match = INLINE.exec(text);
  if (!match) return escapeHtml(text);
  const [whole, code, label, url, bold, italic] = match;
  const html =
    code !== undefined
      ? `<code>${escapeHtml(code)}</code>`
      : url !== undefined
        ? `<a href="${escapeHtml(url)}">${inline(label)}</a>`
        : bold !== undefined
          ? `<b>${inline(bold)}</b>`
          : `<i>${inline(italic)}</i>`;
  return (
    escapeHtml(text.slice(0, match.index)) + html + inline(text.slice(match.index + whole.length))
  );
}

const isTableRow = (line: string) => /^\s*\|.*\|\s*$/.test(line);
const isTableDivider = (line: string) => /^\s*\|[\s:|-]+\|\s*$/.test(line);
const cells = (line: string) =>
  line
    .trim()
    .slice(1, -1)
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replace(/\\\|/g, "|"));

export function markdownToTelegramLines(markdown: string): string[] {
  const source = markdown.replace(/\r\n?/g, "\n").split("\n");
  const lines: string[] = [];
  let inCode = false;
  let headers: string[] | null = null;

  for (let index = 0; index < source.length; index++) {
    const line = source[index].trimEnd();
    if (/^\s*```/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) {
      lines.push(line ? `<code>${escapeHtml(line)}</code>` : "");
      continue;
    }
    if (!isTableRow(line)) headers = null;
    else if (isTableDivider(line)) continue;
    else if (!headers && isTableDivider(source[index + 1] ?? "")) {
      headers = cells(line);
      continue;
    } else {
      // Phones cannot show wide tables: each row becomes a titled list.
      const [first, ...rest] = cells(line);
      lines.push(`▪️ <b>${inline(first.replace(/\*\*/g, ""))}</b>`);
      rest.forEach((cell, column) => {
        const header = headers?.[column + 1];
        lines.push(`    ${header ? `${inline(header)}: ` : ""}${inline(cell)}`);
      });
      continue;
    }

    const heading = /^\s{0,3}#{1,6}\s+(.*?)\s*#*$/.exec(line);
    const bullet = /^(\s*)[-*+]\s+(.*)$/.exec(line);
    const quote = /^\s*>\s?(.*)$/.exec(line);
    if (heading) lines.push(`<b>${inline(heading[1].replace(/\*\*/g, ""))}</b>`);
    else if (/^\s*([-*_])(\s*\1){2,}$/.test(line)) lines.push("———");
    else if (bullet) lines.push(`${bullet[1]}• ${inline(bullet[2])}`);
    else if (quote) lines.push(`▎ ${inline(quote[1])}`);
    else lines.push(inline(line));
  }
  return lines;
}

// Splits at spaces; only used for a single line too long for one message.
function splitText(text: string, limit: number): string[] {
  const parts: string[] = [];
  let rest = text;
  while (rest.length > limit) {
    let end = rest.lastIndexOf(" ", limit);
    if (end <= 0) {
      end = limit;
      const entity = rest.lastIndexOf("&", end - 1);
      if (entity > 0 && entity > end - 7 && !rest.slice(entity, end).includes(";")) end = entity;
      // Keep surrogate pairs (such as emoji) in one message.
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;
    }
    parts.push(rest.slice(0, end));
    rest = rest.slice(end).trimStart();
  }
  parts.push(rest);
  return parts;
}

export function telegramMessages(markdown: string, limit = 4096): string[] {
  const lines = markdownToTelegramLines(markdown.trim()).flatMap((line) =>
    line.length <= limit
      ? [line]
      : // Its tags are dropped; entities stay escaped and are never cut apart.
        splitText(line.replace(/<[^>]*>/g, ""), limit),
  );
  const messages: string[] = [];
  let current = "";
  for (const line of lines) {
    if (current && current.length + 1 + line.length > limit) {
      messages.push(current.trim());
      current = line;
    } else current = current ? `${current}\n${line}` : line;
  }
  messages.push(current.trim());
  return messages.filter(Boolean);
}
