import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import { ConfigValidationError, defineConfig, infer, loadEnv } from '../lib/index.js';
import { caught } from './aegis_setup.js';
import { isolatedOptions, removeDir, tempDir, writeFile } from './helpers.js';


/******************************************************************************/


export const name = 'Environment Files';


const dir = tempDir('env');

writeFile(dir, '.env', 'VALUE=from-dotenv\nSHARED=base\nEMPTY=\n');
writeFile(dir, '.env.dev', 'VALUE=from-dev\nSHARED=dev\n');
writeFile(dir, 'required.env', 'REQUIRED=yes\n');
writeFile(dir, 'probe.env', 'AGORDISTO_TEST_PROBE=from-file\n');
writeFile(dir, 'bom.env', '\uFEFFBOM_KEY=from-bom\nNEXT=ok\n');
writeFile(dir, 'bom-only.env', '\uFEFF');
writeFile(dir, 'mid-bom.env', 'MID=a\uFEFFb\n');
writeFile(dir, 'chain.env', 'A=${B} in A\nB=${C} in B\nC=BOOBS\n');
writeFile(dir, 'diamond.env', 'A=${B}-${C}\nB=${D}b\nC=${D}c\nD=shared\n');
writeFile(dir, 'cycle.env', 'A=${B}\nB=${A}\n');
writeFile(dir, 'self-cycle.env', 'A=${A}\n');
writeFile(dir, 'self-default.env', 'PORT=${PORT:-3000}\n');
writeFile(dir, 'self-default-chain.env', 'HOST=local:${PORT}\nPORT=${PORT:-3000}\n');
writeFile(dir, 'cycle-default.env', 'A=${B}\nB=${A:-x}\n');
writeFile(dir, 'cycle-nested.env', 'A=${N:-${B}}\nB=${A}\n');
writeFile(dir, 'missing.env', 'GOOD=value\nBAD=${MISSING}\n');
writeFile(dir, 'external.env', 'A=${B}\nB=${C}\nC=file\n');
writeFile(dir, 'literal-external.env', 'C=file\nFROM_EXT=${EXT}\n');
writeFile(dir, 'external-only.env', 'FROM_EXT=${ONLY_SHELL}\n');
writeFile(dir, 'path.env', 'PATH=${PATH}:/local\n');
writeFile(dir, 'defaults.env', [
  'MISSING=${NOPE:-fallback}',
  'EMPTY=${NOPE:-}',
  'TWO=${NOPE:-a:b}',
  'CASH=${NOPE:-$5}',
  'CASH_DEFAULT=${NOPE:-$$}',
  'NESTED=${NOPE:-${PRESENT}}',
  'NESTED_TEXT=${NOPE:-${PRESENT} more}',
  'UNUSED_NESTED=${PRESENT:-${MISSING}}',
  'ESCAPED_NESTED=${NOPE:-$${PRESENT}}',
  'ESCAPED_NESTED_TAIL=${NOPE:-$${PRESENT} more}',
  'FROM_FILE=${PRESENT:-fallback}',
  'PRESENT=file-value',
  'EMPTY=',
  'EMPTY_FILE_REF=${EMPTY}',
  'EMPTY_FILE_USED=${EMPTY:-fallback}',
  'EMPTY_EXT_REF=${EMPTY_EXT}',
  'EMPTY_EXT_USED=${EMPTY_EXT:-fallback}',
  'EMPTY_EXPANDED=${NOPE:-}',
  'FROM_EMPTY_EXPANDED=${EMPTY_EXPANDED:-fallback}',
  'NEGATIVE=${NOPE:-3000}',
  'DASH=${NOPE:--5}',
  '',
].join('\n'));
writeFile(dir, 'escapes.env', [
  'C=BOOBS',
  'DOUBLE=$${C}',
  'TRIPLE=$$${C}',
  'BARE=$C',
  'LONE=price $',
  'CASH=$$$',
  'MIX=$${C} and ${C}',
  '',
].join('\n'));
writeFile(dir, 'bad-unclosed.env', 'A=${B\n');
writeFile(dir, 'bad-empty.env', 'A=${}\n');
writeFile(dir, 'bad-name.env', 'A=${1B}\n');
writeFile(dir, 'bad-space.env', 'A=${ B }\n');
writeFile(dir, 'bad-tail.env', 'A=${B }\n');
writeFile(dir, 'bad-tail-text.env', 'A=${B x}\n');
writeFile(dir, 'unused-bad-brace.env', 'B=ok\nA=${B:-{x}\n');
writeFile(dir, 'bad-colon.env', 'A=${B:value}\n');
writeFile(dir, 'bad-plus.env', 'A=${B:+alt}\n');
writeFile(dir, 'bad-dash.env', 'A=${B-default}\n');
writeFile(dir, 'bad-nested.env', 'A=${NOPE:-${MISSING}}\n');
writeFile(dir, 'bad-nested-unclosed.env', 'A=${NOPE:-${B}\n');
writeFile(dir, 'expand-base.env', 'A=${B}\nB=base\n');
writeFile(dir, 'expand-dev.env', 'B=dev\n');
writeFile(dir, 'expand-config.env', 'NAME=${SUB}\nSUB=api\nHOST=${NAME}.example.com\n');
writeFile(dir, 'one.env', 'B=old\n');
writeFile(dir, 'one-a.env', 'A=old\n');
writeFile(dir, 'two.env', 'A=${B}\nB=new\n');
writeFile(dir, 'literal.json5', "{ value: '${HOST}' }");
writeFile(dir, 'naming.env', [
  'SERVER_PORT=9999',
  'APP_SERVER_PORT=4123',
  'HOST=unprefixed-host',
  'APP_HOST=from-dotenv-host',
  'LOGGING_LEVEL=debug',
  'APP_LOGGING_LEVEL=warn',
  'APP_NAME=ignored-name',
  '',
].join('\n'));

const longChain = Array.from({ length: 31 }, (_, index) =>
  index === 0 ? 'L0=end' : `L${index}=` + '${L' + (index - 1) + '}');

writeFile(dir, 'long-chain.env', `${longChain.join('\n')}\n`);


