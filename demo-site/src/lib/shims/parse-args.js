import { browserProcess } from './process.js';


/******************************************************************************/


/* Check whether an object has an own property with the given key. */
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);


/******************************************************************************/


/* Return an own property value from an object, or undefined when it is
 * missing. */
function objectGetOwn(object, prop) {
  // Only read values that the object owns itself.
  return hasOwn(object, prop) ? object[prop] : undefined;
}


/******************************************************************************/


/* Return a property from an option definition when that option exists. */
function optionsGetOwn(options, longOption, prop) {
  // Missing options have no properties to read.
  if (hasOwn(options, longOption)) {
    return objectGetOwn(options[longOption], prop);
  }

  // An unknown option has no metadata.
  return undefined;
}


/******************************************************************************/


/* Report whether a value can be used as an option argument. */
const isOptionValue = value => value !== null && value !== undefined;


/******************************************************************************/


/* Report whether a value looks like another option, such as a dash-prefixed
 * string. */
const isOptionLikeValue = value =>
  value !== null && value !== undefined && value.length > 1 && value[0] === '-';


/******************************************************************************/


/* Report whether an argument is a single short option such as -p. */
const isLoneShortOption = arg =>
  arg.length === 2 && arg[0] === '-' && arg[1] !== '-';


/******************************************************************************/


/* Report whether an argument is a long option with no inline value. */
const isLoneLongOption = arg =>
  arg.length > 2 && arg.startsWith('--') && arg.includes('=', 2) === false;


/******************************************************************************/


/* Report whether an argument is a long option with an inline =value. */
const isLongOptionAndValue = arg =>
  arg.length > 2 && arg.startsWith('--') && arg.includes('=', 2);


/******************************************************************************/


/* Return the long option name for a short option character, or the character
 * itself. */
function findLongOptionForShort(shortOption, options) {
  // Match the short flag against every option definition.
  for (const [longOption, optionConfig] of Object.entries(options)) {
    if (objectGetOwn(optionConfig, 'short') === shortOption) {
      return longOption;
    }
  }

  // Unknown short flags keep the character as their option name.
  return shortOption;
}


/******************************************************************************/


/* Report whether an argument is a group of short boolean options. */
function isShortOptionGroup(arg, options) {
  // A short group needs a dash and at least two characters after it.
  if (arg.length <= 2 || arg[0] !== '-' || arg[1] === '-') {
    return false;
  }

  // Only the first short flag decides whether the group takes a value.
  const longOption = findLongOptionForShort(arg[1], options);

  return optionsGetOwn(options, longOption, 'type') !== 'string';
}


/******************************************************************************/


/* Report whether an argument is a short option with an attached value. */
function isShortOptionAndValue(arg, options) {
  // An attached value needs extra characters after the dash.
  if (arg.length <= 2 || arg[0] !== '-' || arg[1] === '-') {
    return false;
  }

  // A string option with extra characters after its short flag owns them.
  const longOption = findLongOptionForShort(arg[1], options);

  return optionsGetOwn(options, longOption, 'type') === 'string';
}


/******************************************************************************/


