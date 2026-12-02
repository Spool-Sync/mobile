// One thing at a time on the standalone database: a request, or a batch of the
// catalogue import. expo-sqlite has one connection, so a transaction must not
// take in another caller's statements.
let chain: Promise<unknown> = Promise.resolve();

export function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = chain.then(fn, fn);
  chain = next.catch(() => undefined);
  return next;
}
