type Fields = Record<string, unknown>;
export function log(event: string, fields: Fields = {}): void {
  console.log(JSON.stringify({ t: new Date().toISOString(), event, ...fields }));
}
export function warn(event: string, fields: Fields = {}): void {
  console.warn(JSON.stringify({ t: new Date().toISOString(), level: 'warn', event, ...fields }));
}
