/** RPC replies and events must be plain JSON: `undefined` fields make the whole call fail. */
export const json = <T>(value: T): T => JSON.parse(JSON.stringify(value));
