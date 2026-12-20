/******************************************************************************/


/* Any value that is not undefined. The field is still required or optional in
 * the usual way, and a custom validate call still runs. */
export const anyType = {
  validate() {
    return true;
  },
};


/******************************************************************************/
