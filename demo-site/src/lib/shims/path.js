import posix from './path-posix.js';
import win32 from './path-win32.js';

export { posix, win32 };


/******************************************************************************/


/* The default export follows the same platform as the process shim. Here that
 * is linux, whose path flavour is posix. It carries resolve(), extname() and
 * the rest directly, just like Node's default node:path export. */
const path = { ...posix, posix, win32 };

export default path;


/******************************************************************************/
