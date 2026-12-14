import path from 'node:path';

import { aegis, $ } from '@axel669/aegis';

import { defineConfig, loadEnv } from '../lib/index.js';
import { caught } from './aegis_setup.js';
import { removeDir, tempDir, writeFile } from './helpers.js';


/******************************************************************************/


export const name = 'Environment Files';


const dir = tempDir('env');

writeFile(dir, '.env', 'VALUE=from-dotenv\nSHARED=base\nEMPTY=\n');
writeFile(dir, '.env.dev', 'VALUE=from-dev\nSHARED=dev\n');
writeFile(dir, 'required.env', 'REQUIRED=yes\n');
writeFile(dir, 'probe.env', 'AGORDISTO_TEST_PROBE=from-file\n');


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
      () => loadEnv('.env', { cwd: dir, env: {}, override: 'yes' }),
      'override must be a boolean'
    ),
    $.throwsMessage(
      () => loadEnv('.env', { cwd: dir, env: null }),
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
      () => loadEnv('.env', { cwd: dir, env: {}, overide: true }),
      "unknown env option 'overide'"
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


aegis.setup(() => removeDir(dir));


/******************************************************************************/
