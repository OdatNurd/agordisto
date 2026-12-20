/******************************************************************************/


/* Remove leading and trailing spaces, tabs and newlines. */
function trimSpaces(input) {
  // Trim only spaces, tabs and newlines, not every Unicode space.
  return input.replace(/^[ \t\n]+/, '').replace(/[ \t\n]+$/, '');
}


/******************************************************************************/


/* Parse .env content with Node 24's Dotenv rules and return a key-value
 * object. */
export function parseEnv(input) {
  if (typeof input !== 'string') {
    throw new TypeError('The "content" argument must be of type string');
  }

  // Track parsed keys in a fresh store and normalize line endings up front.
  const store = {};
  let content = trimSpaces(input.replaceAll('\r', ''));

  // Consume one assignment per pass, trimming whitespace between records.
  while (content.length > 0) {
    // Skip empty lines and comments.
    if (content[0] === '\n' || content[0] === '#') {
      const newline = content.indexOf('\n');
      content = newline === -1 ? '' : content.slice(newline + 1);

      continue;
    }

    // Find the first '=' or newline. A newline first means an invalid line.
    let equalsOrNewline = -1;
    for (let index = 0; index < content.length; index += 1) {
      const char = content[index];

      if (char === '=' || char === '\n') {
        equalsOrNewline = index;
        break;
      }
    }

    // A line without '=' is invalid, so skip it when a newline follows.
    if (equalsOrNewline === -1 || content[equalsOrNewline] === '\n') {
      // Drop the bad line and keep parsing the rest of the text.
      if (equalsOrNewline !== -1) {
        content = trimSpaces(content.slice(equalsOrNewline + 1));
        continue;
      }

      break;
    }

    // Split the key from the value text before examining the value.
    let key = trimSpaces(content.slice(0, equalsOrNewline));
    content = content.slice(equalsOrNewline + 1);

    // An empty value at the end of the line, or at EOF.
    if (content.length === 0 || content[0] === '\n') {
      store[key] = '';
      continue;
    }

    // Trim spaces before quote handling so the quote check is accurate.
    content = trimSpaces(content);

    // Skip lines with an empty key after trimming spaces.
    if (key.length === 0) {
      continue;
    }

    // Remove an 'export ' prefix and trim after it.
    if (key.startsWith('export ')) {
      key = trimSpaces(key.slice(7));
    }

    // The text ended right after the key, so the value is empty.
    if (content.length === 0) {
      store[key] = '';
      break;
    }

    // Double quoted value: expand literal \n sequences.
    if (content[0] === '"') {
      const closingQuote = content.indexOf('"', 1);

      if (closingQuote !== -1) {
        let value = content.slice(1, closingQuote);
        let position = 0;

        // Replace each escape and move past the inserted newline.
        while ((position = value.indexOf('\\n', position)) !== -1) {
          value = `${value.slice(0, position)}\n${value.slice(position + 2)}`;
          position += 1;
        }

        store[key] = value;
        // Continue with the line after the closing quote.
        const newline = content.indexOf('\n', closingQuote + 1);
        content = newline === -1 ? '' : content.slice(newline + 1);

        continue;
      }

      // No closing quote: fall into the generic quoted-value branch below,
      // matching the C++ control flow.
    }

    // Other quote styles keep their text until the matching quote or line end.
    if (content[0] === "'" || content[0] === '"' || content[0] === '`') {
      const closingQuote = content.indexOf(content[0], 1);

      // No closing quote means the value stops at the newline or EOF.
      if (closingQuote === -1) {
        const newline = content.indexOf('\n');
        if (newline !== -1) {
          store[key] = content.slice(0, newline);
          content = content.slice(newline + 1);
        }
        else {
          store[key] = content;
          break;
        }
      }
      else {
        // A closed quote ends the value; continue on the next line.
        store[key] = content.slice(1, closingQuote);
        const newline = content.indexOf('\n', closingQuote + 1);

        content = newline === -1 ? '' : content.slice(newline + 1);

        continue;
      }
    }
    else {
      // Unquoted values run to the newline, or to the end of the text.
      const newline = content.indexOf('\n');
      let value = newline === -1 ? content : content.slice(0, newline);

      // Drop a trailing comment and trim spaces around the value.
      const hash = value.indexOf('#');

      if (hash !== -1) {
        value = value.slice(0, hash);
      }

      store[key] = trimSpaces(value);
      content = newline === -1 ? '' : content.slice(newline + 1);
    }

    // Trim spaces between the current record and the next one.
    content = trimSpaces(content);
  }

  return store;
}


/******************************************************************************/
