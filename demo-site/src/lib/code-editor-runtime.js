import { Compartment, EditorState } from '@codemirror/state';
import {
  EditorView,
  drawSelection,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
} from '@codemirror/view';

import { defaultKeymap, history, historyKeymap } from '@codemirror/commands';
import {
  HighlightStyle,
  bracketMatching,
  foldGutter,
  foldKeymap,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';

import { tags } from '@lezer/highlight';
import { javascript } from '@codemirror/lang-javascript';
import { yaml } from '@codemirror/lang-yaml';
import { json5 } from 'codemirror-json5';
import { search, searchKeymap } from '@codemirror/search';
import { dotenv } from './dotenv-mode.js';
import { ini } from './ini-mode.js';


/******************************************************************************/


/* The modes that we support. */
const LANGUAGES = {
  javascript: javascript(),
  yaml: yaml(),
  json5: json5(),
  dotenv: dotenv(),
  ini: ini(),
};

/* Return a supported language name, falling back to json5. */
function languageKind(kind) {
  return typeof kind === 'string' && Object.hasOwn(LANGUAGES, kind) === true ? kind : 'json5';
}


/******************************************************************************/


/* Token colours use Web Awesome colour tokens, so the light and dark schemes
 * switch without rebuilding the editor. */
const highlightStyle = HighlightStyle.define([
  {
    tag: [tags.comment, tags.lineComment, tags.blockComment, tags.docComment],
    color: 'var(--wa-color-text-quiet)',
    fontStyle: 'italic',
  },
  {
    tag: [
      tags.keyword, tags.controlKeyword, tags.definitionKeyword,
      tags.moduleKeyword, tags.operatorKeyword, tags.self, tags.modifier,
    ],
    color: 'var(--wa-color-brand-on-quiet)',
  },
  {
    tag: [tags.string, tags.regexp, tags.escape, tags.character, tags.attributeValue],
    color: 'var(--wa-color-success-on-quiet)',
  },
  {
    tag: [tags.number, tags.integer, tags.float, tags.bool, tags.null, tags.atom],
    color: 'var(--wa-color-warning-on-quiet)',
  },
  {
    tag: [tags.propertyName, tags.attributeName, tags.labelName, tags.definition(tags.propertyName)],
    color: 'var(--wa-color-brand-on-quiet)',
  },
  {
    tag: [tags.heading],
    color: 'var(--wa-color-brand-on-quiet)',
    fontWeight: 'var(--wa-font-weight-bold)',
  },
  {
    tag: [tags.variableName, tags.definition(tags.variableName), tags.function(tags.variableName)],
    color: 'var(--wa-color-text-link)',
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace, tags.tagName, tags.macroName],
    color: 'var(--wa-color-text-link)',
  },
  {
    tag: [
      tags.operator, tags.punctuation, tags.separator, tags.bracket,
      tags.brace, tags.paren, tags.squareBracket,
    ],
    color: 'var(--wa-color-text-quiet)',
  },
  {
    tag: [tags.invalid],
    color: 'var(--wa-color-danger-on-quiet)',
  },
  {
    tag: [tags.meta, tags.annotation, tags.processingInstruction],
    color: 'var(--wa-color-text-quiet)',
  },
]);


/******************************************************************************/


/* Draw the fold marker as an SVG chevron. A text glyph in the code font is
 * narrow and sits low in its cell; the SVG centers in the gutter cell. */
function foldMarker(open) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  svg.setAttribute('focusable', 'false');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', open ? 'Fold line' : 'Unfold line');
  svg.setAttribute('title', open ? 'Fold line' : 'Unfold line');
  svg.classList.add('cm-foldMarker');

  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', open ? 'M2.75 4.25 6 7.5l3.25-3.25' : 'M4.25 2.75 7.5 6l-3.25 3.25');
  path.setAttribute('fill', 'none');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  path.setAttribute('stroke-linejoin', 'round');
  svg.append(path);

  return svg;
}


/******************************************************************************/


/* Our editor feature set: line numbers, undo history, selection drawing,
 * special character markers, bracket matching, indentation, folding, find and
 * multi-select, and the default key map. No autocomplete or lint. */
