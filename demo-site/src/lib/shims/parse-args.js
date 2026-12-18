import { browserProcess } from './process.js';


/******************************************************************************/


/* Check whether an object has an own property with the given key. */
const hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);


/******************************************************************************/


/* Return an own property value from an object, or undefined when it is
 * missing. */
function objectGetOwn(object, prop) {
  return hasOwn(object, prop) ? object[prop] : undefined;
}


/******************************************************************************/


/* Return a property from an option definition when that option exists. */
function optionsGetOwn(options, longOption, prop) {
  if (hasOwn(options, longOption)) {
    return objectGetOwn(options[longOption], prop);
  }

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
  for (const [longOption, optionConfig] of Object.entries(options)) {
    if (objectGetOwn(optionConfig, 'short') === shortOption) {
      return longOption;
    }
  }

  return shortOption;
}


/******************************************************************************/


/* Report whether an argument is a group of short boolean options. */
function isShortOptionGroup(arg, options) {
  if (arg.length <= 2 || arg[0] !== '-' || arg[1] === '-') {
    return false;
  }

  const firstShort = arg[1];
  const longOption = findLongOptionForShort(firstShort, options);

  return optionsGetOwn(options, longOption, 'type') !== 'string';
}


/******************************************************************************/


/* Report whether an argument is a short option with an attached value. */
function isShortOptionAndValue(arg, options) {
  if (arg.length <= 2 || arg[0] !== '-' || arg[1] === '-') {
    return false;
  }

  const shortOption = arg[1];
  const longOption = findLongOptionForShort(shortOption, options);

  return optionsGetOwn(options, longOption, 'type') === 'string';
}


/******************************************************************************/


/* Split raw argument strings into option, positional and terminator tokens. */
function argsToTokens(args, options) {
  const tokens = [];
  let index = -1;
  let groupCount = 0;
  const remainingArgs = args.slice();

  while (remainingArgs.length > 0) {
    const arg = remainingArgs.shift();
    const nextArg = remainingArgs[0];

    if (groupCount > 0) {
      groupCount -= 1;
    }
    else {
      index += 1;
    }

    if (arg === '--') {
      tokens.push({ kind: 'option-terminator', index });

      for (const value of remainingArgs) {
        index += 1;
        tokens.push({ kind: 'positional', index, value });
      }

      break;
    }

    if (isLoneShortOption(arg)) {
      const shortOption = arg[1];
      const longOption = findLongOptionForShort(shortOption, options);
      let value;
      let inlineValue;

      if (optionsGetOwn(options, longOption, 'type') === 'string' && isOptionValue(nextArg)) {
        value = remainingArgs.shift();
        inlineValue = false;
      }

      tokens.push({ kind: 'option', name: longOption, rawName: arg, index, value, inlineValue });
      if (value !== null && value !== undefined) {
        index += 1;
      }

      continue;
    }

    if (isShortOptionGroup(arg, options)) {
      const expanded = [];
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

      remainingArgs.unshift(...expanded);
      groupCount = expanded.length;
      continue;
    }

    if (isShortOptionAndValue(arg, options)) {
      const shortOption = arg[1];
      const longOption = findLongOptionForShort(shortOption, options);
      const value = arg.slice(2);

      tokens.push({
        kind: 'option', name: longOption, rawName: `-${shortOption}`,
        index, value, inlineValue: true,
      });

      continue;
    }

    if (isLoneLongOption(arg)) {
      const longOption = arg.slice(2);
      let value;
      let inlineValue;

      if (optionsGetOwn(options, longOption, 'type') === 'string' && isOptionValue(nextArg)) {
        value = remainingArgs.shift();
        inlineValue = false;
      }

      tokens.push({ kind: 'option', name: longOption, rawName: arg, index, value, inlineValue });
      if (value !== null && value !== undefined) {
        index += 1;
      }

      continue;
    }

    if (isLongOptionAndValue(arg)) {
      const equalIndex = arg.indexOf('=');
      const longOption = arg.slice(2, equalIndex);
      const value = arg.slice(equalIndex + 1);

      tokens.push({
        kind: 'option', name: longOption, rawName: `--${longOption}`,
        index, value, inlineValue: true,
      });

      continue;
    }

    tokens.push({ kind: 'positional', index, value: arg });
  }

  return tokens;
}


