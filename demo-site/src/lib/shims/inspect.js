/******************************************************************************/


const customInspectSymbol = Symbol.for('nodejs.util.inspect.custom');
const identifierPattern = /^[A-Za-z_][A-Za-z0-9_]*$/;
const kObjectType = 0;
const kArrayType = 1;


/******************************************************************************/


/* Quote a string with escapes for control characters, matching util.inspect's
 * style. */
function quoteString(value) {
  // Escape backslashes and control characters before choosing quote style.
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t')
    .replace(/\f/g, '\\f')
    .replace(/\v/g, '\\v')
    .replace(/\0/g, '\\x00');

  // Use double quotes when the value has a single quote but no double quote.
  if (value.includes("'") === true && value.includes('"') === false) {
    return `"${escaped.replace(/"/g, '\\"')}"`;
  }

  return `'${escaped.replace(/'/g, "\\'")}'`;
}


/******************************************************************************/


/* Truncate a long string and add Node's remaining-character note before
 * quoting it. */
function formatString(value, ctx) {
  // Keep the text in a local buffer and add a suffix when it gets cut.
  let text = value;
  let trailer = '';

  // Cut the text at the limit and describe the omitted tail outside quotes.
  if (text.length > ctx.maxStringLength) {
    const remaining = text.length - ctx.maxStringLength;

    text = text.slice(0, ctx.maxStringLength);
    trailer = `... ${remaining} more character${remaining === 1 ? '' : 's'}`;
  }

  return quoteString(text) + trailer;
}


/******************************************************************************/


/* Return an object key as a bare identifier when possible, or as a quoted
 * string. */
function formatKey(key) {
  // Bare identifiers keep keys readable; everything else gets quoted.
  if (identifierPattern.test(key) === true) {
    return key;
  }

  return quoteString(key);
}


/******************************************************************************/


/* Return the note that says how many items were omitted. */
function remainingText(remaining) {
  // Keep singular and plural wording aligned with Node's inspect output.
  return `... ${remaining} more item${remaining === 1 ? '' : 's'}`;
}


/******************************************************************************/


/* Report whether an output line fits within the configured break length. */
function isBelowBreakLength(ctx, output, start, base) {
  // When breakLength is infinite, only embedded newlines force a break.
  if (ctx.breakLength === Infinity) {
    if (base !== '' && base.includes('\n') === true) {
      return false;
    }

    for (const item of output) {
      // Any multi-line entry forces the caller to use the wrapped form.
      if (typeof item === 'string' && item.includes('\n') === true) {
        return false;
      }
    }

    return true;
  }

  // Track the prefix width plus every entry as the loop advances.
  let totalLength = output.length + start;
  if (totalLength + output.length > ctx.breakLength) {
    return false;
  }

  for (const item of output) {
    totalLength += item.length;
    if (totalLength > ctx.breakLength) {
      return false;
    }
  }

  // The line fits only when the prefix does not contain a newline.
  return base === '' || base.includes('\n') === false;
}


/******************************************************************************/


/* Group array entries into columns the same way Node does when compact is a
 * number and the array has enough entries. */
