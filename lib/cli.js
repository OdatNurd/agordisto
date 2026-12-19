/******************************************************************************/


import { parseArgs } from 'node:util';


/******************************************************************************/


/* The parseArgs() shape for each field type. A type that is not listed becomes
 * an ordinary string option that the type system coerces later. */
const OPTION_TYPE = new Map([
  ['boolean', { type: 'boolean' }],
  ['array', { type: 'string', multiple: true }],
]);


/******************************************************************************/


/* Return the schema field records that have a command line argument, in the
 * order that the schema defined them. */
const argFields = schema =>
  [...schema.fields.values()].filter(record => record.field.arg !== undefined);


/******************************************************************************/


/* Build the parseArgs() options map from the fields of a schema.
 *
 * Only fields with an arg become command line options; others are skipped.
 *
 * A boolean becomes a boolean option so that --no-flag works, an array becomes
 * a repeated string option, and everything else is a string that is coerced by
 * the type system after it arrives. */
function buildOptions(schema) {
  const options = {};

  // Iterate over all of the schema fields that have an argument.
  for (const record of argFields(schema)) {
    const { arg, short, type } = record.field;

    // Use the parseArgs type for this field, or a plain string by default.
    options[arg] = { ...(OPTION_TYPE.get(type) ?? { type: 'string' }) };

    // If there's a short option, include it.
    if (short !== undefined) {
      options[arg].short = short;
    }
  }

  return options;
}


/******************************************************************************/


/* Parse the command line arguments into a map of field path to raw value.
 *
 * The parser is deliberately non-strict and allows positional arguments,
 * because the process that is starting a config may have flags of its own.
 * Anything that this schema does not name is left alone rather than treated as
 * an error for that reason.
 *
 * A value that is missing from an option that requires one becomes the boolean
 * true in parseArgs(); that value becomes an error entry for the field rather
 * than being sent to a type where it would produce a confusing type error. */
export function parseCli(argv, schema) {
  // Build the options.
  const options = buildOptions(schema);
  const values = new Map();
  const errors = [];

  // If the schema has no command line options, we're done.
  if (Object.keys(options).length === 0) {
    return { values, errors };
  }

  let parsed;

  try {
    // Parse the arguments.
    parsed = parseArgs({
      args: argv,
      options,
      strict: false,
      allowPositionals: true,
      allowNegative: true,
    });
  } catch (error) {
    errors.push({
      path: '',
      message: `cannot parse command line arguments: ${error.message}`,
    });

    return { values, errors };
  }

  // Record a missing value error for an option that requires a value.
  const missingValue = (path, arg) => {
    errors.push({
      path,
      arg,
      message: `the '--${arg}' option requires a value`,
    });
  };

  // Scan over and grab values from the fields that have an argument.
  for (const record of argFields(schema)) {
    const { arg, type } = record.field;

    // If the option was not given, then we have nothing to do.
    if (Object.hasOwn(parsed.values, arg) === false) {
      continue;
    }

    // Grab the value. Based on its type, we have some additional error handling
    // here.
    let value = parsed.values[arg];
    if (type === 'array') {
      // When an item is supposed to be an array, turn it into one if it's not
      // already, so that downstream we don't need to care.
      if (Array.isArray(value) === false) {
        value = [value];
      }

      // If the value contains non-string values, record an error for the field.
      if (value.some(item => typeof item !== 'string') === true) {
        missingValue(record.path, arg);
        continue;
      }
    } else if (type !== 'boolean' && value === true) {
      missingValue(record.path, arg);
      continue;
    }

    // Store the value.
    values.set(record.path, value);
  }

  return { values, errors };
}


/******************************************************************************/
