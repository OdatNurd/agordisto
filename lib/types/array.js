/******************************************************************************/


import JSON5 from 'json5';

import { errorValue, errorWithValue } from '../errors.js';
import { errorMessage } from '../util.js';
import { checkBounds, isStringInput } from './common.js';


/******************************************************************************/


/* Split a text list on a separator. A backslash before the separator keeps the
 * separator as part of the item, and two backslashes give one backslash. A
 * backslash before anything else stays as it is. */
const splitList = (text, separator) => {
  const items = [];
  let item = '';
  let index = 0;

  while (index < text.length) {
    if (text.startsWith(separator, index) === true) {
      // An unescaped separator ends the current item.
      items.push(item);
      item = '';
      index += separator.length;
    } else if (text[index] === '\\' && text.startsWith(separator, index + 1) === true) {
      // A backslash before the separator adds a literal separator.
      item += separator;
      index += separator.length + 1;
    } else if (text[index] === '\\' && text[index + 1] === '\\') {
      // Two backslashes add one literal backslash.
      item += '\\';
      index += 2;
    } else {
      // Any other character belongs to the current item.
      item += text[index];
      index += 1;
    }
  }

  items.push(item);
  return items;
};


/* The type definition for the elements of an array field. */
const itemTypeFor = (field, types) => types.get(field.items ?? 'string');


/******************************************************************************/


/* A list of values of a single type.
 *
 * Files must contain a real array; a string from the environment can be JSON
 * (when it starts with "[") or a separated list; the command line builds the
 * list from repeated options. */
export const arrayType = {
  bounds: true,
  coerce(value, { fromString, field, types }) {
    const itemType = itemTypeFor(field, types);

    // An item that cannot be coerced should name its position, so the
    // conversion is wrapped rather than left as a bare map.
    const convert = (items, itemFromString) => items.map((item, index) => {
      try {
        return itemType.coerce(item, { fromString: itemFromString, field: {}, types });
      } catch (err) {
        throw errorWithValue(
          `item ${index}: ${errorMessage(err)}`,
          errorValue(err, item)
        );
      }
    });

    // Text layers can be JSON arrays or separated lists.
    if (isStringInput(value, fromString) === true) {
      const text = value.trim();

      if (text === '') {
        return [];
      }

      if (text.startsWith('[') === true) {
        let parsed;

        try {
          parsed = JSON5.parse(text);
        } catch {
          return value;
        }

        // JSON elements keep their JSON types and are not coerced from text.
        return Array.isArray(parsed) === true ? convert(parsed, false) : parsed;
      }

      return convert(
        splitList(value, field.separator ?? ',').map(item => item.trim()),
        true
      );
    }

    if (Array.isArray(value) === false) {
      return value;
    }

    return convert(value, fromString === true);
  },

  validate(value, { field, types }) {
    if (Array.isArray(value) === false) {
      return 'expected an array';
    }

    const bounds = checkBounds(value.length, field, 'items', { count: true });

    if (bounds !== true) {
      return bounds;
    }

    // Length errors above return a message, so the whole array is shown. An
    // item error throws with the item attached, so only that item is shown.
    const itemType = itemTypeFor(field, types);

    // Check every item in place so errors can name its index.
    for (let index = 0; index < value.length; index += 1) {
      let verdict;

      try {
        verdict = itemType.validate(value[index], { field: {}, types });
      } catch (err) {
        throw errorWithValue(
          `at index ${index}: ${errorMessage(err)}`,
          errorValue(err, value[index])
        );
      }

      if (verdict !== true) {
        throw errorWithValue(`at index ${index}: ${verdict}`, value[index]);
      }
    }

    return true;
  },
};


/******************************************************************************/


/* Check the schema options for an array field, and keep them off other
 * fields. */
export const checkArrayField = (field, { active, fail, fieldPath, types }) => {
  // items and separator belong only to an array.
  if (active === false) {
    // If there is an items field but this is not an array, that's bad.
    if (field.items !== undefined) {
      fail(`'${fieldPath}' has items but is not an array`);
    }

    // If there is a separator, but this is not an array, that's bad.
    if (field.separator !== undefined) {
      fail(`'${fieldPath}' has a separator but is not an array`);
    }

    return;
  }

  // When a field is an array, it may name the type of its items; a string item
  // is the default.
  if (field.items !== undefined) {
    // The field that names the type of objects has to exist and be a string.
    if (typeof field.items !== 'string' || field.items === '') {
      fail(`'${fieldPath}' has an invalid item type`);
    }

    // The type of an item has to be known.
    if (types.has(field.items) === false) {
      fail(`'${fieldPath}' uses the unknown item type '${field.items}'`);
    }

    // An item type is used without field options, so an enum has nowhere to
    // get its values from and would fail at the first value.
    if (field.items === 'enum') {
      fail(`'${fieldPath}' cannot use 'enum' as an item type; an enum needs its own values`);
    }
  }

  // If an item separator is given, it has to be a non-empty string without a
  // backslash, because a backslash escapes the separator.
  if (field.separator !== undefined && (
    typeof field.separator !== 'string'
    || field.separator === ''
    || field.separator.includes('\\') === true
  )) {
    fail(`'${fieldPath}' has an invalid separator`);
  }
};


/******************************************************************************/
