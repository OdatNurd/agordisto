import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { marked } from 'marked';

import { docsLanguageAssets } from './docsLanguages.js';


/******************************************************************************/


const here = path.dirname(fileURLToPath(import.meta.url));
const defaultReadmePath = path.resolve(here, '../../README.md');

const moduleId = 'virtual:readme-docs';
const resolvedModuleId = `\0${moduleId}`;


/******************************************************************************/


/* Escape a string for use inside a double-quoted HTML attribute. */
function escapeAttribute(value) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}


/******************************************************************************/


/* Turn heading text into a GitHub-style anchor id. Repeated headings get a
 * numbered suffix so every target stays unique. */
function headingId(text, seen) {
  const base = text
    .toLowerCase()
    .trim()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, '')
    .replace(/\s+/g, '-') || 'section';

  const count = seen.get(base) ?? 0;
  seen.set(base, count + 1);
  return count === 0 ? base : `${base}-${count}`;
}


/******************************************************************************/


/* Render the README into HTML and a table of contents at build time. Heading
 * ids come from the rendered headings, so README changes need no code edits. */
function renderReadme(source) {
  const seen = new Map();
  const toc = [];
  const renderer = new marked.Renderer();
  const defaultTable = renderer.table;

  // Add heading anchors and collect each heading in document order.
  renderer.heading = function(text, level, raw) {
    const id = headingId(raw, seen);
    if (level > 1) {
      toc.push({ id, text: raw, depth: level });
    }
    return `<h${level} id="${id}">${text}</h${level}>\n`;
  };

  // Give wide tables their own horizontal scroll box.
  renderer.table = function(header, body) {
    return `<div class="docs-table-wrap">${defaultTable.call(this, header, body)}</div>\n`;
  };

  // Turn code blocks into Web Awesome highlighters so they get syntax colors
  // and a copy button. Unknown languages stay plain but keep the copy button.
  renderer.code = function(code, infostring) {
    const info = (infostring ?? '').trim().split(/\s+/)[0]?.toLowerCase() ?? '';
    const language = docsLanguageAssets.has(info) === true
      ? ` language="${info}"`
      : '';

    return `<wa-code-highlighter class="docs-code"${language} label="Code example" code="${escapeAttribute(code)}"></wa-code-highlighter>\n`;
  };

  const tokens = marked.lexer(source, { gfm: true });
  const html = marked.parser(tokens, { gfm: true, renderer });
  return { html, toc };
}


/******************************************************************************/


/* Rollup plugin that resolves the virtual docs module to pre-rendered README
 * HTML and table of contents data. */
export function readmeDocs(options = {}) {
  const readmePath = options.readmePath ?? defaultReadmePath;

  return {
    name: 'readme-docs',

    // Claim only the virtual docs module id.
    resolveId(id) {
      return id === moduleId ? resolvedModuleId : null;
    },

    // Render the README into plain string and array exports for the bundle.
    async load(id) {
      if (id !== resolvedModuleId) {
        return null;
      }

      // Rebuild when the README changes during a watching build.
      this.addWatchFile(readmePath);

      const source = await readFile(readmePath, 'utf8');
      const { html, toc } = renderReadme(source);
      return [
        `export const docsHtml = ${JSON.stringify(html)};`,
        `export const docsToc = ${JSON.stringify(toc)};`,
        '',
      ].join('\n');
    },
  };
}


/******************************************************************************/
