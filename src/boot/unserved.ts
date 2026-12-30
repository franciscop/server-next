let watching = false;
let served = false;

export const markServed = (): void => {
  served = true;
};

// Bun serves whatever the entry file exports by default. With no export there
// is nothing to keep the process alive, so it ends without a word.
export function warnIfUnserved(): void {
  if (watching) return;
  watching = true;
  process.once("beforeExit", () => {
    if (served) return;
    console.warn(
      "[server:start] The app was created but never served. Bun serves the " +
        "default export of the file it runs: `export default server()...`.",
    );
  });
}
