// For whoever is building the app, so neither production nor the tests print it
export default function devLog(scope: string, message: string): void {
  if (env.NODE_ENV !== "development") return;
  console.log(`[server:${scope}] ${message}`);
}