/* Split raw argument strings into option, positional and terminator tokens. */
function argsToTokens(args, options) {
  // Track tokens and the source argument index across group expansion.
  const tokens = [];
  let index = -1;
  let groupCount = 0;
  // Copy args so expanding a short-option group can requeue derived flags.
  const remainingArgs = args.slice();

  while (remainingArgs.length > 0) {
    // Take the next argument and peek at the one after it.
    const arg = remainingArgs.shift();
    const nextArg = remainingArgs[0];

    // Expanded flags share their parent argument index.
    if (groupCount > 0) {
      groupCount -= 1;
    }
    else {
      index += 1;
    }

    if (arg === '--') {
      // '--' ends option parsing; everything after it is positional.
      tokens.push({ kind: 'option-terminator', index });

      for (const value of remainingArgs) {
        index += 1;
        tokens.push({ kind: 'positional', index, value });
      }

      break;
    }

    if (isLoneShortOption(arg)) {
      // A lone short option may consume the next argument as its value.
      const longOption = findLongOptionForShort(arg[1], options);
      let value;
      let inlineValue;

      if (optionsGetOwn(options, longOption, 'type') === 'string' && isOptionValue(nextArg)) {
        value = remainingArgs.shift();
        inlineValue = false;
      }

      // Record the option and step past a separate value when one was read.
      tokens.push({ kind: 'option', name: longOption, rawName: arg, index, value, inlineValue });
      if (value !== null && value !== undefined) {
        index += 1;
      }

      continue;
    }

    if (isShortOptionGroup(arg, options)) {
      // Expand a short group into separate flags; a string option takes the
      // rest of the group as its value.
      const expanded = [];
      // Walk the flags in the group and stop after a string flag.
      for (let position = 1; position < arg.length; position += 1) {
        const shortOption = arg[position];
        const longOption = findLongOptionForShort(shortOption, options);

        if (optionsGetOwn(options, longOption, 'type') !== 'string' || position === arg.length - 1) {
          expanded.push(`-${shortOption}`);
        }
        else {
          expanded.push(`-${arg.slice(position)}`);
          break;
        }
      }

      // Requeue the derived flags ahead of the remaining arguments.
      remainingArgs.unshift(...expanded);
      groupCount = expanded.length;
      continue;
    }

    if (isShortOptionAndValue(arg, options)) {
      // A short option with trailing characters owns them as an inline value.
      const shortOption = arg[1];
      const longOption = findLongOptionForShort(shortOption, options);

      tokens.push({
        kind: 'option', name: longOption, rawName: `-${shortOption}`,
        index, value: arg.slice(2), inlineValue: true,
      });

      continue;
    }

    if (isLoneLongOption(arg)) {
      // A lone long option may also consume the next argument as its value.
      const longOption = arg.slice(2);
      let value;
      let inlineValue;

      if (optionsGetOwn(options, longOption, 'type') === 'string' && isOptionValue(nextArg)) {
        value = remainingArgs.shift();
        inlineValue = false;
      }

      // Record the option and step past a separate value when one was read.
      tokens.push({ kind: 'option', name: longOption, rawName: arg, index, value, inlineValue });
      if (value !== null && value !== undefined) {
        index += 1;
      }

      continue;
    }

    if (isLongOptionAndValue(arg)) {
      // Long options with '=' carry their value on the same token.
      const equalIndex = arg.indexOf('=');
      const longOption = arg.slice(2, equalIndex);

      tokens.push({
        kind: 'option', name: longOption, rawName: `--${longOption}`,
        index, value: arg.slice(equalIndex + 1), inlineValue: true,
      });

      continue;
    }

    // Anything left is a positional argument.
    tokens.push({ kind: 'positional', index, value: arg });
  }

  return tokens;
}


/******************************************************************************/


/* Store one parsed option token in the result values, handling negatives and
 * repeats. */
function storeOption(token, options, values, allowNegative) {
  // Copy the token fields because negative flags rewrite both of them.
  let longOption = token.name;
  let optionValue = token.value;

  // Never let a parsed option name touch the object prototype.
  if (longOption === '__proto__') {
    return;
  }

  // '--no-foo' sets foo to false unless the token already has a value.
  if (allowNegative === true && longOption.startsWith('no-') === true && optionValue === undefined) {
    longOption = longOption.slice(3);
    token.name = longOption;
    optionValue = false;
  }

  const newValue = optionValue ?? true;
  // Append repeated values for multiple options; otherwise last value wins.
  if (optionsGetOwn(options, longOption, 'multiple') === true) {
    if (values[longOption]) {
      values[longOption].push(newValue);
    }
    else {
      values[longOption] = [newValue];
    }
  }
  else {
    values[longOption] = newValue;
  }
}