const schema = {
  value: { type: 'string', env: 'VALUE', default: 'default' },
  shared: { type: 'string', env: 'SHARED', default: 'default' },
  empty: { type: 'string', env: 'EMPTY', default: 'unset' },
  nullable: { type: 'integer', env: 'EMPTY_VAR', nullable: true, default: 1 },
};


const load = (options = {}) => defineConfig(schema).load({
  cwd: dir,
  env: {},
  argv: [],
  ...options,
});


/******************************************************************************/


/* loadEnv reads a file and returns what it found. */
aegis.test`Load Env`(() => {
  const env = {};
  const result = loadEnv('.env', { cwd: dir, env });

  // The parsed map holds the file values.
  $.check`the parsed values are returned`(
    $.eq(result.parsed.VALUE, 'from-dotenv'),
    $.eq(result.parsed.EMPTY, ''),
    $.eq(Object.hasOwn(result.parsed, 'MISSING'), false)
  );

  // The full path of each file is listed.
  $.check`the loaded files are reported`(
    $.deepEquals(result.loadedFiles, [path.join(dir, '.env')])
  );

  // The values land in the env object that was given.
  $.check`the values are written into the target`(
    $.eq(env.VALUE, 'from-dotenv'),
    $.eq(env.SHARED, 'base')
  );

  // No name means .env.
  $.check`the default filename is .env`(
    $.eq(loadEnv(undefined, { cwd: dir, env: {} }).parsed.VALUE, 'from-dotenv')
  );
});


/******************************************************************************/


/* Which value wins when a name exists in more than one place. */
aegis.test`Precedence`(() => {
  const env = { SHARED: 'shell' };
  loadEnv('.env', { cwd: dir, env });

  // A value already in the env object is kept.
  $.check`an existing value is not overwritten`(
    $.eq(env.SHARED, 'shell'),
    $.eq(env.VALUE, 'from-dotenv')
  );

  const overridden = { SHARED: 'shell' };
  loadEnv('.env', { cwd: dir, env: overridden, override: true });

  // override: true writes over it.
  $.check`override replaces an existing value`(
    $.eq(overridden.SHARED, 'base')
  );

  const merged = {};
  loadEnv(['.env', '.env.dev'], { cwd: dir, env: merged });

  // In one call the last file wins.
  $.check`later files win in one call`(
    $.eq(merged.VALUE, 'from-dev'),
    $.eq(merged.SHARED, 'dev'),
    $.eq(merged.EMPTY, '')
  );

  const sequential = {};
  loadEnv('.env', { cwd: dir, env: sequential });
  loadEnv('.env.dev', { cwd: dir, env: sequential });

  // A second call replaces a value that the first call set.
  $.check`a later call can replace what an earlier call loaded`(
    $.eq(sequential.VALUE, 'from-dev'),
    $.eq(sequential.SHARED, 'dev')
  );

  const protectedEnv = { SHARED: 'shell' };
  loadEnv('.env', { cwd: dir, env: protectedEnv });
  loadEnv('.env.dev', { cwd: dir, env: protectedEnv });

  // A real value is kept across both calls.
  $.check`a real environment value stays protected across calls`(
    $.eq(protectedEnv.SHARED, 'shell')
  );
});


/******************************************************************************/


/* A file that is missing, and the effect of the required flag. */
aegis.test`Missing and Required`(() => {
  const missing = loadEnv('not-there.env', { cwd: dir, env: {} });

  // A missing file gives an empty result.
  $.check`a missing file is skipped`(
    $.deepEquals(missing.loadedFiles, []),
    $.deepEquals(missing.parsed, {})
  );

  // required: true turns a missing file into an error.
  $.check`a required file is an error`(
    $.throwsMessage(
      () => loadEnv('not-there.env', { cwd: dir, env: {}, required: true }),
      'cannot read required env file: not-there.env'
    )
  );

  // The flag does not change a file that exists.
  $.check`a required file that exists is loaded`(
    $.eq(loadEnv('required.env', { cwd: dir, env: {}, required: true }).parsed.REQUIRED, 'yes')
  );

  // An entry can carry its own flag, with or without a list around it.
  $.check`an entry can require just one file`(
    $.throwsMessage(
      () => loadEnv([{ path: 'not-there.env', required: true }], { cwd: dir, env: {} }),
      'cannot read required env file: not-there.env'
    ),
    $.throwsMessage(
      () => loadEnv({ path: 'not-there.env', required: true }, { cwd: dir, env: {} }),
      'cannot read required env file: not-there.env'
    ),
    $.eq(loadEnv([{ path: 'required.env' }], { cwd: dir, env: {} }).parsed.REQUIRED, 'yes')
  );

  // An entry without a flag of its own uses the option.
  $.check`the required option covers an entry`(
    $.throwsMessage(
      () => loadEnv([{ path: 'not-there.env' }], { cwd: dir, env: {}, required: true }),
      'cannot read required env file: not-there.env'
    )
  );

  // An entry flag wins over the option, in both directions.
  $.check`an entry flag overrides the required option`(
    $.deepEquals(
      loadEnv([{ path: 'not-there.env', required: false }], {
        cwd: dir,
        env: {},
        required: true,
      }).loadedFiles,
      []
    )
  );
});


/******************************************************************************/


