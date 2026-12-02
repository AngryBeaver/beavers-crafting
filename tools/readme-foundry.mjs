#!/usr/bin/env node
// README.md as HTML for the description on foundryvtt.com (packages/beavers-crafting/edit).
// Links within the README stay on the page (#anchor, headings get GitHub's ids); pictures and other files of the repo
// point to GitHub; the title (# …) is left out, the package page has its own.
// Usage: node tools/readme-foundry.mjs [--no-copy]   writes dist/foundry-description.html and copies it to the clipboard
// Only the Markdown the README uses: headings, paragraphs, lists, code blocks, tables, links, images, bold, italic, code.

import fs from "fs";
import path from "path";
import { execFileSync } from "child_process";
import { fileURLToPath } from "url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "https://github.com/AngryBeaver/beavers-crafting";
const RAW = "https://raw.githubusercontent.com/AngryBeaver/beavers-crafting/main/";
const BLOB = `${REPO}/blob/main/`;
const OUT = path.join(ROOT, "dist", "foundry-description.html");

const escape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const isExternal = (url) => /^[a-z]+:/i.test(url);

/** a link of the README: on the page, a file of the repo on GitHub, or outside */
function href(url) {
  if (url.startsWith("#")) return { url, external: false };
  const own = url.match(/^(?:\.\/)?README\.md(#.*)?$/i);
  if (own) return { url: own[1] || "#", external: false };
  return { url: isExternal(url) ? url : BLOB + url.replace(/^\.\//, ""), external: true };
}

const imageSrc = (url) => (isExternal(url) ? url : RAW + url.replace(/^\.\//, ""));

function inline(text) {
  const codes = [];
  let s = text.replace(/`([^`]+)`/g, (_, code) => `\u0000${codes.push(`<code>${escape(code)}</code>`) - 1}\u0000`);
  s = escape(s);
  // images, also inside links: [![alt](img)](href)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, (_, alt, src) => `<img src="${imageSrc(src)}" alt="${alt}">`);
  s = s.replace(/\[((?:<img[^>]*>)|[^\]]+)\]\(([^)\s]+)\)/g, (_, label, url) => {
    const link = href(url.replace(/&amp;/g, "&"));
    const attrs = link.external ? ` target="_blank" rel="noopener"` : "";
    return `<a href="${escape(link.url)}"${attrs}>${label}</a>`;
  });
  s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  s = s.replace(/(^|[\s(])\*([^*\s][^*]*?)\*(?=[\s).,:;!?]|$)/g, "$1<em>$2</em>");
  return s.replace(/\u0000(\d+)\u0000/g, (_, i) => codes[Number(i)]);
}

/** GitHub's id of a heading: lower case, without punctuation, spaces to "-", repeated ones numbered */
const slugs = new Map();
function slug(text) {
  const plain = text
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/`/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N} _-]/gu, "")
    .replace(/ /g, "-");
  const count = slugs.get(plain) ?? 0;
  slugs.set(plain, count + 1);
  return count ? `${plain}-${count}` : plain;
}

const indentOf = (line) => line.match(/^ */)[0].length;
const LIST_ITEM = /^( *)([-*]|\d+\.) +(.*)$/;
const FENCE = /^ *```/;
const VIDEO = /^https:\/\/github\.com\/user-attachments\/assets\/\S+$/;

/** blocks of lines (already without the common indentation) to html */
function blocks(lines) {
  const html = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed || /^<!--.*-->$/.test(trimmed)) {
      i++;
    } else if (FENCE.test(line)) {
      const body = [];
      for (i++; i < lines.length && !FENCE.test(lines[i]); i++) body.push(lines[i]);
      i++;
      html.push(`<pre><code>${escape(body.join("\n"))}</code></pre>`);
    } else if (/^#{1,6} /.test(line)) {
      const [, hashes, text] = line.match(/^(#{1,6}) +(.*)$/);
      const id = slug(text);
      // the title: the package page shows its own
      if (hashes.length > 1) html.push(`<h${hashes.length} id="${id}">${inline(text)}</h${hashes.length}>`);
      i++;
    } else if (trimmed.startsWith("|") && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] || "")) {
      const cells = (row) => row.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
      const head = cells(line);
      const rows = [];
      for (i += 2; i < lines.length && lines[i].trim().startsWith("|"); i++) rows.push(cells(lines[i]));
      html.push(
        "<table>\n<thead><tr>" + head.map((c) => `<th>${inline(c)}</th>`).join("") + "</tr></thead>\n<tbody>\n" +
          rows.map((r) => "<tr>" + r.map((c) => `<td>${inline(c)}</td>`).join("") + "</tr>").join("\n") +
          "\n</tbody>\n</table>",
      );
    } else if (LIST_ITEM.test(line)) {
      const end = listEnd(lines, i);
      html.push(list(lines.slice(i, end)));
      i = end;
    } else if (VIDEO.test(trimmed)) {
      html.push(`<p><video src="${trimmed}" controls muted style="max-width: 100%"></video></p>`);
      i++;
    } else {
      const text = [];
      for (; i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !/^#{1,6} /.test(lines[i])
        && !LIST_ITEM.test(lines[i]) && !(lines[i].trim().startsWith("|") && text.length === 0); i++) {
        text.push(lines[i].trim());
      }
      html.push(`<p>${inline(text.join(" "))}</p>`);
    }
  }
  return html.join("\n");
}

/** where a list starting at line start ends: a line that is neither an item nor indented under one */
function listEnd(lines, start) {
  const base = indentOf(lines[start]);
  let i = start + 1;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      // a blank line: the list goes on when the next line belongs to it
      const next = lines.slice(i + 1).find((l) => l.trim());
      if (next === undefined || (indentOf(next) <= base && !LIST_ITEM.test(next)) || indentOf(next) < base) break;
      i++;
    } else if (indentOf(line) > base || (LIST_ITEM.test(line) && indentOf(line) === base)) {
      i++;
    } else {
      break;
    }
  }
  while (i > start && !lines[i - 1].trim()) i--;
  return i;
}

/** a list: its items, each with the lines indented under it as its own blocks */
function list(lines) {
  const base = indentOf(lines[0]);
  const ordered = /^\d+\./.test(lines[0].trim());
  const items = [];
  for (const line of lines) {
    const m = line.match(LIST_ITEM);
    if (m && m[1].length === base) items.push([m[3]]);
    else items[items.length - 1].push(line);
  }
  const html = items.map(([first, ...rest]) => {
    // continuation lines of the first line belong to its text, the rest are blocks of their own
    const text = [first];
    let k = 0;
    for (; k < rest.length && rest[k].trim() && !LIST_ITEM.test(rest[k]) && !FENCE.test(rest[k])
      && !/^ *!\[/.test(rest[k]) && !VIDEO.test(rest[k].trim()); k++) text.push(rest[k].trim());
    const sub = rest.slice(k);
    const subIndent = Math.min(...sub.filter((l) => l.trim()).map(indentOf));
    const inner = sub.length ? blocks(sub.map((l) => l.slice(Math.min(subIndent, indentOf(l))))) : "";
    return `<li>${inline(text.join(" "))}${inner ? "\n" + inner + "\n" : ""}</li>`;
  });
  const tag = ordered ? "ol" : "ul";
  return `<${tag}>\n${html.join("\n")}\n</${tag}>`;
}

const markdown = fs.readFileSync(path.join(ROOT, "README.md"), "utf8").replace(/\r\n/g, "\n");
const result = blocks(markdown.split("\n")) + "\n";
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, result);
console.log(`written ${path.relative(ROOT, OUT)} (${result.length} characters)`);

if (!process.argv.includes("--no-copy") && process.platform === "win32") {
  execFileSync("powershell", ["-NoProfile", "-Command", `Get-Content -Raw -Encoding utf8 '${OUT}' | Set-Clipboard`]);
  console.log("copied to the clipboard: paste it into the description (source code view) on foundryvtt.com");
}
