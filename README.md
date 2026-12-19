# Simple Configuration

`agordisto` is a small, synchronous configuration library for Node. The name is
Esperanto for "the one who handles configuration", which is a fair description
of the job and a lot more fun to type than `config`, though also harder to
spell correctly.

You can try the library in the browser demo at
[agordisto.odatnurd.net](https://agordisto.odatnurd.net).

It exists to replace `convict` and `dotenv` in my own projects, but perhaps
others may be enamoured with its opintionated thoughts on configuration.

Largely, I created this because `convict` is CommonJS, there is no way to get a
dynamic value without weird nonsense, and it has too much boilerplate that I
would rather wrap. Also, I found myself constantly wondering where values were
coming from when debugging things.

`agordisto` fixes these things;
  - defining a schema does no I/O at all.
  - one call to `load()` resolves every layer in a stated order. Derived values
    are functions that cascade. Types are one line to register. Sensitive fields
    are redacted when they are shown, serialized or reported, and still come
    back as real values from `get()`.

The package is native ESM, plain JavaScript with no build step, and requires
Node `24.0.0` or newer, since it uses functionality that does not exist in Node
in prior versions (as far as I know or care).

> ℹ️ **Dependencies**
> The package has exactly two runtime dependencies: `json5` and `yaml`. Both are
> pure JavaScript with no transitive dependencies of their own. Everything else
> comes from `node:*`.


## Installation

Install `agordisto` via `npm`, `pnpm`, and so on, in the usual way.

```sh
npm install @odatnurd/agordisto
```

Node `24.0.0` or newer is required. You can optionally tell Node to ignore such
warnings, though things are not likely to work if you do so; YMMV.


## Usage

The following is a complete, if small, application configuration. It reads an
optional `app.json`, the `.env` file next to it, the real process environment
and the command line, in that precedence order.

```js
import { resolve } from 'node:path';

import { defineConfig, getOsConfigDir } from '@odatnurd/agordisto';

export const config = defineConfig({
  baseDir: {
    doc: 'Root directory of the install',
    type: 'string',
    default: ({ context }) => context.baseDir,
  },

  configDir: {
    doc: 'OS-specific configuration folder',
    type: 'string',
    env: 'APP_CONFIG_DIR',
    arg: 'config-dir',
    default: () => getOsConfigDir('my-app'),
  },

  storageFile: {
    doc: 'Full path to the persistent storage file',
    type: 'string',
    default: ({ get }) => resolve(get('configDir'), 'storage.json'),
  },

  port: {
    doc: 'Port the web server listens on',
    type: 'port',
    env: 'PORT',
    arg: 'port',
    short: 'p',
    default: 3000,
  },

  logging: {
    level: {
      doc: 'Server logging level',
      type: 'enum',
      values: ['error', 'warn', 'info', 'debug'],
      env: 'LOG_LEVEL',
      arg: 'log-level',
      default: 'info',
    },
  },

  apiKey: {
    doc: 'API key for the upstream service',
    type: 'string',
    env: 'API_KEY',
    sensitive: true,
    nullable: true,
    default: null,
  },
});

config.load({
  context: { baseDir: import.meta.dirname },
  files: ['app.json'],
});

console.log(config.get('storageFile'));
console.log(config.get('logging'));   // { level: 'info' }
console.log(config.dump());           // apiKey is [REDACTED] when API_KEY is set
```

`load()` is synchronous, so startup code does not need `async` ceremony just to
read a configuration. It returns the config, so `defineConfig(...).load(...)` is
a one-liner when that is all that is needed.

If a value or a file is wrong, `load()` throws one `ConfigValidationError` that
contains every such problem, rather than stopping at the first one:

```text
Configuration validation failed (2 errors):
  - port [env:PORT]: expected a port number between 1 and 65535, received "99999"
  - logging.level [env:LOG_LEVEL]: expected one of: "error", "warn", "info", "debug", received "verbose"
```

A file that cannot be read, a required file that is missing and a circular
default stop the load at once and are not part of that report; see
[Errors](#errors).

A dynamic default that throws and command line errors are reported as invalid
entries; a missing option value names its field, and a general command line
parse failure has source `cli`.


## How Configuration is Resolved

Every field is resolved from the highest layer that supplies a value. The order,
from lowest to highest, is:

1. **Static schema defaults** — a literal `default`.
2. **Dynamic schema defaults** — a `default` function, evaluated only when no
   higher layer supplied a value.
3. **Configuration files** — parsed in the order given to `files`; a later file
   replaces an earlier one key by key.
4. **Caller values** — the `values` object passed to `load()`.
5. **`.env` files** — parsed in the order given to `envFiles`; a later file
   replaces an earlier one.
6. **The process environment** — a real shell export or a Docker `-e` value
   beats a `.env` file, always.
7. **Command line arguments** — parsed from `argv`.
8. **Programmatic overrides** — `set()` calls made after `load()`.

Every resolved leaf records where it came from, and `source()` reports it:

```js
config.source('port');          // 'env:PORT'
config.source('storageFile');   // 'dynamic'
config.source('name');          // 'file:app.json5'
config.source('region');        // 'values'
config.source('logging.level'); // 'default'
config.source('verbose');       // 'cli:--verbose'
```

An optional field with no layer and no default reports `none`.

> ℹ️ **Info**
> The `.env` file is loaded automatically by `load()` unless `envFiles` is
> `false`. Its values are used by this config and, by default, copied into
> `process.env` so that a third-party SDK can read them. Pass
> `populateProcessEnv: false` to keep the environment unchanged. A variable that
> already exists is never overwritten.

> A key that was already in the environment before the call is never overwritten;
> see [Environment Variables and .env](#environment-variables-and-env).


## Schemas

A schema is a nested plain object. A node with a `type` is a field; any other
object is a group of fields. Dot-separated paths such as `'logging.level'` name
a field inside a group.

```js
const config = defineConfig({
  logging: {
    level: { type: 'string', default: 'info' },
    console: { type: 'boolean', default: true },
  },
});
```

The schema is validated at definition time; things like unknown types, unknown
properties (like a misspelled `defualt`), invalid field names, etc, fail
immediately.


### Field properties

| Property | Type | Description |
| --- | --- | --- |
| `type` | string | Required. A built-in or registered type name. |
| `doc` | string | Human readable description for help output and `describe()`. |
| `default` | any or function | A literal fallback, or a function that receives `{ context, get }`. |
| `required` | boolean | Whether a value must be present. See below. |
| `nullable` | boolean | Allows `null` as a value. An empty environment value becomes `null`. |
| `runtime` | boolean | The value comes only from a function `default`, normally from the load context. No `env`, `arg` or `short`. See below. |
| `env` | string or `infer` | Environment variable name for this field, or `infer` to derive it from the field path. No whitespace or `=`. See [Environment variable names](#environment-variable-names). |
| `arg` | string | Long command line option, without the leading dashes. |
| `short` | string | One-letter command line alias. Requires `arg`. |
| `sensitive` | boolean | Redacts the value on every output surface. |
| `min` / `max` | number | Bounds for a type that supports them: `string`, `number`, `integer`, `port` and `array`. |
| `values` | array | Allowed values for an `enum`. Strings and numbers only. |
| `items` | string | Element type for an `array`. Defaults to `'string'`. |
| `separator` | string | Separator for a non-JSON array in an environment variable. Defaults to `','`. It cannot be empty or contain `\`. |
| `protocols` | array | Allowed protocols for a `url`, each in the form `'https:'`. |
| `allowZero` | boolean | Allows port `0`, for an OS-assigned ephemeral port. |
| `validate` | function | Custom check. Returns `true`, or a message, or throws. |

The `env`, `arg` and `short` wiring must be unique across the whole schema or a
collion error will be reported.

A `protocols` entry is compared with `URL.protocol` as it is. Each entry must be
a lowercase scheme followed by a colon, such as `'https:'`, and an entry may
appear only once. An entry without the colon, or with an uppercase letter, is an
error when the config is defined, not on the first load.


### Dynamic defaults

When `default` is a function it runs only if no other layer supplied a value. It
receives two things:

- `context` is the object passed to `load({ context })`. This is where runtime
  facts such as the install folder or the application version belong.
- `get(path)` resolves another field and returns its final, typed value, after
  that field's own file, environment and command line overrides have been
  applied.

During a dynamic default, `.env` values are not yet copied into `process.env`.
Read them through fields and `get()` instead; see
[Environment Variables and .env](#environment-variables-and-env).

That is what makes the derived paths cascade:

```js
defineConfig({
  configDir: {
    type: 'string',
    env: 'APP_CONFIG_DIR',
    arg: 'config-dir',
    default: () => getOsConfigDir('my-app'),
  },
  storageFile: {
    type: 'string',
    default: ({ get }) => resolve(get('configDir'), 'storage.json'),
  },
});
```

If someone passes `--config-dir /srv/app`, `storageFile` becomes
`/srv/app/storage.json` without any extra code. A `set('configDir', ...)` after
the load recomputes every default that depends on it, and an invalid cascade is
rolled back so the config keeps the value it had.

A dynamic default that returns `undefined` counts as "no value". If the field
is implicitly required, that is reported as a missing value rather than
quietly producing `undefined`. A cycle is reported with the exact chain:

```text
circular dynamic default: baseDir -> configDir -> baseDir
```

`get()` only works on a field. Reading a group, or a name that is not in the
schema, is a programming error and says so.


### Runtime fields

A runtime field is derived by the program. Its value comes from its function
default, which normally reads `context`. No other layer can supply the value.

```js
defineConfig({
  configDir: {
    type: 'string',
    runtime: true,
    default: ({ context }) => context.configDir,
  },
  storageFile: {
    type: 'string',
    default: ({ get }) => resolve(get('configDir'), 'storage.json'),
  },
});
```

`runtime` needs a function `default`, because that is where the value comes from.
It cannot be combined with `env`, `arg` or `short`; the schema fails at
definition time. A configuration file that holds a value for the field fails the
load with a `runtime` error, whatever `strict` says. The environment and the
command line have no way in, since the field has no wiring for them. `set()`
refuses the field. `describe()` gives it `runtime: true`, so a helper that
writes an example file can leave it out.


### Required and nullable

A field is required when it is not `nullable` and either `required` is `true` or
it has no static `default`. A required field with no value fails validation. An
explicit `required: false` allows the value to be absent: `get()` returns
`undefined` and `dump()` omits the key.

A dynamic `default` is not a value until it runs. If the function returns
`undefined`, the field is missing, so it counts as required unless it is
nullable or sets `required: false`. `describe()` reports the same rule.

A nullable field is never required and needs no layer to supply a value: it
resolves to `null`, even when it is also marked `required`. `null` is a value,
and `nullable` is the permission to use it. This is deliberate: an empty
environment variable is a common way for a shell to unset something, and turning
it into `null` says that clearly. `describe()` reports `required: false` for
such a field.

```js
const config = defineConfig({
  logFile: { type: 'string', env: 'LOG_FILE', nullable: true },
});
```

An empty `LOG_FILE` gives `null`; an absent `LOG_FILE` with no default also
gives `null`, because the field is nullable.


## Types

The library ships the following types. They are registered before any config is
created, so a schema can use them directly.

| Type | Runtime value | Notes |
| --- | --- | --- |
| `string` | `string` | `min` / `max` check the length in characters. |
| `boolean` | `boolean` | From a string, `true`/`1`/`yes`/`on`/`enabled` and `false`/`0`/`no`/`off`/`disabled` (any case). |
| `number` | `number` | Must be finite. `min` / `max` check the value. |
| `integer` | `number` | A whole number. `"3.5"` fails rather than being truncated. `min` / `max` check the value. |
| `port` | `number` | An integer from 1 to 65535, or 0 through 65535 with `allowZero`. `min` / `max` narrow that range. |
| `url` | `URL` | A native `URL` instance. Strings are parsed from any layer. |
| `duration` | `number` | Milliseconds, as an exact whole number. A string names its unit: `500ms`, `30s`, `5m`, `2h`, `3d`, and grouped forms such as `1h30m` or `3d4h`. A bare number is milliseconds. `min` / `max` are in milliseconds. `formatDuration()` writes the value back as text. |
| `ip` | `string` | An IPv4 or IPv6 address. |
| `netmask` | `string` | An IPv4 dotted quad mask, stored as one. `24` and `/24` are accepted and become `255.255.255.0`. |
| `cidr` | `{ address, prefix }` | A network, IPv4 or IPv6. `172.16.1.0/24` becomes `{ address: '172.16.1.0', prefix: 24 }`. |
| `email` | `{ address, name }` | `name` is `null` for a bare address. `Jane <jane@example.com>` fills both. |
| `enum` | `string` or `number` | A value from `values`. A numeric value can arrive as a string. |
| `array` | `Array` | `items` names the element type; `min`/`max` check the length. |
| `*` | anything | Accepts any value that is not `undefined`. |

### Coercion

Values from the environment and the command line arrive as strings, so they are
coerced according to the type. Values from a configuration file, a static
default or `set()` are type-checked strictly: a JSON file that puts `"3000"` in
an `integer` field fails, and so does a `true` written as a string.

The exceptions are the types where a string has one obvious meaning: `url`
parses a string from any layer, and `enum` accepts the string form of a number
from the environment or the command line. `duration`, `netmask`, `cidr` and
`email` also read a string from any layer, because their string form has one
meaning.

An array in an environment variable can be:

```sh
TAGS=a,b,c        # split on the separator, trimmed
TAGS=a,b,         # the last empty item is kept: ['a', 'b', '']
TAGS=,a           # the first empty item is kept: ['', 'a']
TAGS=             # an empty array
TAGS=a\,b,c       # a backslash makes the separator literal: ['a,b', 'c']
TAGS=a\\b,c       # two backslashes make one: ['a\b', 'c']
TAGS=["a","b"]    # JSON5: elements keep their JSON types
NUMS=[1,2,3]      # items: 'integer' gives [1, 2, 3]
```

Each item is trimmed. Empty items are kept, including at the start and end. A
value that is empty or only spaces gives an empty array. A backslash before the
separator puts the separator in the item; two backslashes give one backslash. A
backslash before any other character stays as it is, and so does one at the end.
The separator cannot be empty or contain a backslash.

The escapes apply after `.env` parsing. Node's parser handles `.env` quoting
first: it removes the quotes and turns `\n` inside a double-quoted value into a
newline. It keeps `\\` as two backslashes, so they are still two when the list
is split. Thus `TAGS="a\,b,c"` and `TAGS=a\,b,c` give the same text to the array
layer, so both give `['a,b', 'c']`.

On the command line the same field is built from repetition:

```sh
--tag a --tag b   # ['a', 'b']
--tag 'a\,b'      # ['a\,b']
```

A CLI option is already one item. It is not split or unescaped.

Each element is checked against `items`. A bad element names its position and
shows the element: `at index 1: expected an integer, received "x"`. An item type
is applied without field options, so `items: 'enum'` is rejected; an enum needs
its own `values`. Use a custom item type for anything richer.

A value that starts with `[` is JSON5. Its elements keep their JSON types and
are checked against `items` without text coercion. So `TAGS=[1,2,3]` fails for
string items (`at index 0: expected a string, received 1`); write
`TAGS=["1","2","3"]` or the plain list `TAGS=1,2,3` instead. For
`items: 'integer'`, `TAGS=[1,2,3]` gives `[1, 2, 3]`. Values from files,
defaults, `set()` and the `values` layer keep their real types and are not
split or coerced from text.

### Durations, networks and email

A duration string needs a unit on every part. `"30"` fails; write `"30s"`. The
stored value is a whole number of milliseconds, and a fractional unit is
rounded, so `"1.5h"` is `5400000`. A number is taken as milliseconds, and a
negative value fails. The bounds are milliseconds:

```js
{ type: 'duration', min: 5000, max: 600000 }  // 5 seconds to 10 minutes
```

The stored number is exact up to `Number.MAX_SAFE_INTEGER`, which is
9,007,199,254,740,991 milliseconds, or about 285,000 years. A larger value
fails, because past that point a JavaScript number cannot hold every whole
number. Values below that point are exact, so no precision is lost in the
range that a timeout or an interval can use.

To show the value, call `formatDuration()`. It is the inverse of the reader:

```js
import { formatDuration } from '@odatnurd/agordisto';

formatDuration(5400000);  // '1h30m'
formatDuration(1500);     // '1s500ms'
formatDuration(0);        // '0ms'
```

The largest unit comes first and a part with a count of zero is left out, so a
value that was written as `"90m"` is shown as `'1h30m'`. Every text that it
returns is read back as the same number of milliseconds. It throws a `TypeError`
for anything that is not a whole number of milliseconds, zero or more.

To work in seconds, divide by 1000: `config.get('timeout') / 1000`. The stored
unit is milliseconds because that is what the timers take, and because a large
value in seconds loses precision when it is divided.

An `ip` field accepts what the platform's `isIP()` accepts: an IPv4 or IPv6
address.

A `netmask` field is IPv4 only: it accepts a dotted quad, or a prefix length as
`24` or `/24`, and always stores the dotted quad form. A mask whose bits are not
a run of ones and then zeroes, such as `255.0.255.0`, is refused. IPv6 has no
dotted quad mask, so an IPv6 prefix is a plain number from 0 to 128; keep it in
an `integer` field, or use `cidr` when it belongs with an address.

A `cidr` field holds a network: an address and a prefix length. The text form is
`172.16.1.0/24`, which becomes `{ address: '172.16.1.0', prefix: 24 }`. A JSON
file can write the object form, and the prefix is a number there. IPv4 takes a
prefix up to 32 and IPv6 up to 128. The address does not have to be the network
address, so `10.0.0.5/24` is a host address with its prefix. A text without the
slash, an address that is not one, and a prefix that is too long are refused.
Use `netmask` for a mask on its own.

An `email` field accepts `user@example.com` or `Name <user@example.com>`. The
stored value is `{ address, name }`, with `name: null` for a bare address. A
quoted name such as `"Doe, Jane" <jane@example.com>` keeps the comma. The check
is practical, not the full RFC grammar: it needs one `@`, no spaces, a dot in
the domain, and no part that starts or ends with a dot.


### Custom types

`registerType()` adds a type to the global registry, and the `types` option of
`defineConfig()` adds or replaces one for a single config instance. Register
before defining a schema that uses the type.

```js
import { registerType } from '@odatnurd/agordisto';

registerType('semverRange', {
  coerce(value, { fromString }) {
    return fromString === true ? value.trim() : value;
  },
  validate(value) {
    if (typeof value !== 'string' || semver.validRange(value) === null) {
      return 'expected a valid semver range';
    }
    return true;
  },
});
```

- `coerce(value, context)` turns the incoming value into the runtime form. It
  runs for every layer. The context has `fromString`, `field` and `types` (the
  registry, so an array type can find its element type). `fromString` is `true`
  only when the value comes as text from the environment or the command line;
  values from files, defaults, `values` and `set()` arrive with their parsed
  types. Use `fromString` only for rules that apply to env or command line text.
  A type with a text form, such as `duration` or a byte size, should parse a
  string from every layer. Returning the value unchanged is fine.
- `validate(value, context)` returns `true`, or a message that says what rule
  was broken. It may also throw; the thrown message is used.
- Either function may be left out of the definition. A type with neither is
  pointless but legal.
- `bounds: true` lets a field of this type use `min` and `max`. The type checks
  those bounds in `validate`. Without the flag, a field that sets `min` or `max`
  is rejected while the schema is defined. Only `string`, `number`, `integer`,
  `port` and `array` set it.
- Built-in names cannot be replaced globally. Replacing them on one instance is
  allowed.

A type can name the exact value that failed. Throw an error with a `value`
property, and the report shows that value instead of the whole field value. The
array type uses this to name the element that failed.

```js
const error = new Error('expected a valid tag');
error.value = value;
throw error;
```

This contract applies to a type's `coerce` and `validate` functions. The
field-level `validate` option is separate; an error that it throws reports the
whole field value.

A custom validator message is never trusted with a sensitive value: for a
`sensitive: true` field the error says only `invalid value (value redacted)`.


## Configuration Files

Configuration files are named in `load({ files })`. A filename is resolved
against `cwd` (the process working directory by default), and a missing file is
skipped silently unless it is wrapped:

```js
config.load({
  files: [
    'app.json5',
    { path: 'local.json5', required: true },
  ],
});
```

An entry can also be a function. It receives `{ context }` and returns a filename
or a `{ path, required }` object. Use it when the name comes from a runtime
value:

```js
config.load({
  context: { baseDir: import.meta.dirname },
  files: [({ context }) => resolve(context.baseDir, 'app.json5')],
});
```

The function runs once per `load()`, before any file is read. Its `context` is
the object that a dynamic default receives, so a filename can use a runtime
value, but not a field value.

An entry can name the parser with `format`. The key is optional. Without it, the
parser for the file extension reads the file, as before. The name is matched
like an extension (`json5`, `.JSON5`), and it wins over the extension:

```js
config.load({
  files: [{ path: 'settings.conf', format: 'yaml' }],
});
```

A format that no parser handles is a `parse` error for that file, and a format
that is not a non-empty string is refused before any file is read.

A missing required file throws an error that names the file. A non-empty file
with an unknown extension is a `parse` error for that file, collected with the
other problems in one `ConfigValidationError`, because there is no way to guess
how to read it.

The built-in formats are:

| Extension | Parser |
| --- | --- |
| `.json` | `JSON5.parse` |
| `.json5` | `JSON5.parse` |
| `.yaml` | `yaml` |
| `.yml` | `yaml` |

`.json` uses the JSON5 parser on purpose, so comments and trailing commas work
in either extension.

Files are read as UTF-8. One leading byte order mark (U+FEFF, the bytes `EF BB
BF`) is removed before parsing. A `.json5` or `.yaml` file saved with a BOM
therefore works, and a file that holds only a BOM counts as empty. A parser
never sees the mark; a U+FEFF anywhere else in the file is kept as content.

A non-empty file must contain a plain object at the top level; an empty file,
one that is only whitespace, or one that parses to `null`, is skipped. Nested
objects map to groups, and a dotted key such as `'logging.level'` names a field
directly. A value that is an object assigned to a field of type `*` stays whole
instead of being walked as configuration keys.

An unknown key is an error by default, because a typo such as `loging.level`
should not silently fall back to a default:

```js
config.load({
  files: ['app.json5'],
  strict: 'error',          // 'error' (default), 'warn' or 'ignore'
  onWarn: console.warn,     // used when strict is 'warn'
});
```


### Custom file parsers

`registerParser(extension, parse)` adds a format to the global registry, and the
`parsers` option of `defineConfig()` adds or replaces one for a single instance.
The extension is normalized, so `'toml'` and `'.TOML'` name the same parser.

The parser receives the file contents as UTF-8 text and must return a plain
object. One leading byte order mark (U+FEFF) has already been removed, so a
custom parser does not have to handle a BOM. The parser is not called for an
empty file, or one that is only whitespace: the file is skipped before the
parser runs. `smol-toml` is not a dependency of this package; install it if you
want TOML.

```js
import { registerParser } from '@odatnurd/agordisto';
import { parse } from 'smol-toml';

registerParser('toml', text => parse(text));

config.load({ files: ['app.toml'] });
```

A parser that throws an error with a `line` and a `column` needs nothing else.
`smol-toml` throws a `TomlError` with both, so a bad `app.toml` keeps the place.
The report ends with this line:

```text
  - [file:app.toml]: cannot parse file: syntax error at line 3, column 1
```

The message of that error is not shown, because the library cannot tell what it
holds. Throw `parserError()` instead to set the text of the reason. Use it in
place of the parser above. This version names the format, and takes the place
from the error that `parse()` throws:

```js
import { parserError, registerParser } from '@odatnurd/agordisto';
import { parse } from 'smol-toml';

registerParser('toml', text => {
  try {
    return parse(text);
  } catch (error) {
    throw parserError('invalid TOML', {
      line: error.line,
      column: error.column,
    });
  }
});
```

The report ends with this line:

```text
  - [file:app.toml]: cannot parse file: invalid TOML at line 3, column 1
```

The reason that is passed to `parserError()` is shown as it is, so it must not
contain text from the file. Set `parseErrors: 'detail'` in the `defineConfig()`
options to see the original message, which can hold text from the file.

A built-in format fails the same way: the report says `syntax error` and gives
the place that the parser found. A parser that wraps another library can set
`cause` on the error to keep the library's message for the detail mode.


## Environment Variables and .env

A field with an `env` name reads that variable from the effective environment.
The `.env` file is loaded automatically by `load()` unless `envFiles` is
`false`, and its values sit underneath the real environment:

```js
config.load({
  envFiles: ['.env', '.env.local'],  // later files win
  cwd: process.cwd(),
});
```

Env files are read as UTF-8. One leading byte order mark (U+FEFF, the bytes `EF
BB BF`) is removed before parsing, so the first variable works in a file saved
with a BOM.

By default the values are also copied into the target environment, which is
`process.env`, so that another library in the same process can read them. Set
`populateProcessEnv: false` to keep the environment unchanged. A bundle that
runs in a host process should do this; see [Using agordisto in a Host
Application](#using-agordisto-in-a-host-application).

The values are copied only after `load()` succeeds, so a failed load leaves the
target environment unchanged. During default evaluation and validation, the
target environment (`process.env` by default) does not hold the `.env` values
yet.

A dynamic default or validator that reads it directly sees the environment from
before the call; fields with an `env` name and `get()` still see the `.env`
values. After a successful load, other code can read the copied values.

`envFiles` takes filenames or `{ path, required }` entries, so one file can be
required while the others stay optional:

```js
config.load({
  envFiles: ['.env', { path: '.env.production', required: true }],
});
```

`loadEnv()` can also be called directly, early in startup, for code that needs
the variables before the config is built, or for a third-party SDK that reads
the environment itself:

```js
import { loadEnv } from '@odatnurd/agordisto';

loadEnv('.env');
```

It returns `{ loadedFiles, parsed }`, and updates the target environment (the
real `process.env` by default; a plain object is also accepted).

An environment key that holds `undefined` counts as not set. The field falls
through to the file or the default, the same way as when the key is missing.

```js
config.load({ env: { PORT: undefined } });   // PORT is not a value
```

The important rule is that a value that was already in the environment is not
overwritten. A shell export or a Docker `-e` value always wins over a file.

```sh
API_KEY=from-shell node app.js   # API_KEY is from-shell, whatever .env says
```

If you really do want the file to win, say so:

```js
loadEnv('.env', { override: true });
```

A missing `.env` is not an error by default; pass `required: true` when the file
is genuinely required:

```js
loadEnv('.env.production', { required: true });
```

An entry can set the flag on its own instead, which is useful when only one of
several files must exist:

```js
loadEnv([{ path: '.env.production', required: true }]);
```

An entry that has no flag of its own uses the `required` option of the call; a
flag on the entry always wins, in either direction.

Multi-file loading is merged before it is applied, and later files win.

```js
loadEnv(['.env', '.env.dev']);
```

Calling `loadEnv('.env')` and then `loadEnv('.env.dev')` also works: a value
that an earlier call loaded can be replaced by a later call. Only values that
were in the environment before the first call, or that the application changed
afterwards, stay protected.

This avoids the classic `dotenv` surprise where the first file blocks the second
one.

Other options: `cwd` (the base for relative filenames), `env` (the target
plain object, or `process.env` by default) and `expandEnv` (expand variable
references in file values; off by default).


### Environment variable names

A field reads an environment variable only when it has an `env` wiring. The name
is either written as a string, or derived from the field path with the exported
`infer` sentinel:

```js
import { defineConfig, infer } from '@odatnurd/agordisto';

const config = defineConfig(
  { envPrefix: 'MYAPP_' },
  {
    server: {
      port: { type: 'port', env: infer, default: 3000 },  // MYAPP_SERVER_PORT
    },
    api: {
      key: { type: 'string', env: 'API_KEY', sensitive: true }, // MYAPP_API_KEY
    },
    name: { type: 'string', default: 'demo' },             // no env binding
  },
);
```

The rules:

- A string `env` name is used exactly as written, including case.
- `env: infer` makes the name from the field path: each dot becomes `_`, and the
  result is uppercased. `port` becomes `PORT` and `server.port` becomes
  `SERVER_PORT`.
- Moving or renaming a field changes its inferred env name. Use an explicit
  string when the variable name must stay the same when the field moves.
- `envPrefix` adds its text to the front of every env name in the schema, both
  explicit and inferred. It is used exactly as given; no `_` is added. A field
  with no `env` stays unbound, and the prefix never creates a binding.
- Prefixing happens after inference, so with `envPrefix: 'MYAPP_'` the inferred
  `server.port` reads `MYAPP_SERVER_PORT`, and the explicit `API_KEY` reads
  `MYAPP_API_KEY`. The unprefixed names are not read.
- Two fields that end up with the same env name are an error when the config is
  defined. The error names the final prefixed variable.
- Runtime fields cannot have `env`, including `infer`.
- There is no feature switch or warning. The sentinel in the field is the
  request to infer.

The exported `infer` is `Symbol.for('@odatnurd/agordisto.inferEnvVar')`. Symbol
registry lookup returns the same symbol in every copy of the library in one
process, so a schema built with one copy works with a config built by another.
Always use the exported `infer` (or the same `Symbol.for()` key); a local
`Symbol(...)` with the same text is a different symbol and is rejected.

The final env names are used everywhere: in the environment object, in `.env`
files and in `describe()`, `source()`, load errors and reports. `loadEnv()` is
unchanged.


### Variable references

A `.env` value can refer to another variable with `${NAME}`. Expansion is off by
default, because a value can hold a dollar sign that is not a reference. Turn it
on with `expandEnv: true` on `load()` or `loadEnv()`:

```sh
# .env
SUB=api
NAME=${SUB}
HOST=${NAME}.example.com
```

```js
loadEnv('.env', { expandEnv: true });   // NAME is 'api', HOST is 'api.example.com'

config.load({ expandEnv: true });       // the same, during load()
```

When `expandEnv` is false, every value stays exactly as it is.

The syntax:

- `${NAME}` inserts the value of `NAME`.
- `${NAME:-default}` inserts `default` when `NAME` is unset or empty. This is
  the shell and `dotenv-expand` rule: a value that is `''` takes the default for
  `:-`, but a plain `${NAME}` still inserts `''`.
- The default can be empty (`${NAME:-}`) and can hold nested references and `$$`
  escapes. Braces inside a default must pair, and the closing `}` is the one
  that matches the opening `${`. So `${NAME:-${OTHER} more}` inserts the value
  of `OTHER` followed by ` more` when `NAME` is unset or empty, and
  `${NAME:-$${OTHER} more}` inserts the literal text `${OTHER} more`. Brace
  pairing in a default is always checked. The default text is scanned only when
  it is used, so other errors in an unused default do not stop the load.
- A default must use `:-`. A plain `:` (`${NAME:3000}`), `:+` (`${NAME:+alt}`)
  and the `dotenv-expand` form `${NAME-default}` are refused. The error names
  the referenced variable, the variable that holds the reference, and asks for
  `:-`. These forms fail loudly on purpose: read as a plain `:` default,
  `${NAME:-3000}` would quietly become the text `-3000`.
- A name starts with a letter or `_`, followed by letters, digits or `_`.
- `$$` writes one literal `$`, so `$${NAME}` gives the literal text `${NAME}`.
  This escape applies to file values and to a default when it is used, so
  `${NAME:-$$}` gives `$` and `${NAME:-$${OTHER}}` gives the literal text
  `${OTHER}`.
- A bare `$NAME` and a lone `$` stay as written. Only `${` starts a reference.
- A value is scanned once, from left to right. The result is not scanned again.
- Forward references work. `A=${B} in A`, `B=${C} in B` and `C=BOOBS` give `A` =
  `BOOBS in B in A`.
- Several files are merged first, so a later file wins before any expansion. A
  key in one file can refer to a key in another file.

The source of a reference is the value that will be in effect after the file is
applied to the target environment:

1. If the file defines the name and the target environment will not keep an
   external value for it, the file value is used. References in it are resolved
   too.
2. Else, if the target environment has a value for the name, that value is used
   as literal text.
3. Else the name has no value.

If the value is missing or empty and the reference has a default, the default
is used. Otherwise a missing value is an error.

A reference to the variable that holds it uses the environment and the default,
not the file value, because the file value is the text that holds the reference.
So `PORT=${PORT:-3000}` gives `3000` when `PORT` is not set or is empty, and
`PORT=${PORT}` is an error when `PORT` is unset.

Here too the external value comes first when it stays in effect and is not
empty: with `PORT=/run/app.sock` set, `PORT=${PORT:-3000}` gives
`/run/app.sock`. An empty external value is still protected: it wins over the
file value in the environment and in `load()`, so with `PORT=''` the file value
in `parsed` is `3000`, but the environment keeps `''`.

Remove `PORT`, or use `override: true` in `loadEnv()`, to apply the default. A
cycle between two variables, like `A=${B}` and `B=${A:-x}`, is still an error
even though one of the two references has a default.

The target environment is the `env` option, which is `process.env` by default. A
key that holds `undefined` counts as not set; a key that holds `''` counts as a
value. The environment does not keep an external value when the key has no
value, when `override: true` is set, or when an earlier call wrote the value and
nothing changed since. Otherwise the external value is protected and is used as
literal text. In `load()`, `override` is always `false`.

An external value is inserted as it is and is not scanned for further
references. Default text is scanned when it is used, with the same rules. Every
file value is expanded, even when the environment already has that name and the
file value will not be applied. A bad reference in such a value still fails the
call.

`loadEnv()` and `load()` can be called again with the same environment. A value
that an earlier call wrote and nothing changed since is replaceable: the new
file value is used, for the field and for any reference to it. A value that was
in the environment before the first call, or that the application changed after
we wrote it, stays protected and is used as literal text. In `load()` with
`populateProcessEnv: false`, the file values are not written to the environment,
so an external value stays effective and a reference uses it.

Expansion happens once, inside the `loadEnv()` call or the `.env` step of
`load()`. The target environment is copied when that step starts, before any
reference is resolved, so a later change to `process.env` cannot change the
result. `get()`, `set()` and `validate()` never expand anything. A new `load()`
or `loadEnv()` call makes a new copy.

Each file key is resolved once and the result is cached, so a shared dependency
is expanded once. A cycle fails with the path, as in `env reference cycle: A ->
B -> A`. A reference to the variable that holds it is not a cycle when the
environment has a value or the reference has a default. A long chain works, but
each link uses one level of the JavaScript call stack, so an extremely long
chain can fail with a stack overflow error.

A reference that cannot resolve stops the load with a plain `Error`, before
anything is written to the target environment. The message names the variables
or shows the bad reference text, and never shows a resolved value:

- `env reference 'MISSING' in 'HOST' has no value`
- `env reference cycle: A -> B -> A`
- `unclosed env reference in 'HOST'`
- `empty env reference in 'HOST'`
- `invalid env reference 'B x' in 'HOST'`
- `env reference 'B' in 'A' uses ':'; use ':-' for a default`
- `env reference 'B' in 'A' uses ':+'; use ':-' for a default`
- `env reference 'B' in 'A' uses '-'; use ':-' for a default`

`loadEnv()` returns the expanded values in `parsed` and writes those values to
the target environment.


## Command Line Arguments

A field with an `arg` name becomes a command line option. `short` adds a
single-letter alias.

```js
defineConfig({
  port: { type: 'port', arg: 'port', short: 'p', default: 3000 },
  log: { type: 'boolean', arg: 'log', default: true },
  tags: { type: 'array', items: 'string', arg: 'tag', default: [] },
});
```

```sh
node app.js --port 8080
node app.js --port=8080
node app.js -p 8080
node app.js --no-log            # false
node app.js --tag a --tag b     # ['a', 'b']
```

Arguments are parsed with `util.parseArgs()`, with `strict: false` and
positionals allowed. Unknown flags and positional arguments belong to the host
application, so the config loader leaves them alone. Only fields with an `arg`
are ever read from the command line.

A string option that is given without a value (`--port` at the end of the
command line) is reported as an invalid value for that field rather than being
sent to the type system as the boolean `true`.


## Using agordisto in a Host Application

A bundle, plugin or other package can load its own configuration while it runs
inside a host application. Such a package shares the host process. It should
name the layers that it owns instead of taking every default:

```js
config.load({
  files: ['bundle.json5'],
  cwd: import.meta.dirname,
  envFiles: false,   // do not read the host .env
  parseCli: false,   // do not read the host command line
});
```

`childLoad()` is `load()` with the three host settings already made: no `.env`
file, nothing from the command line, and no copy into the host environment. The
package still names its own file, and any option that it gives wins:

```js
config.childLoad({
  files: ['bundle.json5'],
  cwd: import.meta.dirname,
});
```

With no options, `childLoad()` is `load()` with `envFiles: false`,
`parseCli: false` and `populateProcessEnv: false`.

For a `load()` call, each of these points needs a decision:

- `cwd` defaults to `process.cwd()`, which is the host folder. A relative file
  name in a package then reads a file in the host folder, not in the package.
  Set `cwd` to the package folder for relative names.
- `envFiles` defaults to `.env`, resolved against `cwd`. In a host process, that
  file belongs to the host, and its values become part of the package
  configuration. `load()` needs `envFiles: false` unless the package has its own
  file; then name it and set `cwd` to the package folder.
- `env` defaults to `process.env`, and every field with an `env` name takes its
  value from there. This is true even when `envFiles` is `false`: the host
  variables are still read, and so are the values that another package copied
  into the environment. Pass `env: {}` as well as `envFiles: false` to read no
  environment at all.
- `argv` defaults to the host command line. A host flag that has the same name
  as a field's `arg` sets that field. `load()` needs `parseCli: false` unless
  the package owns the command line.
- `load()` copies `.env` values into the target environment, which is
  `process.env` by default. A package shares that object with the host and with
  other packages. `load()` needs `populateProcessEnv: false` when the package
  reads its own env file and must not change the host environment. With
  `envFiles: false` there is nothing to copy. `loadEnv()` has no such switch, so
  call it only when the package means to set host variables; it writes to
  `process.env`, and does not replace a variable that was already set.
- `registerType()` and `registerParser()` are process wide. A name that is
  already registered, including a built-in name, is refused, so one package
  cannot replace a type or parser for another. Prefer the `types` and `parsers`
  options of `defineConfig()` for a name that only this package uses.

An error in `load()` is thrown to the package, so the host decides whether the
package can continue. Mark secret fields `sensitive: true`; the package config
can then be logged or shown in a page without the value.


## Secrets and Redaction

Put a secret in the environment, or in a `.env` file that is not in version
control. A configuration file that holds a secret is easy to copy into a backup,
a container image, a log or a bug report, and nothing in the file protects the
value.

The environment is the better place when the process manager sets it. A `.env`
file is also a file, so it is a good place only while it stays out of version
control and out of the image: add it to `.gitignore` and provide it at run time.
In a container, mount the file read only, read it at startup, and pass the value
in the `values` layer.

A field with `sensitive: true` shows `[REDACTED]` everywhere a value is shown.
`get()` is the only method on a config that returns the real value. The flag
does not make a value in a file safe; it only keeps the value out of a report.
Set it on every field that holds a secret.

The surfaces that redact a sensitive value:

| Surface | Result |
| --- | --- |
| `dump()` | `'[REDACTED]'` in place of the whole value |
| `dump({ includeSource: true })` | `{ value: '[REDACTED]', source: 'env:API_KEY' }` |
| `dump({ includeDocs: true })` | `{ value: '[REDACTED]', doc: null }` |
| `toJSON()` | The redacted object |
| `JSON.stringify(config)` | The redacted object, also when the config is nested in another object |
| `toString()` / `String(config)` | Pretty printed redacted JSON |
| `console.log(config)` / `util.inspect()` | The redacted object, even with `showHidden: true` |
| `describe()` / `default(path)` / `sampleConfig()` | The redaction text in place of a sensitive field's static default |
| `ConfigValidationError` | `invalid value (value redacted)` |
| A missing required sensitive value | `required value is missing` |

An error for a sensitive field replaces the rule's message as well as the value,
so a custom validator or a custom type cannot leak a secret.

The surfaces that show the real value are `get(path)` for one field, `get()` for
the whole config, and `get('group')` for a group. This is the path to an object
that holds sensitive data:

```js
const real = config.get();           // every value, secrets included
const json = JSON.stringify(real);   // a real JSON copy
```

The config object itself gives a redacted copy, because it is a display form.
`loadEnv()` also returns the values that it parsed, and `process.env` holds them
when `populateProcessEnv` copied the file.

Everything else is a name, not a value. `source()` gives `env:API_KEY`, a
warning gives the key that was not understood, and `has()` gives a yes or no. A
field without `sensitive: true` is shown everywhere, and its error message names
the value, as in `received "99999"`.

`null` and `''` stay as they are, because there is nothing secret in them. `0`,
`false`, a URL, an array and an object are real values, so a sensitive field
replaces any of them as a whole.

A parse error never shows text from the file. The report names the file and adds
the line and column when the parser knows them, as in `cannot parse file: syntax
error at line 1, column 9`. Field redaction cannot help here, because the error
belongs to the file and not to a field. A parser that throws `parserError()`
must keep file text out of the reason, because that reason is shown as it is;
see [Custom file parsers](#custom-file-parsers).

`parseErrors: 'detail'` in the `defineConfig()` options shows the raw message
from the parser, for debugging. That text can hold the line that failed, so do
not use it where a secret may be in a file.

Raw text is shown unchanged, so a built-in message keeps its own position form.
A `parserError()` reason without a `cause` still gets the `at line ..., column
...` suffix.

`[REDACTED]` is the default text.
`defineConfig({ redactionText: '***' }, schema)` changes it, and an empty text
is refused. The flag is set on a field; there is no group flag.

`dump()` takes two options for diagnostics and generated help:

```js
config.dump();                              // { port: 3000, apiKey: '[REDACTED]' }
config.dump({ includeSource: true });       // { port: { value: 3000, source: 'default' }, ... }
config.dump({ includeDocs: true });         // { port: { value: 3000, doc: 'the port' }, ... }
config.dump({ includeSource: true, includeDocs: true });
```

A field with no value is left out of the result, with or without an annotation.

URLs are serialized to their string form in a dump, including URLs inside an
array or a `*` object, so the result is always safe for JSON output.


## Errors

`ConfigValidationError` carries every field and file problem that was found:

- `error.errors` is a frozen array of `{ path, source, message, code }`.
- `error.message` is the multi-line report shown earlier.
- `code` is one of `missing`, `invalid`, `unknown`, `runtime` or `parse`.

Every record in `error.message` takes one line. Runs of whitespace in a path, a
source and a message are replaced with one space in that report. The records in
`error.errors` keep their original text, so a parser detail message or a custom
validator message can still contain line breaks there.

A `parse` error has an empty path and names the file in `source`; a file whose
extension has no parser is reported the same way. A parse error never contains
text from the file: the reason from `parserError()` is shown, and any other
message is replaced with `syntax error` unless `parseErrors: 'detail'` is set. A
command line failure that belongs to no field has an empty path and source
`cli`.

An `unknown` error names the file and the key that does not exist. A `runtime`
error names a file or the values object that tries to set a field the program
derives from its context. A value that resolves into a sensitive field is never
shown.

A `.env` reference that cannot resolve also stops the load at once and is not
part of this report; see [Variable references](#variable-references).

```js
import { ConfigValidationError } from '@odatnurd/agordisto';

try {
  config.load({ files: ['app.json5'] });
} catch (error) {
  if (error instanceof ConfigValidationError) {
    for (const entry of error.errors) {
      console.error(entry.path, entry.code, entry.message);
    }
  }
}
```


## Public API

The supported surface of the package is:

```js
import {
  defineConfig,
  infer,
  loadEnv,
  getOsConfigDir,
  formatDuration,
  registerType,
  registerParser,
  ConfigValidationError,
  parserError,
} from '@odatnurd/agordisto';
```

Nothing else is exported. The internal modules are not part of the promise and
may change between releases.

---

```javascript
export function defineConfig(schema) {}
export function defineConfig(options, schema) {}
```

Create a `Config` instance. No filesystem or environment work is done here. With
one argument, that argument is the schema. With two arguments, the options
object comes first and the schema second, so options stay visible at the top of
a long schema: `defineConfig({ envPrefix: 'MYAPP_' }, schema)`. In 0.2.0 the
options object moved before the schema in the two-argument form; the
one-argument form is unchanged.

Options:

- `envPrefix` — text added to the front of every env name in the schema, as
  given. It must be a non-empty string without whitespace or `=`. See
  [Environment variable names](#environment-variable-names).
- `types` — extra or replacement types for this instance, keyed by name.
- `parsers` — extra or replacement parsers for this instance, keyed by
  extension.
- `redactionText` — the text used for a redacted value. Defaults to
  `'[REDACTED]'`.
- `parseErrors` — `'safe'` or `'detail'`. The default `'safe'` reports a parse
  error with the position only. `'detail'` adds the parser's own message, which
  can contain text from the file.

---

```javascript
export const infer = Symbol.for('@odatnurd/agordisto.inferEnvVar');
```

Use `env: infer` on a field to derive its environment variable name from the
field path. The symbol is shared through the global symbol registry, so separate
copies of the library agree on it. See [Environment variable
names](#environment-variable-names).

---

```javascript
export function loadEnv(files = '.env', options = {}) {}
```

Load one or more `.env` files into the target environment and return `{
loadedFiles, parsed }`. Options are `override`, `required`, `cwd`, `env` and
`expandEnv`.

A file may also be given as `{ path, required }`; the flag on the entry wins
over the option. With `expandEnv: true`, `${NAME}` and `${NAME:-default}`
references in the file values are expanded before the values are returned and
applied; see [Variable references](#variable-references).

---

```javascript
export function getOsConfigDir(appName, options = {}) {}
```

Return the OS-standard configuration folder for `appName` without touching the
filesystem:

- linux: `$XDG_CONFIG_HOME/<appName>`, or `~/.config/<appName>` when the
  variable is unset or not an absolute path.
- win32: `%APPDATA%\<appName>`, or `~\AppData\Roaming\<appName>` when the
  variable is unset or not an absolute path.
- darwin: `~/Library/Application Support/<appName>`.

The optional `platform`, `env` and `home` members override the running platform,
the process environment and the home folder. This is mainly a test seam; the
defaults are what you want in an application. An unsupported platform is an
error rather than a made-up path, and an unknown option is refused.

The optional `envVar` member names a variable that chooses the folder outright:

```js
getOsConfigDir('my-app', { envVar: 'MY_APP_CONFIG_DIR' });
```

When that variable holds an absolute path, the function returns it and does not
append `appName`: the variable holds the full folder, not a base folder. This
wins over `XDG_CONFIG_HOME` and `APPDATA`.

A value that is missing, empty or relative is ignored, just like a relative
`XDG_CONFIG_HOME`, and the OS default is used instead.

On Windows the value must be a drive path (`C:\...`), a UNC path
(`\\server\share\...`) or an extended-length path; a rooted path such as `\cfg`
has no drive of its own, so it is ignored.

No file or folder is read or created; the code that uses the path decides
whether to create the folder.

---

```javascript
export function formatDuration(milliseconds) {}
```

Turn a stored duration back into text such as `'1h30m'`. The argument is a whole
number of milliseconds, zero or more, and any other value throws a `TypeError`.
See [Durations, networks and email](#durations-networks-and-email).

---

```javascript
export function registerType(name, definition) {}
```

Register a type globally. See [Custom types](#custom-types).

---

```javascript
export function registerParser(extension, parse) {}
```

Register a file parser globally. See [Custom file
parsers](#custom-file-parsers).

---

```javascript
export function parserError(message, position = {}) {}
```

Build the error that a file parser throws. `message` is a short reason and must
not contain text from the file. `position` takes `line` and `column`, both
optional and counted from 1. The report puts them after the reason, as in
`cannot parse file: a key is repeated at line 3, column 8`. See
[Custom file parsers](#custom-file-parsers).

---

```javascript
export class ConfigValidationError extends Error {}
```

The aggregated error described in [Errors](#errors).

---

### Config methods

| Method | Behavior |
| --- | --- |
| `load(options?)` | Resolve every layer, coerce, validate and return the config. |
| `childLoad(options?)` | `load()` with the host layers off: no `.env`, no command line, no environment copy. |
| `get(path?)` | A typed value, a group object, or the whole configuration. The result holds the real values, secrets included. |
| `has(path)` | `true` when the path names a field or a group in the schema. |
| `source(path)` | The provenance of a field: `default`, `dynamic`, `set`, `values`, `env:VAR`, `file:name`, `cli:--flag`, or `none` when an optional field has no layer or default. |
| `default(path)` | The static default from the schema, or the redaction text for a sensitive field; `undefined` when there is none. Works before `load()`. |
| `sampleConfig()` | A nested plain object of static schema defaults. Skips dynamic defaults, runtime fields and fields with no default; redacts sensitive defaults. Works before `load()`. |
| `set(path, value)` | Override a field after the load, then resolve the dependent defaults again. A runtime field is refused. |
| `validate()` | Check the values that are currently resolved, including in-place changes. |
| `dump(options?)` | A redacted plain object; optionally annotated with sources and docs. |
| `toJSON()` | The same object as `dump()`, so `JSON.stringify` is safe. |
| `toString()` | Pretty printed JSON of `dump()`. |
| `describe()` | Schema metadata for every field, in schema order. |

`load()` options:

| Option | Default | Description |
| --- | --- | --- |
| `context` | `{}` | Runtime values for dynamic defaults. |
| `cwd` | `process.cwd()` | Base for relative file and `.env` names. |
| `files` | `[]` | Configuration files, `{ path, required, format }` entries, or functions that return either. |
| `values` | `{}` | A plain object of values. It sits above the files and below the environment. |
| `envFiles` | `'.env'` | `.env` files, or `{ path, required }` entries; `false` turns this off. |
| `populateProcessEnv` | `true` | Copy `.env` values into the target environment after a successful load. Set to `false` to leave it unchanged. |
| `env` | `process.env` | The target environment: a plain object or `process.env`. |
| `expandEnv` | `false` | Expand `${NAME}` and `${NAME:-default}` references in `.env` values. See [Variable references](#variable-references). |
| `argv` | `process.argv.slice(2)` | The arguments to parse. |
| `parseCli` | `true` | Set to `false` to ignore the command line. |
| `strict` | `'error'` | Unknown keys in a file: `error`, `warn` or `ignore`. |
| `onWarn` | `console.warn` | Called for a warning when `strict` is `warn`. |

`describe()` returns one entry per field:

```js
{
  path: 'logging.level',
  type: 'enum',
  doc: 'Server logging level',
  env: 'LOG_LEVEL',
  arg: 'log-level',
  short: null,
  required: false,
  nullable: false,
  sensitive: false,
  default: 'info',
  dynamic: false,
  runtime: false,
  values: ['error', 'warn', 'info', 'debug'],
}
```

Use it to generate `--help` output, or use `sampleConfig()` for a starter
configuration object. A dynamic default has `dynamic: true` and `default: null`;
the function itself is not exposed. A runtime field has `runtime: true`, and
every other field has `runtime: false`.

A field with a dynamic default reports `required` from the same rule that
`load()` uses, because the default may produce nothing.

`default(path)` returns the static default from the schema. It works before
`load()`, because it reads the schema and nothing else. A dynamic default is a
function, so there is no value to return and the result is `undefined`; use
`get()` after `load()` for what the function produced.

A sensitive field gives the redaction text for a default that has a value, which
is what `describe()` shows; `''` and `null` stay as they are. Arrays, plain
objects, dates, maps, sets and URLs in the result are copies, so changing them
does not change the schema. Other objects, such as a regular expression, a
`Buffer`, a typed array or a class instance, come back as the same object; treat
them as read-only.

`sampleConfig()` returns a nested plain object that holds the static defaults
from the schema. It works before `load()`, because it reads the schema and
nothing else. A dynamic default, a runtime field, and a field with no default
are left out.

A group with no included fields is left out too. A sensitive default uses the
redaction text, exactly as `describe()` and `default(path)` show it. Each value
is copied under the same rule as `default(path)`, and a URL default is a string,
as in `describe()`.

```js
config.sampleConfig(); // { server: { port: 3000 }, apiKey: '[REDACTED]' }
```

Loaded values and `set()` overrides do not change the sample; it always comes
from the schema defaults.

`set()` validates immediately and throws a `ConfigValidationError` if the value
is wrong. If the change breaks a dynamic default that depends on the field, the
override is rolled back and the error is thrown with the state unchanged. That
is safer than leaving a half-resolved config behind.

As a special case, `set(path, undefined)` removes the override; the field falls
back to the value from the loaded layers. `undefined` is not a value, so this is
the way to undo a programmatic override.

A runtime field cannot be set at all; `set()` throws, even for `undefined`.

`get()` returns the stored value and does not copy it. A change to a returned
object or array changes the configuration, and `validate()` checks the values as
they are at that moment.

The result holds the real values, secrets included. That is the object to use
for data, and for a JSON copy, while the config object itself is a display form
that is safe to log. See [Secrets and Redaction](#secrets-and-redaction).

`set()` shallow-copies an array and clones a `URL`, but a field of type `*`
keeps the value that you give it. Copy a value yourself if you will change it
later.