function groupArrayElements(ctx, output, value) {
  // Measure entries before deciding whether a column layout makes sense.
  let totalLength = 0;
  let maxLength = 0;
  let outputLength = output.length;

  // Leave room for the omitted-items marker when the array is truncated.
  if (ctx.maxArrayLength < output.length) {
    outputLength -= 1;
  }

  // Each column entry reserves space for a comma and a space.
  const separatorSpace = 2;
  const dataLen = new Array(outputLength);

  // Measure each entry once to find the widest one for column padding.
  for (let index = 0; index < outputLength; index += 1) {
    const len = output[index].length;

    dataLen[index] = len;
    totalLength += len + separatorSpace;

    if (maxLength < len) {
      maxLength = len;
    }
  }

  // Only try columns when the terminal is wide enough and entries are short.
  const actualMax = maxLength + separatorSpace;
  if (actualMax * 3 + ctx.indentationLvl < ctx.breakLength &&
      (totalLength / actualMax > 5 || maxLength <= 6)) {
    // Use Node's rough character-width heuristic to pick a column count.
    const approxCharHeights = 2.5;
    const averageBias = Math.sqrt(actualMax - totalLength / output.length);
    const biasedMax = Math.max(actualMax - 3 - averageBias, 1);
    const columns = Math.min(
      Math.round(Math.sqrt(approxCharHeights * biasedMax * outputLength) / biasedMax),
      Math.floor((ctx.breakLength - ctx.indentationLvl) / actualMax),
      ctx.compact * 4,
      15
    );

    // One column has no layout advantage over the normal flat line.
    if (columns <= 1) {
      return output;
    }

    // Measure the widest entry in each column so rows line up.
    const lineMaxLength = [];
    for (let column = 0; column < columns; column += 1) {
      let lineMax = 0;
      for (let index = column; index < outputLength; index += columns) {
        if (dataLen[index] > lineMax) {
          lineMax = dataLen[index];
        }
      }

      lineMaxLength[column] = lineMax + separatorSpace;
    }

    // Right-align numeric arrays like Node; other arrays stay left-aligned.
    let padStart = true;
    if (value !== undefined) {
      for (let index = 0; index < outputLength; index += 1) {
        if (typeof value[index] !== 'number' && typeof value[index] !== 'bigint') {
          padStart = false;
          break;
        }
      }
    }

    // Assemble each row with the padding for its column.
    const grouped = [];
    for (let index = 0; index < outputLength; index += columns) {
      const max = Math.min(index + columns, outputLength);
      let line = '';
      let cursor = index;

      for (; cursor < max - 1; cursor += 1) {
        const padding = lineMaxLength[cursor - index];
        const text = `${output[cursor]}, `;
        line += padStart === true ? text.padStart(padding, ' ') : text.padEnd(padding, ' ');
      }

      if (padStart === true) {
        const padding = lineMaxLength[cursor - index] - separatorSpace;
        line += output[cursor].padStart(padding, ' ');
      }
      else {
        line += output[cursor];
      }

      grouped.push(line);
    }

    // Reattach the omitted-items marker as the final row.
    if (ctx.maxArrayLength < output.length) {
      grouped.push(output[outputLength]);
    }

    return grouped;
  }

  return output;
}


/******************************************************************************/


/* Join formatted entries with the indentation, line breaks and brackets for the
 * current compact mode. */
function reduceToSingleString(ctx, output, base, braces, extrasType, level, value) {
  // Numeric compact mode tries a one-line form for short arrays first.
  if (ctx.compact !== true) {
    if (typeof ctx.compact === 'number' && ctx.compact >= 1) {
      const entries = output.length;

      // Grouping can change the item count, which skips the one-line check.
      if (extrasType === kArrayType && entries > 6) {
        output = groupArrayElements(ctx, output, value);
      }

      if (ctx.currentDepth - (level + 1) < ctx.compact && entries === output.length) {
        const start = output.length + ctx.indentationLvl +
          braces[0].length + base.length + 10;

        if (isBelowBreakLength(ctx, output, start, base) === true) {
          // Embedded newlines keep the output from collapsing onto one line.
          const joinedOutput = output.join(', ');
          if (joinedOutput.includes('\n') === false) {
            return `${base ? `${base} ` : ''}${braces[0]} ${joinedOutput} ${braces[1]}`;
          }
        }
      }
    }

    // Fall back to one entry per line with nested indentation.
    const indentation = `\n${' '.repeat(ctx.indentationLvl)}`;
    return `${base ? `${base} ` : ''}${braces[0]}${indentation}  ` +
      `${output.join(`,${indentation}  `)}${indentation}${braces[1]}`;
  }

  // Boolean compact mode still prefers one line when everything fits.
  if (isBelowBreakLength(ctx, output, 0, base) === true) {
    return `${braces[0]}${base ? ` ${base}` : ''} ${output.join(', ')} ${braces[1]}`;
  }

  // Wrap entries across indented lines when the single-line form is too long.
  const indentation = ' '.repeat(ctx.indentationLvl);
  const lineStart = base === '' && braces[0].length === 1
    ? ' '
    : `${base ? ` ${base}` : ''}\n${indentation}  `;

  return `${braces[0]}${lineStart}${output.join(`,\n${indentation}  `)} ${braces[1]}`;
}


