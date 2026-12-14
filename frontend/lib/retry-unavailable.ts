/**
 * Ask again when the server says "not right now" (503): what a route answers when it could not
 * read the database and so did nothing. Any other answer, good or bad, is returned as it is, so
 * a request that may have written something is never sent twice.
 */
export async function retryWhileUnavailable(
  send: () => Promise<Response>,
  opts: { tries?: number; waitMs?: number; sleep?: (ms: number) => Promise<void> } = {}
): Promise<Response> {
  const tries = Math.max(1, opts.tries ?? 3);
  const waitMs = opts.waitMs ?? 1500;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let res = await send();
  for (let attempt = 1; attempt < tries && res.status === 503; attempt++) {
    await sleep(waitMs);
    res = await send();
  }
  return res;
}
