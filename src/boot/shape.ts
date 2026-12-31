// One kind of value an option can take, and how an error names it
export type Kind = [name: string, test: (value: any) => boolean];

export const isString: Kind = ["a string", (v) => typeof v === "string"];
export const isNumber: Kind = [
  "a number",
  (v) => typeof v === "number" && !Number.isNaN(v),
];
export const isBoolean: Kind = ["true or false", (v) => typeof v === "boolean"];
export const isTrue: Kind = ["true", (v) => v === true];
export const isFalse: Kind = ["false", (v) => v === false];
export const isFunction: Kind = ["a function", (v) => typeof v === "function"];
export const isArray: Kind = ["an array", Array.isArray];
export const isObject: Kind = [
  "an object",
  (v) => typeof v === "object" && v !== null && !Array.isArray(v),
];
export const is = (text: string): Kind => [`"${text}"`, (v) => v === text];

// How an error names what it was given instead of what it expected
export function describe(value: unknown): string {
  if (typeof value === "string") return `"${value}"`;
  if (typeof value === "function") return "a function";
  if (value === null || typeof value !== "object") return String(value);
  if (Array.isArray(value)) return "an array";
  const name = value.constructor?.name;
  return !name || name === "Object" ? "an object" : `a ${name}`;
}

// Defines what an object of options takes, giving the function that checks it.
// Typed so a new option cannot be added without listing it here; an empty list
// means that its value is checked elsewhere. It never converts anything.
export function shape<T extends object>(
  name: string,
  kinds: { [K in keyof Required<T>]: Kind[] },
): (options: T, where?: string) => void {
  const list = Object.entries<Kind[]>(kinds);
  return (options, where = `\`${name}\``) => {
    for (const [key, value] of Object.entries(options)) {
      if (value === undefined || Object.hasOwn(kinds, key)) continue;
      const valid = Object.keys(kinds).join("`, `");
      throw new Error(
        `Unknown option \`${key}\` in ${where}. Use \`${valid}\`.`,
      );
    }
    for (const [key, accepted] of list) {
      const value = (options as Record<string, unknown>)[key];
      if (value === undefined || !accepted.length) continue;
      if (accepted.some(([, test]) => test(value))) continue;
      const names = accepted.map(([one]) => one);
      const last = names.pop();
      const expected = names.length ? `${names.join(", ")} or ${last}` : last;
      throw new Error(
        `\`${key}\` in ${where} must be ${expected}, got ${describe(value)}.`,
      );
    }
  };
}
