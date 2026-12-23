import posix from './path-posix.js';
import win32 from './path-win32.js';
import { browserProcess } from './process.js';

export { posix, win32 };


/******************************************************************************/


/* Pick the path flavour for the selected platform. */
const activePath = () => (browserProcess.platform === 'win32' ? win32 : posix);


/******************************************************************************/


/* The default export follows the simulated platform at call time, just like
 * Node's default node:path export. The explicit posix and win32 exports stay
 * available. Each wrapper reads the current platform on every call so a change
 * to the selector reaches schema code and the console. */
const path = {
  posix,
  win32,
  normalize: (...paths) => activePath().normalize(...paths),
  isAbsolute: pathText => activePath().isAbsolute(pathText),
  resolve: (...paths) => activePath().resolve(...paths),
  join: (...paths) => activePath().join(...paths),
  extname: pathText => activePath().extname(pathText),
  parse: pathText => activePath().parse(pathText),
};

export default path;


/******************************************************************************/
