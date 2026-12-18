/** What the relay answers when one viewer sends too many calls at once (relay console.rs `call_allowed`). */
const SLOW = 'Slow down a little.'

/** Runs a call through the relay, waiting and trying again (up to 4 times) when the relay asks to slow down:
 * opening a server's page sends many calls at once, and a refused one would read as "this server is gone". */
export async function slowDownRetry<T>(go: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await go()
    } catch (e) {
      if (i >= 4 || !String((e as Error)?.message ?? e).includes(SLOW)) throw e
      await new Promise((r) => setTimeout(r, 500 * (i + 1)))
    }
  }
}
