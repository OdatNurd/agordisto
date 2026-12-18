/******************************************************************************/


/* Aegis 0.4.0's runner resolves 0 even when a check fails, and resolves null
 * when a test times out. These hooks turn both cases into a failing exit code.
 *
 * Report the results and exit with a failing status when any check failed. */
const done = (results, report) => {
  report(results);

  if (results.count.fail > 0) {
    process.exit(1);
  }
};

let deadline = null;
const totals = { pass: 0, fail: 0, total: 0 };


/******************************************************************************/


/* Report the test start, reset the deadline timer and arm a timer that fails
 * the run when the test times out. */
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


/******************************************************************************/


/* Clear the deadline timer and add the test counts to the totals. */
const testEnd = info => {
  clearTimeout(deadline);
  totals.pass += info.count.pass;
  totals.fail += info.count.fail;
  totals.total += info.count.total;
};


/******************************************************************************/


export const hooks = {
  done,
  'test.start': testStart,
  'test.end': testEnd,
};


/******************************************************************************/