/******************************************************************************/


/* Format one object or array property value and return it with its key. */
function formatProperty(ctx, object, level, key, isArray) {
  // Reserve nested indentation before rendering the value. In compact mode,
  // object properties that overflow the break length move to the next line.
  const diff = ctx.compact !== true || isArray === true ? 2 : 3;
  ctx.indentationLvl += diff;
  // Objects normally put a space after the colon before the value.
  let extra = ' ';
  const value = layout(object[key], level + 1, ctx);

  if (diff === 3 && ctx.breakLength < value.length) {
    extra = `\n${' '.repeat(ctx.indentationLvl)}`;
  }

  ctx.indentationLvl -= diff;

  // Arrays return just the rendered value; objects keep their key.
  if (isArray === true) {
    return value;
  }

  return `${formatKey(key)}:${extra}${value}`;
}


/******************************************************************************/


/* Format one value with Node's inspect rules for primitives, collections,
 * errors and custom inspectors. */
function layout(entry, level, ctx) {
  // Handle primitives and simple built-ins before cycle and depth bookkeeping.
  if (entry === null) {
    return 'null';
  }

  const type = typeof entry;

  if (type === 'undefined') {
    return 'undefined';
  }

  if (type === 'boolean') {
    return String(entry);
  }

  if (type === 'string') {
    return formatString(entry, ctx);
  }

  if (type === 'number') {
    if (Object.is(entry, -0) === true) {
      return '-0';
    }

    return String(entry);
  }

  if (type === 'bigint') {
    return `${entry}n`;
  }

  if (type === 'symbol') {
    return entry.toString();
  }

  if (type === 'function') {
    return `[Function: ${entry.name || '(anonymous)'}]`;
  }

  // Built-ins with compact inspect forms ignore the depth limit.
  if (entry instanceof Date) {
    return Number.isNaN(entry.getTime()) === true ? 'Invalid Date' : entry.toISOString();
  }

  if (entry instanceof RegExp) {
    return String(entry);
  }

  if (entry instanceof URL) {
    return `URL { href: ${quoteString(entry.href)} }`;
  }

  if (entry instanceof Error) {
    return `${entry.name}: ${entry.message}`;
  }

  // Stop before recursing into an object that is already on the stack.
  if (ctx.seen.has(entry) === true) {
    return '[Circular]';
  }

  if (entry instanceof Map) {
    // Empty maps print in full; non-empty ones collapse past the depth limit.
    if (entry.size === 0) {
      return 'Map(0) {}';
    }

    if (level > ctx.depth && ctx.depth !== null) {
      return '[Map]';
    }

    // Track the Map while its entries render so cycles stop here.
    ctx.seen.add(entry);
    ctx.currentDepth = level + 1;
    ctx.indentationLvl += 2;
    const items = [];
    let count = 0;

    // Render entries in order, stopping with a count at maxArrayLength.
    for (const [key, item] of entry) {
      if (count >= ctx.maxArrayLength) {
        items.push(remainingText(entry.size - count));
        break;
      }
      items.push(`${layout(key, level + 1, ctx)} => ${layout(item, level + 1, ctx)}`);
      count += 1;
    }

    ctx.indentationLvl -= 2;
    ctx.seen.delete(entry);
    return reduceToSingleString(ctx, items, '', [`Map(${entry.size}) {`, '}'], kObjectType, level);
  }

  if (entry instanceof Set) {
    // Like Map, an empty Set ignores the depth limit.
    if (entry.size === 0) {
      return 'Set(0) {}';
    }

    if (level > ctx.depth && ctx.depth !== null) {
      return '[Set]';
    }

    // Like Map, track the Set so a value that points back is circular.
    ctx.seen.add(entry);
    ctx.currentDepth = level + 1;
    ctx.indentationLvl += 2;
    const items = [];
    let count = 0;

    // Render values in insertion order, stopping at the same limit.
    for (const item of entry) {
      if (count >= ctx.maxArrayLength) {
        items.push(remainingText(entry.size - count));
        break;
      }

      items.push(layout(item, level + 1, ctx));
      count += 1;
    }

    ctx.indentationLvl -= 2;
    ctx.seen.delete(entry);

    return reduceToSingleString(ctx, items, '', [`Set(${entry.size}) {`, '}'], kObjectType, level);
  }

  // Objects can supply their own rendering through util.inspect.custom.
  const custom = entry[customInspectSymbol];
  if (typeof custom === 'function') {
    const rendered = custom.call(entry, ctx.depth - level, ctx, inspect);
    return typeof rendered === 'string' ? rendered : layout(rendered, level, ctx);
  }

  // Node prints an empty container in full before it checks the depth limit,
  // and it does not count empty containers as deeper nesting.
  const isArray = Array.isArray(entry) === true;
  const keys = isArray === true ? [] : Object.keys(entry);
  const symbols = isArray === true
    ? []
    : Object.getOwnPropertySymbols(entry).filter(symbol => (
      Object.getOwnPropertyDescriptor(entry, symbol)?.enumerable === true
    ));
  // Null-prototype and custom-class objects show their type in the prefix.
  let prefix = '';

  if (isArray === false) {
    const prototype = Object.getPrototypeOf(entry);

    if (prototype === null) {
      prefix = '[Object: null prototype] ';
    }
    else if (prototype !== Object.prototype && entry.constructor?.name) {
      prefix = `${entry.constructor.name} `;
    }
  }

  if (isArray === true ? entry.length === 0 : keys.length === 0 && symbols.length === 0) {
    return isArray === true ? '[]' : `${prefix}{}`;
  }

  if (level > ctx.depth && ctx.depth !== null) {
    return isArray === true ? '[Array]' : '[Object]';
  }

  // Track the object while its contents render so cycles stop here.
  ctx.seen.add(entry);
  ctx.currentDepth = level + 1;

  // Arrays render slots up to the cap; objects render keys and symbols.
  if (isArray === true) {
    const items = [];
    const maxLength = Math.min(Math.max(0, ctx.maxArrayLength), entry.length);

    // Render array slots up to the cap and note any omitted tail.
    for (let index = 0; index < maxLength; index += 1) {
      items.push(formatProperty(ctx, entry, level, index, true));
    }

    if (entry.length > maxLength) {
      items.push(remainingText(entry.length - maxLength));
    }

    ctx.seen.delete(entry);
    return reduceToSingleString(ctx, items, '', ['[', ']'], kArrayType, level, entry);
  }

  // Render own enumerable string keys in normal property order.
  const entries = [];
  for (const key of keys) {
    entries.push(formatProperty(ctx, entry, level, key, false));
  }

  // Symbol keys render after string keys with the same extra indent.
  for (const symbol of symbols) {
    ctx.indentationLvl += 2;
    const value = layout(entry[symbol], level + 1, ctx);

    ctx.indentationLvl -= 2;
    entries.push(`[${symbol.toString()}]: ${value}`);
  }

  // Join the rendered entries with the object braces and type prefix.
  const rendered = reduceToSingleString(ctx, entries, '', [`${prefix}{`, '}'], kObjectType, level, entry);
  ctx.seen.delete(entry);

  return rendered;
}


/******************************************************************************/


/* Format a value for display with depth, length, compact and break options. */
export function inspect(value, options = {}) {
  // Null length limits mean unlimited; missing options use Node's defaults.
  const maxArrayLength = options.maxArrayLength === null ? Infinity : (options.maxArrayLength ?? 100);
  const maxStringLength = options.maxStringLength === null ? Infinity : (options.maxStringLength ?? 10000);

  // Keep mutable formatting state in one context for recursive calls.
  const ctx = {
    depth: options.depth ?? 2,
    breakLength: options.breakLength ?? 80,
    compact: options.compact ?? 3,
    maxArrayLength,
    maxStringLength,
    indentationLvl: 0,
    currentDepth: 0,
    seen: new Set(),
  };

  return layout(value, 0, ctx);
}


/******************************************************************************/