/******************************************************************************/


/* Validate one option token against the declared options for strict mode. */
function checkOptionUsage(config, token) {
  let tokenName = token.name;

  // A missing definition is either a negative flag or an unknown option.
  // A negative flag is valid only when its positive boolean exists.
  if (hasOwn(config.options, tokenName) === false) {
    if (config.allowNegative === true && tokenName.startsWith('no-')) {
      tokenName = tokenName.slice(3);

      if (hasOwn(config.options, tokenName) === false ||
          optionsGetOwn(config.options, tokenName, 'type') !== 'boolean') {
        throw new Error(`Unknown option '${token.rawName}'`);
      }
    }
    else {
      throw new Error(`Unknown option '${token.rawName}'`);
    }
  }

  const short = optionsGetOwn(config.options, tokenName, 'short');
  // Use one display name for every strict-mode error about this option.
  const shortAndLong = `${short ? `-${short}, ` : ''}--${tokenName}`;
  const type = optionsGetOwn(config.options, tokenName, 'type');

  // String options need an argument; boolean options must not receive one.
  if (type === 'string' && typeof token.value !== 'string') {
    throw new Error(`Option '${shortAndLong} <value>' argument missing`);
  }

  if (type === 'boolean' && token.value !== null && token.value !== undefined) {
    throw new Error(`Option '${shortAndLong}' does not take an argument`);
  }
}


/******************************************************************************/


/* Refuse an option value that looks like another option unless it was written
 * inline. */
function checkOptionLikeValue(token) {
  // Inline values may start with a dash; separate ones are likely a mistake.
  if (token.inlineValue !== true && isOptionLikeValue(token.value) === true) {
    // Pick the example that matches the flag style the caller used.
    const example = token.rawName.startsWith('--') === true
      ? `'${token.rawName}=-XYZ'`
      : `'--${token.name}=-XYZ' or '${token.rawName}-XYZ'`;
    throw new Error(
      `Option '${token.rawName}' argument is ambiguous. ` +
      `Did you forget to specify the option argument for '${token.rawName}'? ` +
      `To specify an option argument starting with a dash use ${example}.`
    );
  }
}


/******************************************************************************/


/* Check the shape of the options table before parsing. */
function validateOptions(options) {
  // Reject a missing or non-object options table before reading keys.
  if (options === null || typeof options !== 'object' || Array.isArray(options) === true) {
    throw new TypeError('The "options" argument must be of type object');
  }

  // Validate every option definition eagerly so bad tables fail fast.
  for (const [longOption, optionConfig] of Object.entries(options)) {
    if (optionConfig === null || typeof optionConfig !== 'object' || Array.isArray(optionConfig) === true) {
      throw new TypeError(`The "options.${longOption}" argument must be of type object`);
    }

    // Each definition needs a supported type plus optional metadata checks.
    const optionType = objectGetOwn(optionConfig, 'type');
    if (optionType !== 'string' && optionType !== 'boolean') {
      throw new TypeError(`The "options.${longOption}.type" argument must be one of: string, boolean`);
    }

    // A short flag, when present, must be a single character.
    if (hasOwn(optionConfig, 'short')) {
      const shortOption = optionConfig.short;

      if (typeof shortOption !== 'string') {
        throw new TypeError(`The "options.${longOption}.short" argument must be of type string`);
      }

      if (shortOption.length !== 1) {
        throw new TypeError(`The "options.${longOption}.short" argument must be a single character`);
      }
    }

    // The multiple flag must be a boolean when present.
    if (hasOwn(optionConfig, 'multiple') && typeof optionConfig.multiple !== 'boolean') {
      throw new TypeError(`The "options.${longOption}.multiple" argument must be of type boolean`);
    }

    // Defaults must match both the declared type and the multiple flag.
    const defaultValue = objectGetOwn(optionConfig, 'default');
    if (defaultValue !== undefined) {
      if (optionType === 'string') {
        if (optionConfig.multiple === true) {
          if (Array.isArray(defaultValue) === false || defaultValue.some(item => typeof item !== 'string')) {
            throw new TypeError(`The "options.${longOption}.default" argument must be an array of strings`);
          }
        }
        else if (typeof defaultValue !== 'string') {
          throw new TypeError(`The "options.${longOption}.default" argument must be of type string`);
        }
      }
      else if (optionType === 'boolean') {
        if (optionConfig.multiple === true) {
          if (Array.isArray(defaultValue) === false || defaultValue.some(item => typeof item !== 'boolean')) {
            throw new TypeError(`The "options.${longOption}.default" argument must be an array of booleans`);
          }
        }
        else if (typeof defaultValue !== 'boolean') {
          throw new TypeError(`The "options.${longOption}.default" argument must be of type boolean`);
        }
      }
    }
  }
}