const baseExtensions = [
  lineNumbers(),
  highlightActiveLineGutter(),
  highlightActiveLine(),
  highlightSpecialChars(),
  history(),
  drawSelection(),
  indentOnInput(),
  bracketMatching(),
  foldGutter({ markerDOM: foldMarker }),
  search(),
  syntaxHighlighting(highlightStyle),
  keymap.of([...defaultKeymap, ...historyKeymap, ...foldKeymap, ...searchKeymap]),
  EditorState.tabSize.of(2),
  EditorState.allowMultipleSelections.of(true),
];


/******************************************************************************/


/* Build the ARIA and spelling attributes for the editor content element. */
function attributesFor(labelledBy, describedBy) {
  // Keep spellcheck off; optional ARIA ids are added only when provided.
  const attributes = {
    'aria-multiline': 'true',
    autocapitalize: 'off',
    autocorrect: 'off',
    spellcheck: 'false',
  };

  if (typeof labelledBy === 'string' && labelledBy !== '') {
    attributes['aria-labelledby'] = labelledBy;
  }

  if (typeof describedBy === 'string' && describedBy !== '') {
    attributes['aria-describedby'] = describedBy;
  }

  return EditorView.contentAttributes.of(attributes);
}


/******************************************************************************/


/* Mount one CodeMirror view. The caller owns the element and must call
 * destroy() when the view goes away. */
export function createCodeEditor(options) {
  const {
    parent,
    doc = '',
    language = 'json5',
    labelledBy = '',
    describedBy = '',
    onChange = () => {},
  } = options ?? {};

  if (parent === null || parent === undefined) {
    throw new Error('A parent element is needed for the code editor.');
  }

  // Keep the language in a compartment so sync() can swap it without rebuilding
  // the view.
  const languageSlot = new Compartment();
  const contentAttributes = attributesFor(labelledBy, describedBy);
  let currentLanguage = languageKind(language);
  let applyingExternal = false;

  // Create a fresh state for a document and language; only user edits report.
  function createState(text, kind) {
    return EditorState.create({
      doc: String(text ?? ''),
      extensions: [
        baseExtensions,
        languageSlot.of(LANGUAGES[kind]),
        contentAttributes,
        EditorView.updateListener.of(update => {
          // Ignore changes made by sync() so replacing a document stays silent.
          if (update.docChanged === true && applyingExternal === false) {
            onChange(update.state.doc.toString());
          }
        }),
      ],
    });
  }

  // Mount one view and reuse it for every sync() call.
  const view = new EditorView({
    parent,
    state: createState(doc, currentLanguage),
    // Slotted tab panels put this host inside a shadow tree in the flattened
    // tree. Keep CodeMirror's styles in the document so they reach our slotted
    // markup.
    root: document,
  });

  return {
    // Replace the document and language when they changed from outside the
    // editor.
    sync(nextDoc, nextLanguage) {
      const text = String(nextDoc ?? '');
      const wantedLanguage = languageKind(nextLanguage);

      if (text !== view.state.doc.toString()) {
        // A new document replaces the view state, as a fresh textarea would in
        // its place: no old undo steps survive to restore text from another
        // saved item, and reading starts at the top.
        currentLanguage = wantedLanguage;
        applyingExternal = true;
        try {
          view.setState(createState(text, currentLanguage));
          view.scrollDOM.scrollTop = 0;
          view.scrollDOM.scrollLeft = 0;
        }
        finally {
          applyingExternal = false;
        }

        return;
      }

      if (wantedLanguage !== currentLanguage) {
        // A language-only change keeps the text and undo history.
        currentLanguage = wantedLanguage;
        view.dispatch({ effects: languageSlot.reconfigure(LANGUAGES[wantedLanguage]) });
      }
    },

    // Focus the editor and set its selection to the given range.
    focus(anchor = 0, head = anchor) {
      // Clamp both endpoints to the document and fall back to safe defaults.
      const length = view.state.doc.length;
      const start = Math.max(0, Math.min(Number.isFinite(anchor) ? anchor : 0, length));
      const end = Math.max(0, Math.min(Number.isFinite(head) ? head : start, length));

      view.dispatch({
        selection: { anchor: start, head: end },
        scrollIntoView: true,
      });
      view.focus();
    },

    // Scroll the editor to the given vertical position.
    scrollTo(top = 0) {
      view.scrollDOM.scrollTop = Math.max(0, Number.isFinite(top) ? top : 0);
    },

    // Release the CodeMirror view and its DOM.
    destroy() {
      view.destroy();
    },
  };
}


/******************************************************************************/