/******************************************************************************/


/* Store one parsed option token in the result values, handling negatives and
 * repeats. */
function storeOption(token, options, values, allowNegative) {
  let longOption = token.name;
  let optionValue = token.value;

  if (longOption === '__proto__') {
    return;
  }

  if (allowNegative === true && longOption.startsWith('no-') === true && optionValue === undefined) {
    longOption = longOption.slice(3);
    token.name = longOption;
    optionValue = false;
  }

  const newValue = optionValue ?? true;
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
  const shortAndLong = `${short ? `-${short}, ` : ''}--${tokenName}`;
  const type = optionsGetOwn(config.options, tokenName, 'type');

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
  if (token.inlineValue !== true && isOptionLikeValue(token.value) === true) {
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
  if (options === null || typeof options !== 'object' || Array.isArray(options) === true) {
    throw new TypeError('The "options" argument must be of type object');
  }

  for (const [longOption, optionConfig] of Object.entries(options)) {
    if (optionConfig === null || typeof optionConfig !== 'object' || Array.isArray(optionConfig) === true) {
      throw new TypeError(`The "options.${longOption}" argument must be of type object`);
    }

    const optionType = objectGetOwn(optionConfig, 'type');
    if (optionType !== 'string' && optionType !== 'boolean') {
      throw new TypeError(`The "options.${longOption}.type" argument must be one of: string, boolean`);
    }

    if (hasOwn(optionConfig, 'short')) {
      const shortOption = optionConfig.short;

      if (typeof shortOption !== 'string') {
        throw new TypeError(`The "options.${longOption}.short" argument must be of type string`);
      }

      if (shortOption.length !== 1) {
        throw new TypeError(`The "options.${longOption}.short" argument must be a single character`);
      }
    }

    if (hasOwn(optionConfig, 'multiple') && typeof optionConfig.multiple !== 'boolean') {
      throw new TypeError(`The "options.${longOption}.multiple" argument must be of type boolean`);
    }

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
  if (config === null || typeof config !== 'object') {
    throw new TypeError('The "config" argument must be of type object');
  }

  const args = objectGetOwn(config, 'args') ?? browserProcess.argv.slice(2);
  const strict = objectGetOwn(config, 'strict') ?? true;
  const allowPositionals = objectGetOwn(config, 'allowPositionals') ?? !strict;
  const returnTokens = objectGetOwn(config, 'tokens') ?? false;
  const allowNegative = objectGetOwn(config, 'allowNegative') ?? false;
  const options = objectGetOwn(config, 'options') ?? { __proto__: null };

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

  validateOptions(options);

  const parseConfig = { args, strict, options, allowPositionals, allowNegative };
  const tokens = argsToTokens(args, options);
  const values = { __proto__: null };
  const positionals = [];
  const result = { values, positionals };

  if (returnTokens === true) {
    result.tokens = tokens;
  }

  for (const token of tokens) {
    if (token.kind === 'option') {
      if (strict === true) {
        checkOptionUsage(parseConfig, token);
        checkOptionLikeValue(token);
      }

      storeOption(token, options, values, allowNegative);
    }
    else if (token.kind === 'positional') {
      if (allowPositionals === false) {
        throw new Error(`Unexpected argument '${token.value}'. This command does not take positional arguments`);
      }

      positionals.push(token.value);
    }
  }

  for (const [longOption, optionConfig] of Object.entries(options)) {
    const defaultValue = objectGetOwn(optionConfig, 'default');

    if (defaultValue !== undefined && values[longOption] === undefined && longOption !== '__proto__') {
      values[longOption] = defaultValue;
    }
  }

  return result;
}


/******************************************************************************/