/******************************************************************************/


/* Parse command line arguments with the subset of Node 24's util.parseArgs
 * rules that the library needs. */
export function parseArgs(config = {}) {
  // The config object is required before any field can be read.
  if (config === null || typeof config !== 'object') {
    throw new TypeError('The "config" argument must be of type object');
  }

  // Resolve config defaults first, matching Node's util.parseArgs behavior.
  const args = objectGetOwn(config, 'args') ?? browserProcess.argv.slice(2);
  const strict = objectGetOwn(config, 'strict') ?? true;
  const allowPositionals = objectGetOwn(config, 'allowPositionals') ?? !strict;
  const returnTokens = objectGetOwn(config, 'tokens') ?? false;
  const allowNegative = objectGetOwn(config, 'allowNegative') ?? false;
  const options = objectGetOwn(config, 'options') ?? { __proto__: null };

  // Validate every config field before parsing so type errors match Node.
  if (Array.isArray(args) === false || args.some(item => typeof item !== 'string')) {
    throw new TypeError('The "args" argument must be an array of strings');
  }

  if (typeof strict !== 'boolean') {
    throw new TypeError('The "strict" argument must be of type boolean');
  }

  if (typeof allowPositionals !== 'boolean') {
    throw new TypeError('The "allowPositionals" argument must be of type boolean');
  }

  if (typeof returnTokens !== 'boolean') {
    throw new TypeError('The "tokens" argument must be of type boolean');
  }

  if (typeof allowNegative !== 'boolean') {
    throw new TypeError('The "allowNegative" argument must be of type boolean');
  }

  // Check the option table shape before argument parsing starts.
  validateOptions(options);

  // Pack validated settings for strict-mode checks while tokens are walked.
  const parseConfig = { args, strict, options, allowPositionals, allowNegative };
  const tokens = argsToTokens(args, options);
  const values = { __proto__: null };
  const positionals = [];
  const result = { values, positionals };

  if (returnTokens === true) {
    // Tokens are optional; values and positionals always come back.
    result.tokens = tokens;
  }

  // Walk tokens in order: strict mode checks options before storing them.
  for (const token of tokens) {
    if (token.kind === 'option') {
      if (strict === true) {
        checkOptionUsage(parseConfig, token);
        checkOptionLikeValue(token);
      }

      storeOption(token, options, values, allowNegative);
    }
    else if (token.kind === 'positional') {
      // Stop on a positional value when the config does not allow any.
      if (allowPositionals === false) {
        throw new Error(`Unexpected argument '${token.value}'. This command does not take positional arguments`);
      }

      // Positionals keep their command-line order.
      positionals.push(token.value);
    }
  }

  // Fill defaults only for options that did not appear on the command line.
  for (const [longOption, optionConfig] of Object.entries(options)) {
    const defaultValue = objectGetOwn(optionConfig, 'default');

    if (defaultValue !== undefined && values[longOption] === undefined && longOption !== '__proto__') {
      values[longOption] = defaultValue;
    }
  }

  return result;
}


/******************************************************************************/
