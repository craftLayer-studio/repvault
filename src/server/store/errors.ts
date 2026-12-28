/** An error the user should see, with the HTTP status the route should return. */
export class StoreError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "StoreError";
  }
}

export const notFound = (what: string) => new StoreError(404, `${what} not found`);

/** Run a domain rule and show its plain-word error to the user instead of a server error. */
export function checked<T>(rule: () => T): T {
  try {
    return rule();
  } catch (err) {
    throw new StoreError(400, (err as Error).message);
  }
}
