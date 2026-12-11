/**
 * The versioning rule of the public API (macros.md): every major version keeps the endpoints of the one before; an
 * endpoint is removed only in the major version after the one in which it warned. A deprecated endpoint still works
 * and warns once per session.
 */

function warn(name: string, until: string, instead: string) {
  const message = `Beaver's Crafting | ${name} is deprecated and will be removed in Beaver's Crafting ${until}. ${instead}`;
  const log = (foundry as any)?.utils?.logCompatibilityWarning;
  // Foundry's since / until mean Foundry versions: our versions are in the message
  if (typeof log === "function") log(message, { once: true });
  else console.warn(message);
}

/** obj[key] gives value; the first read logs that `name` is deprecated (instead: the replacement, or that there is none) */
export function deprecatedProperty(obj: any, key: string, name: string, until: string, instead: string, value: any) {
  let warned = false;
  Object.defineProperty(obj, key, {
    configurable: true,
    enumerable: false,
    get() {
      if (!warned) { warned = true; warn(name, until, instead); }
      return value;
    },
  });
}

/** wraps fn: the first call logs that `name` is deprecated and is removed in `until` (a version of Beaver's Crafting);
 *  instead: the replacement, or that there is none */
export function deprecated<F extends (...args: any[]) => any>(name: string, until: string, instead: string, fn: F): F {
  let warned = false;
  return function (this: any, ...args: any[]) {
    if (!warned) {
      warned = true;
      warn(name, until, instead);
    }
    return fn.apply(this, args);
  } as F;
}