/* The arguments of loadEnv. */
aegis.test`Options`(() => {
  // Each bad option is named.
  $.check`bad options are refused`(
    $.throwsMessage(
      () => loadEnv('.env', new Map([['cwd', dir]])),
      'env options must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', new Set(['x'])),
      'env options must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', new (class Options { constructor() { this.cwd = dir; } })()),
      'env options must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: {}, override: 'yes' }),
      'override must be a boolean'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: null }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: new Map([['A', 'x']]) }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: new Set(['A']) }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: new Date() }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: new (class Env { constructor() { this.A = 'x'; } })() }),
      'env must be an object'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: 3, env: {} }),
      'cwd must be a non-empty string'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: {}, required: 'yes' }),
      'required must be a boolean'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: {}, expandEnv: 'yes' }),
      'expandEnv must be a boolean'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: {}, overide: true }),
      "unknown env option 'overide'"
    )
  );

  // The BOM-only file is empty after parsing, so process.env stays unchanged.
  $.check`valid environments are accepted`(
    $.deepEquals(loadEnv('bom-only.env', { cwd: dir, env: Object.create(null) }).parsed, {}),
    $.deepEquals(loadEnv('bom-only.env', { cwd: dir, env: process.env }).parsed, {})
  );

  // A null-prototype options object is accepted.
  $.check`a null-prototype options object is accepted`(
    $.deepEquals(
      loadEnv('bom-only.env', Object.assign(Object.create(null), { cwd: dir, env: {} })).parsed,
      {}
    )
  );

  // An empty list, a non-entry and a bad flag all fail.
  $.check`the file list must be usable`(
    $.throwsMessage(
      () => loadEnv([], { cwd: dir, env: {} }),
      'at least one env filename is required'
    ),
    $.throwsMessage(
      () => loadEnv([''], { cwd: dir, env: {} }),
      'env files must contain filenames or objects with a path'
    ),
    $.throwsMessage(
      () => loadEnv(['.env', 3], { cwd: dir, env: {} }),
      'env files must contain filenames or objects with a path'
    ),
    $.throwsMessage(
      () => loadEnv([{}], { cwd: dir, env: {} }),
      'env files must contain filenames or objects with a path'
    ),
    $.throwsMessage(
      () => loadEnv([{ path: '.env', required: 'yes' }], { cwd: dir, env: {} }),
      "the required flag for '.env' must be a boolean"
    )
  );
});


/******************************************************************************/


/* How defineConfig().load() uses the env files. */
aegis.test`Config Integration`(() => {
  const layered = load({ envFiles: ['.env', '.env.dev'] });

  // The config sees the merged file values.
  $.check`the config reads the merged files`(
    $.eq(layered.get('value'), 'from-dev'),
    $.eq(layered.get('shared'), 'dev'),
    $.eq(layered.source('value'), 'env:VALUE')
  );

  const shell = load({ envFiles: '.env', env: { VALUE: 'shell' } });

  // The real environment wins over the file.
  $.check`a real environment value beats a file`(
    $.eq(shell.get('value'), 'shell'),
    $.eq(shell.source('value'), 'env:VALUE')
  );

  const populated = {};
  const withPopulate = load({ envFiles: '.env', env: populated });

  // By default the file values are copied into the environment.
  $.check`the files are mirrored into the environment by default`(
    $.eq(populated.VALUE, 'from-dotenv'),
    $.eq(withPopulate.get('value'), 'from-dotenv')
  );

  const quiet = {};
  const withoutPopulate = load({
    envFiles: '.env',
    env: quiet,
    populateProcessEnv: false,
  });

  // populateProcessEnv: false leaves the environment alone.
  $.check`mirroring can be turned off for one load`(
    $.eq(Object.hasOwn(quiet, 'VALUE'), false),
    $.eq(withoutPopulate.get('value'), 'from-dotenv')
  );

  // A load with no options reads .env.
  $.check`the default is to read .env`(
    $.eq(load().get('value'), 'from-dotenv')
  );

  // envFiles: false skips the file.
  $.check`the default can be disabled`(
    $.eq(load({ envFiles: false }).get('value'), 'default')
  );

  // One name can be given instead of a list.
  $.check`a single file can be chosen`(
    $.eq(load({ envFiles: '.env.dev' }).get('value'), 'from-dev')
  );

  // A missing file does not stop the load.
  $.check`a missing env file falls back to the other layers`(
    $.eq(load({ envFiles: 'not-there.env' }).get('value'), 'default')
  );

  // An entry can be required, so load() fails before anything resolves.
  $.check`load() accepts a required entry`(
    $.eq(load({ envFiles: [{ path: '.env', required: true }] }).get('value'), 'from-dotenv'),
    $.throwsMessage(
      () => load({ envFiles: [{ path: 'not-there.env', required: true }] }),
      'cannot read required env file: not-there.env'
    )
  );
});


/******************************************************************************/


/* A failed load() must not copy .env values into the target environment. */
aegis.test`Failed Load Environment`(() => {
  const validationEnv = { KEEP: 'yes' };
  const validationConfig = defineConfig({
    value: { type: 'string', env: 'VALUE' },
    missing: { type: 'string', env: 'MISSING', required: true },
  });
  const validationFailure = caught(() => validationConfig.load({
    cwd: dir,
    env: validationEnv,
    argv: [],
  }));

  $.check`a failed validation load leaves the environment unchanged`(
    $.instanceof(validationFailure, ConfigValidationError),
    $.eq(validationFailure.errors[0].path, 'missing'),
    $.deepEquals(validationEnv, { KEEP: 'yes' }),
    $.throwsMessage(
      () => validationConfig.get('value'),
      'configuration has not been loaded; call load() first'
    )
  );

  const cycleEnv = {};
  const cycle = caught(() => defineConfig({
    a: { type: 'string', default: ({ get }) => get('b') },
    b: { type: 'string', default: ({ get }) => get('a') },
  }).load({ cwd: dir, env: cycleEnv, argv: [] }));

  $.check`a cyclic load leaves the environment unchanged`(
    $.eq(cycle.message, 'circular dynamic default: a -> b -> a'),
    $.deepEquals(cycleEnv, {})
  );

  const retryEnv = {};
  const retryConfig = defineConfig({
    value: { type: 'string', env: 'VALUE' },
    required: { type: 'string', env: 'REQUIRED', required: true },
  });
  const retryFailure = caught(() => retryConfig.load({
    cwd: dir,
    env: retryEnv,
    argv: [],
  }));
  retryEnv.REQUIRED = 'later';
  const retried = retryConfig.load({ cwd: dir, env: retryEnv, argv: [] });

  $.check`a successful load after a failure still copies the values`(
    $.instanceof(retryFailure, ConfigValidationError),
    $.eq(retryEnv.REQUIRED, 'later'),
    $.eq(retryEnv.VALUE, 'from-dotenv'),
    $.eq(retried.get('value'), 'from-dotenv')
  );

  const previousEnv = {};
  defineConfig({
    a: { type: 'string', env: 'A', default: 'none' },
    b: { type: 'string', env: 'B', default: 'none' },
  }).load({ cwd: dir, envFiles: 'one.env', env: previousEnv, argv: [] });
  const laterFailure = caught(() => defineConfig({
    a: { type: 'string', env: 'A' },
    b: { type: 'string', env: 'B' },
    missing: { type: 'string', env: 'MISSING', required: true },
  }).load({
    cwd: dir,
    envFiles: 'two.env',
    env: previousEnv,
    argv: [],
    expandEnv: true,
  }));

  $.check`a failed later load keeps values from an earlier load`(
    $.instanceof(laterFailure, ConfigValidationError),
    $.eq(laterFailure.errors[0].path, 'missing'),
    $.deepEquals(previousEnv, { B: 'old' })
  );
});


