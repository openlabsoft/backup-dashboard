// For tests: puts played functions in place of those of a built module. The modules load each other in a circle, so whoever uses them has them already,
// and what they export cannot be changed afterwards unless it was let through here while they were loaded.
export function player(require, folder) {
  return (name, more) => {
    const define = Object.defineProperty;
    Object.defineProperty = (on, key, how) => define(on, key, "get" in how ? { ...how, configurable: true } : how);
    let its;
    try { its = require(`${folder}/${name}.js`); } finally { Object.defineProperty = define; }
    for (const [key, value] of Object.entries(more)) define(its, key, { value, enumerable: true, configurable: true, writable: true });
  };
}
