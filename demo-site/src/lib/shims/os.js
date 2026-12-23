import { platformHome } from '../platform.js';
import { browserProcess } from './process.js';


/******************************************************************************/


/* Return the fake home directory for the simulated platform. */
export const homedir = () => platformHome(browserProcess.platform);


/******************************************************************************/


const os = { homedir };

export default os;


/******************************************************************************/