/******************************************************************************/


/* An empty variable in a file or in the environment. */
aegis.test`Empty Values`(() => {
  // EMPTY= gives an empty string.
  $.check`an empty file value is an empty string`(
    $.eq(load().get('empty'), '')
  );

  // An empty variable gives null for a nullable field.
  $.check`a nullable field turns an empty value into null`(
    $.eq(load({ envFiles: false, env: { EMPTY_VAR: '' } }).get('nullable'), null)
  );

  // No variable means the default.
  $.check`the default is used when the variable is absent`(
    $.eq(load().get('nullable'), 1)
  );
});


/******************************************************************************/


/* An own key that holds undefined is not a value. */
aegis.test`Undefined Values`(() => {
  // The file value replaces the undefined one in the environment object.
  const env = { VALUE: undefined };
  const config = load({ envFiles: '.env', env });

  $.check`an undefined value is replaced in the environment object`(
    $.eq(env.VALUE, 'from-dotenv'),
    $.eq(config.get('value'), 'from-dotenv')
  );

  // loadEnv() applies the same rule to a custom environment object.
  const direct = { VALUE: undefined };
  loadEnv('.env', { cwd: dir, env: direct });

  $.check`loadEnv replaces an undefined value`(
    $.eq(direct.VALUE, 'from-dotenv')
  );
});


/******************************************************************************/


/* loadEnv against the real process.env. */
aegis.test`The Process Environment`(() => {
  const key = 'AGORDISTO_TEST_PROBE';
  const had = Object.hasOwn(process.env, key);
  const previous = process.env[key];

  delete process.env[key];

  try {
    loadEnv('probe.env', { cwd: dir });
    // With no env object the real environment is used.
    $.check`loadEnv writes to process.env by default`(
      $.eq(process.env[key], 'from-file')
    );

    process.env[key] = 'from-shell';
    loadEnv('probe.env', { cwd: dir });
    // A value that was already there is kept.
    $.check`a real process value is protected`(
      $.eq(process.env[key], 'from-shell')
    );

    loadEnv('probe.env', { cwd: dir, override: true });
    // override: true replaces it.
    $.check`override can replace it`(
      $.eq(process.env[key], 'from-file')
    );
  } finally {
    if (had === true) {
      process.env[key] = previous;
    } else {
      delete process.env[key];
    }
  }
});


/* A one character variable name is usable, so it is not refused. */
aegis.test`One Character Names`(() => {
  const config = defineConfig({
    flag: { type: 'string', env: 'F' },
  }).load({
    cwd: dir,
    envFiles: false,
    env: { F: 'short' },
    argv: [],
  });

  $.check`a one character environment name works`(
    $.eq(config.get('flag'), 'short'),
    $.eq(config.source('flag'), 'env:F')
  );
});


/******************************************************************************/


/* A UTF-8 byte order mark at the start of a file is not part of the text. */
aegis.test`Byte Order Mark`(() => {
  const env = {};
  const result = loadEnv('bom.env', { cwd: dir, env });

  // The first key is read without the mark, and the mark is not in a name.
  $.check`a leading byte order mark is removed from an env file`(
    $.eq(result.parsed.BOM_KEY, 'from-bom'),
    $.eq(Object.hasOwn(result.parsed, '\uFEFFBOM_KEY'), false),
    $.eq(env.BOM_KEY, 'from-bom'),
    $.eq(result.parsed.NEXT, 'ok')
  );

  const config = defineConfig({
    bomKey: { type: 'string', env: 'BOM_KEY', default: 'fallback' },
  }).load({ cwd: dir, envFiles: 'bom.env', env: {}, argv: [] });

  // A field that names the first key reads it without a problem.
  $.check`a field finds the first key in a file with a byte order mark`(
    $.eq(config.get('bomKey'), 'from-bom'),
    $.eq(config.source('bomKey'), 'env:BOM_KEY')
  );

  // A file of only a BOM holds no values.
  $.check`a file that holds only a byte order mark is empty`(
    $.deepEquals(loadEnv('bom-only.env', { cwd: dir, env: {} }).parsed, {})
  );

  // Only the mark at the start is removed.
  $.check`a byte order mark inside a value is kept`(
    $.eq(loadEnv('mid-bom.env', { cwd: dir, env: {} }).parsed.MID, 'a\uFEFFb')
  );
});


/******************************************************************************/


