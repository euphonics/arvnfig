// The bits of vitest that tests ported from Brass use, so they run under node.
let passed = 0;
let failed = 0;
const names: string[] = [];
export function describe(name: string, run: () => void): void {
  names.push(name);
  run();
  names.pop();
}
export function it(name: string, run: () => void): void {
  try {
    run();
    passed++;
  } catch (e) {
    failed++;
    console.log(`FAIL ${[...names, name].join(" › ")}\n  ${(e as Error).message}`);
  }
}
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
function matchers(got: unknown, negate: boolean) {
  const check = (ok: boolean, what: string) => {
    if (ok === negate) throw new Error(`${negate ? "not " : ""}${what}: got ${JSON.stringify(got)}`);
  };
  return {
    toBe: (want: unknown) => check(Object.is(got, want), `toBe ${JSON.stringify(want)}`),
    toEqual: (want: unknown) => check(same(got, want), `toEqual ${JSON.stringify(want)}`),
    toBeNull: () => check(got === null, "toBeNull"),
  };
}
export function expect(got: unknown) {
  return { ...matchers(got, false), not: matchers(got, true) };
}
export function report(): void {
  console.log(`${passed} passed, ${failed} failed`);
  if (failed > 0) process.exitCode = 1;
}
