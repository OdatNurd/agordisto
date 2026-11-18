/******************************************************************************/


/* Aegis 0.4.0's runner resolves 0 even when a check fails, so a failing run
 * would exit clean and CI would publish anyway.
 *
 * A file that fails to load is a different path: the runner resolves 2 for it
 * already. The default hook prints the summary; this one then ends the process
 * with a failing status. Remove it when the runner returns the failure count
 * itself. */
const done = (results, report) => {
  report(results);

  if (results.count.fail > 0) {
    process.exit(1);
  }
};


/* Aegis 0.4.0's runner resolves null when a test times out, which the runner
 * turns into exit 0.
 *
 * It sets its own timer after calling this hook, so a timer registered here for
 * the same deadline fires first and ends the run as failed. Clear it as each
 * test finishes. */
let deadline = null;
const totals = { pass: 0, fail: 0, total: 0 };

const testStart = (info, report) => {
  report(info);
  clearTimeout(deadline);

  if (info.timeout == null) {
    return;
  }

  deadline = setTimeout(
    () => {
      const pass = totals.pass;
      const total = totals.total + 1;
      const failed = totals.fail + 1;
      const percent = ((pass / total) * 100).toFixed(2);

      console.log(`\nTimed out after ${info.timeout}ms: ${info.name}`);
      console.log(`Results: ${pass}/${total} (${failed} failed), ${percent}%`);
      process.exit(1);
    },
    info.timeout
  );
};

const testEnd = info => {
  clearTimeout(deadline);
  totals.pass += info.count.pass;
  totals.fail += info.count.fail;
  totals.total += info.count.total;
};

export const hooks = {
  done,
  "test.start": testStart,
  "test.end": testEnd,
};


/******************************************************************************/