/* Variable references in .env values are off by default and opt-in. */
aegis.test`Variable Expansion`(() => {
  const raw = loadEnv('chain.env', { cwd: dir, env: {} });

  // Without the option, a reference is ordinary text.
  $.check`expansion is off by default`(
    $.eq(raw.parsed.A, '${B} in A'),
    $.eq(raw.parsed.B, '${C} in B'),
    $.eq(raw.parsed.C, 'BOOBS')
  );

  const chainEnv = {};
  const chain = loadEnv('chain.env', { cwd: dir, env: chainEnv, expandEnv: true });

  // Forward references resolve from the merged file values.
  $.check`a forward chain resolves to the end`(
    $.eq(chain.parsed.C, 'BOOBS'),
    $.eq(chain.parsed.B, 'BOOBS in B'),
    $.eq(chain.parsed.A, 'BOOBS in B in A'),
    $.eq(chainEnv.A, 'BOOBS in B in A'),
    $.eq(chain.loadedFiles.length, 1)
  );

  const diamond = loadEnv('diamond.env', { cwd: dir, env: {}, expandEnv: true });

  // A shared dependency resolves for both parents.
  $.check`a diamond dependency resolves`(
    $.eq(diamond.parsed.D, 'shared'),
    $.eq(diamond.parsed.B, 'sharedb'),
    $.eq(diamond.parsed.C, 'sharedc'),
    $.eq(diamond.parsed.A, 'sharedb-sharedc')
  );

  const escapes = loadEnv('escapes.env', { cwd: dir, env: {}, expandEnv: true }).parsed;

  // $$ escapes a dollar sign, and a bare $ is not a reference.
  $.check`dollar escapes and bare dollars behave as documented`(
    $.eq(escapes.C, 'BOOBS'),
    $.eq(escapes.DOUBLE, '${C}'),
    $.eq(escapes.TRIPLE, '$BOOBS'),
    $.eq(escapes.BARE, '$C'),
    $.eq(escapes.LONE, 'price $'),
    $.eq(escapes.CASH, '$$'),
    $.eq(escapes.MIX, '${C} and BOOBS')
  );

  const merged = loadEnv(['expand-base.env', 'expand-dev.env'], {
    cwd: dir,
    env: {},
    expandEnv: true,
  }).parsed;

  // Files are merged before expansion, so a later file wins everywhere.
  $.check`files are merged before expansion`(
    $.eq(merged.B, 'dev'),
    $.eq(merged.A, 'dev')
  );
});


/******************************************************************************/


