// @forge/api and @forge/resolver are CommonJS packages. With "type": "module",
// the Forge bundler can hand us the namespace object instead of the default export,
// so unwrap it here once.
import * as apiNs from '@forge/api';
import * as resolverNs from '@forge/resolver';

const unwrap = (ns) => {
  let v = ns;
  while (v && typeof v !== 'function' && v.default && v.default !== v) v = v.default;
  return v;
};

export const api = (() => {
  let v = apiNs;
  while (v && !v.asUser && v.default && v.default !== v) v = v.default;
  return v;
})();
export const route = apiNs.route ?? apiNs.default?.route;
export const Resolver = unwrap(resolverNs);
export const webTrigger = apiNs.webTrigger ?? apiNs.default?.webTrigger;