/* The source of a reference, and the snapshot that it uses. */
aegis.test`Expansion Sources`(() => {
  const env = { C: 'shell' };
  const external = loadEnv('external.env', { cwd: dir, env, expandEnv: true }).parsed;

  // An external value wins over the file unless override is true.
  $.check`a reference to a name in the target environment uses that value`(
    $.eq(external.C, 'file'),
    $.eq(external.B, 'shell'),
    $.eq(external.A, 'shell'),
    $.eq(env.C, 'shell')
  );

  const overriddenEnv = { C: 'shell' };
  const overridden = loadEnv('external.env', {
    cwd: dir,
    env: overriddenEnv,
    expandEnv: true,
    override: true,
  }).parsed;

  // With override, the file value wins and it is the effective value.
  $.check`override uses the file value for a reference`(
    $.eq(overridden.C, 'file'),
    $.eq(overridden.B, 'file'),
    $.eq(overridden.A, 'file'),
    $.eq(overriddenEnv.C, 'file')
  );

  const literalEnv = { EXT: '${C} $$$' };
  const literal = loadEnv('literal-external.env', {
    cwd: dir,
    env: literalEnv,
    expandEnv: true,
  }).parsed;

  // An external value is inserted as text and is not scanned again.
  $.check`an external value with a reference stays literal`(
    $.eq(literal.FROM_EXT, '${C} $$$'),
    $.eq(literalEnv.EXT, '${C} $$$')
  );

  const onlyEnv = { ONLY_SHELL: 'from-shell' };
  const only = loadEnv('external-only.env', {
    cwd: dir,
    env: onlyEnv,
    expandEnv: true,
    override: true,
  }).parsed;

  // A name that only the environment has still resolves with override on.
  $.check`a name only in the environment resolves with override on`(
    $.eq(only.FROM_EXT, 'from-shell'),
    $.eq(onlyEnv.FROM_EXT, 'from-shell')
  );

  const pathEnv = { PATH: '/usr/bin' };
  const pathResult = loadEnv('path.env', { cwd: dir, env: pathEnv, expandEnv: true }).parsed;

  // A self reference uses the external value when the file will not replace it.
  $.check`a self reference uses the external value`(
    $.eq(pathResult.PATH, '/usr/bin:/local'),
    $.eq(pathEnv.PATH, '/usr/bin')
  );

  const defaults = loadEnv('defaults.env', {
    cwd: dir,
    env: { EMPTY_EXT: '' },
    expandEnv: true,
  }).parsed;

  // A default fills in for a missing or empty value.
  $.check`a default fills in for a missing or empty value`(
    $.eq(defaults.MISSING, 'fallback'),
    $.eq(defaults.EMPTY, ''),
    $.eq(defaults.TWO, 'a:b'),
    $.eq(defaults.CASH, '$5'),
    $.eq(defaults.CASH_DEFAULT, '$'),
    $.eq(defaults.FROM_FILE, 'file-value'),
    $.eq(defaults.EMPTY_FILE_REF, ''),
    $.eq(defaults.EMPTY_FILE_USED, 'fallback'),
    $.eq(defaults.EMPTY_EXT_REF, ''),
    $.eq(defaults.EMPTY_EXT_USED, 'fallback'),
    $.eq(defaults.FROM_EMPTY_EXPANDED, 'fallback')
  );

  // A default can hold nested references and escapes, and is scanned only
  // when it is used.
  $.check`nested references in a default work like normal references`(
    $.eq(defaults.NESTED, 'file-value'),
    $.eq(defaults.NESTED_TEXT, 'file-value more'),
    $.eq(defaults.UNUSED_NESTED, 'file-value'),
    $.eq(defaults.ESCAPED_NESTED, '${PRESENT}'),
    $.eq(defaults.ESCAPED_NESTED_TAIL, '${PRESENT} more')
  );

  // A default that starts with a minus sign needs no special form.
  $.check`a colon-dash default takes the whole default text`(
    $.eq(defaults.NEGATIVE, '3000'),
    $.eq(defaults.DASH, '-5')
  );

  const selfDefault = loadEnv('self-default.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }).parsed;

  // A self reference falls back to its own default when the name is unset.
  $.check`a self reference uses its own default`(
    $.eq(selfDefault.PORT, '3000')
  );

  const selfChain = loadEnv('self-default-chain.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }).parsed;

  // Another key can refer to a name whose own value is a self reference.
  $.check`another key reads a self reference default`(
    $.eq(selfChain.PORT, '3000'),
    $.eq(selfChain.HOST, 'local:3000')
  );

  const selfEnv = { PORT: '/run/app.sock' };
  const selfExternal = loadEnv('self-default.env', {
    cwd: dir,
    env: selfEnv,
    expandEnv: true,
  }).parsed;

  // An external value still comes before the default of a self reference.
  $.check`a self reference uses the external value before its default`(
    $.eq(selfExternal.PORT, '/run/app.sock'),
    $.eq(selfEnv.PORT, '/run/app.sock')
  );

  const overrideEnv = { PORT: '/run/app.sock' };
  const overriddenSelf = loadEnv('self-default.env', {
    cwd: dir,
    env: overrideEnv,
    expandEnv: true,
    override: true,
  }).parsed;

  // An empty external value takes the default of a self reference too. The
  // protected empty value still wins over the file when it is applied.
  const selfEmptyEnv = { PORT: '' };
  const selfEmpty = loadEnv('self-default.env', {
    cwd: dir,
    env: selfEmptyEnv,
    expandEnv: true,
  }).parsed;

  $.check`a self reference with an empty external value uses its default`(
    $.eq(selfEmpty.PORT, '3000'),
    $.eq(selfEmptyEnv.PORT, '')
  );

  const selfEmptyOverride = { PORT: '' };
  loadEnv('self-default.env', {
    cwd: dir,
    env: selfEmptyOverride,
    expandEnv: true,
    override: true,
  });

  $.check`override applies a self reference default over an empty external value`(
    $.eq(selfEmptyOverride.PORT, '3000')
  );

  // With override, the file value wins, so the self reference takes its default.
  $.check`override makes a self reference use its default`(
    $.eq(overriddenSelf.PORT, '3000'),
    $.eq(overrideEnv.PORT, '3000')
  );
});


/******************************************************************************/


/* A reference that cannot resolve fails cleanly and writes nothing. */
aegis.test`Expansion Errors`(() => {
  const cycleEnv = { KEEP: 'yes' };
  const cycle = caught(() => loadEnv('cycle.env', {
    cwd: dir,
    env: cycleEnv,
    expandEnv: true,
  }));

  // A cycle names the path and does not touch the environment.
  $.check`a reference cycle is an error with the cycle path`(
    $.eq(cycle instanceof Error, true),
    $.eq(cycle.message, 'env reference cycle: A -> B -> A'),
    $.deepEquals(cycleEnv, { KEEP: 'yes' })
  );

  const self = caught(() => loadEnv('self-cycle.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }));

  // A self cycle is a cycle of one name.
  $.check`a self reference without an external value is a cycle`(
    $.eq(self.message, 'env reference cycle: A -> A')
  );

  const selfExternal = caught(() => loadEnv('path.env', {
    cwd: dir,
    env: { PATH: '/usr/bin' },
    expandEnv: true,
    override: true,
  }));

  // With override, the file value wins, so the self reference has no base.
  $.check`a self reference with override on is a cycle`(
    $.eq(selfExternal.message, 'env reference cycle: PATH -> PATH')
  );

  const missingEnv = { KEEP: 'yes' };
  const missing = caught(() => loadEnv('missing.env', {
    cwd: dir,
    env: missingEnv,
    expandEnv: true,
  }));

  // A missing name without a default is an error, and nothing is written.
  $.check`a missing name without a default is an error`(
    $.eq(missing instanceof Error, true),
    $.eq(missing.message, "env reference 'MISSING' in 'BAD' has no value"),
    $.deepEquals(missingEnv, { KEEP: 'yes' })
  );

  // Bad syntax shows the bad reference text and the variable that holds it.
  $.check`bad reference syntax is refused`(
    $.eq(
      caught(() => loadEnv('bad-unclosed.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "unclosed env reference in 'A'"
    ),
    $.eq(
      caught(() => loadEnv('bad-empty.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "empty env reference in 'A'"
    ),
    $.eq(
      caught(() => loadEnv('bad-name.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "invalid env reference '1B' in 'A'"
    ),
    $.eq(
      caught(() => loadEnv('bad-space.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "invalid env reference ' B ' in 'A'"
    ),
    $.eq(
      caught(() => loadEnv('bad-tail.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "invalid env reference 'B ' in 'A'"
    ),
    $.eq(
      caught(() => loadEnv('bad-tail-text.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "invalid env reference 'B x' in 'A'"
    )
  );

  // Brace pairing in a default is checked even when the default is not used.
  $.check`an unused default with a bad brace is still an error`(
    $.eq(
      caught(() => loadEnv('unused-bad-brace.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "unclosed env reference in 'A'"
    )
  );

  // A default must use ':-'; the other forms name both variables and ask for
  // ':-' instead of being misread.
  $.check`a default without ':-' is refused`(
    $.eq(
      caught(() => loadEnv('bad-colon.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "env reference 'B' in 'A' uses ':'; use ':-' for a default"
    ),
    $.eq(
      caught(() => loadEnv('bad-plus.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "env reference 'B' in 'A' uses ':+'; use ':-' for a default"
    ),
    $.eq(
      caught(() => loadEnv('bad-dash.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "env reference 'B' in 'A' uses '-'; use ':-' for a default"
    )
  );

  // An error in a nested default names the outer holder and the inner name.
  $.check`an error in a nested default is reported`(
    $.eq(
      caught(() => loadEnv('bad-nested.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "env reference 'MISSING' in 'A' has no value"
    ),
    $.eq(
      caught(() => loadEnv('bad-nested-unclosed.env', { cwd: dir, env: {}, expandEnv: true })).message,
      "unclosed env reference in 'A'"
    )
  );

  const cycleDefault = caught(() => loadEnv('cycle-default.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }));

  // A cycle of two names is still a cycle when one reference has a default.
  $.check`an indirect cycle with a default is still a cycle`(
    $.eq(cycleDefault.message, 'env reference cycle: A -> B -> A')
  );

  const cycleNested = caught(() => loadEnv('cycle-nested.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }));

  // A cycle that goes through a nested default names the path too.
  $.check`a cycle through a nested default is still a cycle`(
    $.eq(cycleNested.message, 'env reference cycle: A -> B -> A')
  );
});


/******************************************************************************/


/* defineConfig().load() with expandEnv. */
aegis.test`Expansion in Config`(() => {
  const expandSchema = {
    host: { type: 'string', env: 'HOST', default: 'none' },
    name: { type: 'string', env: 'NAME' },
    sub: { type: 'string', env: 'SUB' },
  };

  const raw = defineConfig(expandSchema).load({
    cwd: dir,
    envFiles: 'expand-config.env',
    env: {},
    argv: [],
  });

  // The option is off by default in load() too.
  $.check`load keeps references literal by default`(
    $.eq(raw.get('host'), '${NAME}.example.com'),
    $.eq(raw.get('name'), '${SUB}')
  );

  const populated = {};
  const expanded = defineConfig(expandSchema).load({
    cwd: dir,
    envFiles: 'expand-config.env',
    env: populated,
    argv: [],
    expandEnv: true,
  });

  // The expanded values reach fields and the target environment.
  $.check`load expands when expandEnv is true`(
    $.eq(expanded.get('host'), 'api.example.com'),
    $.eq(expanded.get('name'), 'api'),
    $.eq(expanded.get('sub'), 'api'),
    $.eq(expanded.source('host'), 'env:HOST'),
    $.eq(populated.HOST, 'api.example.com')
  );

  const quiet = {};
  const withoutPopulate = defineConfig(expandSchema).load({
    cwd: dir,
    envFiles: 'expand-config.env',
    env: quiet,
    populateProcessEnv: false,
    argv: [],
    expandEnv: true,
  });

  // Expansion does not depend on copying the values into the environment.
  $.check`expansion works with populateProcessEnv off`(
    $.eq(withoutPopulate.get('host'), 'api.example.com'),
    $.deepEquals(quiet, {})
  );

  const shell = defineConfig(expandSchema).load({
    cwd: dir,
    envFiles: 'expand-config.env',
    env: { SUB: 'shell' },
    argv: [],
    expandEnv: true,
  });

  // The real environment value wins, and the references use it.
  $.check`load references use a value from the environment`(
    $.eq(shell.get('host'), 'shell.example.com'),
    $.eq(shell.get('name'), 'shell')
  );

  // The option must be a boolean.
  $.check`a bad expandEnv is refused`(
    $.throwsMessage(
      () => load({ expandEnv: 'yes' }),
      'expandEnv must be a boolean'
    )
  );
});


/******************************************************************************/


/* Memoization and the visiting list replace the old depth cap. */
aegis.test`Long Chain`(() => {
  const parsed = loadEnv('long-chain.env', {
    cwd: dir,
    env: {},
    expandEnv: true,
  }).parsed;

  // A chain of thirty references resolves from end to end.
  $.check`a chain of thirty references resolves`(
    $.eq(parsed.L30, 'end')
  );
});


/******************************************************************************/


/* A later call can replace a value that an earlier call wrote. */
aegis.test`Sequential Expansion`(() => {
  const env = {};
  loadEnv('one.env', { cwd: dir, env, expandEnv: true });
  loadEnv('two.env', { cwd: dir, env, expandEnv: true });

  // B was written by the first call and is unchanged, so the second call
  // replaces it, and the reference uses the new value.
  $.check`a later call uses the value that it will replace`(
    $.eq(env.B, 'new'),
    $.eq(env.A, 'new')
  );

  const changed = {};
  loadEnv('one.env', { cwd: dir, env: changed, expandEnv: true });
  changed.B = 'changed';
  loadEnv('two.env', { cwd: dir, env: changed, expandEnv: true });

  // A value that the application changed stays protected and is literal.
  $.check`an application change is protected and is used literally`(
    $.eq(changed.B, 'changed'),
    $.eq(changed.A, 'changed')
  );

  const cycleEnv = {};
  loadEnv('one-a.env', { cwd: dir, env: cycleEnv, expandEnv: true });
  const cycle = caught(() => loadEnv('cycle.env', {
    cwd: dir,
    env: cycleEnv,
    expandEnv: true,
  }));

  // The old value is replaceable, so it cannot hide the cycle.
  $.check`a replaced value cannot hide a cycle`(
    $.eq(cycle.message, 'env reference cycle: A -> B -> A'),
    $.deepEquals(cycleEnv, { A: 'old' })
  );
});


/******************************************************************************/


/* load() and a target environment that an earlier call loaded. */
aegis.test`Sequential Config Expansion`(() => {
  const sequentialSchema = {
    a: { type: 'string', env: 'A', default: 'none' },
    b: { type: 'string', env: 'B', default: 'none' },
  };

  const populated = {};
  defineConfig(sequentialSchema).load({
    cwd: dir,
    envFiles: 'one.env',
    env: populated,
    argv: [],
  });

  const second = defineConfig(sequentialSchema).load({
    cwd: dir,
    envFiles: 'two.env',
    env: populated,
    argv: [],
    expandEnv: true,
  });

  // The second load replaces B, and A uses the replacement.
  $.check`load replaces a value that an earlier load wrote`(
    $.eq(populated.B, 'new'),
    $.eq(second.get('a'), 'new'),
    $.eq(second.get('b'), 'new')
  );

  const quietEnv = {};
  defineConfig(sequentialSchema).load({
    cwd: dir,
    envFiles: 'one.env',
    env: quietEnv,
    argv: [],
  });

  const quiet = defineConfig(sequentialSchema).load({
    cwd: dir,
    envFiles: 'two.env',
    env: quietEnv,
    argv: [],
    expandEnv: true,
    populateProcessEnv: false,
  });

  // With the copy off, B stays external and A uses that value.
  $.check`load with the copy off keeps the external value`(
    $.eq(quietEnv.B, 'old'),
    $.eq(quiet.get('a'), 'old'),
    $.eq(quiet.get('b'), 'old')
  );
});


/******************************************************************************/


/* Only .env values are expanded, and a failure writes nothing. */
aegis.test`Expansion Boundaries`(() => {
  const config = defineConfig({
    value: { type: 'string', default: 'none' },
    other: { type: 'string', default: 'none' },
    host: { type: 'string', env: 'HOST', default: 'none' },
  }).load({
    cwd: dir,
    files: ['literal.json5'],
    values: { other: '${HOST}' },
    envFiles: 'expand-config.env',
    env: { SUB: 'shell' },
    argv: [],
    expandEnv: true,
  });

  // Config files and the values layer are not .env files, so they stay literal.
  $.check`only .env values are expanded`(
    $.eq(config.get('value'), '${HOST}'),
    $.eq(config.get('other'), '${HOST}'),
    $.eq(config.get('host'), 'shell.example.com')
  );

  const env = { KEEP: 'yes' };
  const bad = caught(() => defineConfig({
    host: { type: 'string', env: 'HOST', default: 'none' },
  }).load({
    cwd: dir,
    envFiles: 'missing.env',
    env,
    argv: [],
    expandEnv: true,
  }));

  // A failed expansion is a plain Error and leaves the target unchanged.
  $.check`a failed load is a plain Error and leaves the environment alone`(
    $.eq(bad instanceof Error, true),
    $.eq(bad.name, 'Error'),
    $.eq(bad.message, "env reference 'MISSING' in 'BAD' has no value"),
    $.deepEquals(env, { KEEP: 'yes' })
  );
});


/******************************************************************************/


/* Inferred names and envPrefix use final names in every layer and report. */
aegis.test`Env Naming`(() => {
  const namingSchema = {
    server: {
      port: { type: 'port', env: infer, default: 3000 },
      host: { type: 'string', env: 'HOST', default: 'localhost' },
    },
    logging: {
      level: {
        type: 'enum',
        values: ['info', 'warn', 'debug'],
        env: infer,
        default: 'info',
      },
    },
    name: { type: 'string', default: 'unbound' },
  };

  const fromEnv = defineConfig({ envPrefix: 'APP_' }, namingSchema).load({
    envFiles: false,
    env: {
      SERVER_PORT: '9999',
      APP_SERVER_PORT: '4123',
      HOST: 'unprefixed-host',
      APP_HOST: 'app-host',
      APP_LOGGING_LEVEL: 'debug',
      APP_NAME: 'ignored-name',
    },
    argv: [],
  });

  $.check`prefixed inferred and explicit names are read from env`(
    $.eq(fromEnv.get('server.port'), 4123),
    $.eq(fromEnv.source('server.port'), 'env:APP_SERVER_PORT'),
    $.eq(fromEnv.get('server.host'), 'app-host'),
    $.eq(fromEnv.source('server.host'), 'env:APP_HOST'),
    $.eq(fromEnv.get('logging.level'), 'debug'),
    $.eq(fromEnv.source('logging.level'), 'env:APP_LOGGING_LEVEL'),
    $.eq(fromEnv.get('name'), 'unbound'),
    $.eq(fromEnv.source('name'), 'default')
  );

  const envOf = fieldPath => fromEnv.describe().find(field => field.path === fieldPath).env;

  $.check`describe reports the final env names`(
    $.eq(envOf('server.port'), 'APP_SERVER_PORT'),
    $.eq(envOf('server.host'), 'APP_HOST'),
    $.eq(envOf('logging.level'), 'APP_LOGGING_LEVEL'),
    $.eq(envOf('name'), null)
  );

  // A prefix does not create a binding, and unprefixed names are not read.
  const unprefixed = defineConfig({ envPrefix: 'APP_' }, namingSchema).load({
    envFiles: false,
    env: {
      SERVER_PORT: '9999',
      HOST: 'unprefixed-host',
      LOGGING_LEVEL: 'debug',
    },
    argv: [],
  });

  $.check`unprefixed names stay unread when envPrefix is set`(
    $.eq(unprefixed.get('server.port'), 3000),
    $.eq(unprefixed.source('server.port'), 'default'),
    $.eq(unprefixed.get('server.host'), 'localhost'),
    $.eq(unprefixed.source('server.host'), 'default'),
    $.eq(unprefixed.get('logging.level'), 'info'),
    $.eq(unprefixed.source('logging.level'), 'default')
  );

  // The .env file uses the same final names as the environment object.
  const fromFile = defineConfig({ envPrefix: 'APP_' }, namingSchema).load({
    cwd: dir,
    envFiles: 'naming.env',
    env: {},
    argv: [],
  });

  $.check`.env files use the final prefixed names`(
    $.eq(fromFile.get('server.port'), 4123),
    $.eq(fromFile.source('server.port'), 'env:APP_SERVER_PORT'),
    $.eq(fromFile.get('server.host'), 'from-dotenv-host'),
    $.eq(fromFile.source('server.host'), 'env:APP_HOST'),
    $.eq(fromFile.get('logging.level'), 'warn'),
    $.eq(fromFile.source('logging.level'), 'env:APP_LOGGING_LEVEL'),
    $.eq(fromFile.get('name'), 'unbound'),
    $.eq(fromFile.source('name'), 'default')
  );

  // Missing and invalid reports name the final env variable.
  const missing = caught(() => defineConfig(
    { envPrefix: 'APP_' },
    { service: { port: { type: 'port', env: infer } } }
  ).load(isolatedOptions()));

  $.check`a missing error names the prefixed inferred env variable`(
    $.instanceof(missing, ConfigValidationError),
    $.eq(missing.errors[0].path, 'service.port'),
    $.eq(missing.errors[0].source, 'env:APP_SERVICE_PORT'),
    $.eq(missing.errors[0].code, 'missing')
  );

  const invalid = caught(() => defineConfig(
    { envPrefix: 'APP_' },
    { port: { type: 'port', env: infer } }
  ).load(isolatedOptions({ env: { APP_PORT: '99999' } })));

  $.check`an invalid error names the prefixed inferred env variable`(
    $.instanceof(invalid, ConfigValidationError),
    $.eq(invalid.errors[0].path, 'port'),
    $.eq(invalid.errors[0].source, 'env:APP_PORT'),
    $.eq(invalid.errors[0].code, 'invalid')
  );

  // envPrefix belongs to defineConfig(), not load().
  $.check`load rejects envPrefix as an unknown option`(
    $.throwsMessage(
      () => defineConfig({ envPrefix: 'APP_' }, namingSchema).load(isolatedOptions({ envPrefix: 'OTHER_' })),
      "unknown load option 'envPrefix'"
    )
  );
});


/******************************************************************************/


aegis.setup(() => removeDir(dir));


/******************************************************************************/
