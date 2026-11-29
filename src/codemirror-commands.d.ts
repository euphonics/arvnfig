// The parts of @codemirror/commands Arvnfig uses. Obsidian provides the module
// at run time, so the package isn't installed here.
declare module "@codemirror/commands" {
  import type { AnnotationType, Facet, StateEffect, Transaction } from "@codemirror/state";
  export const invertedEffects: Facet<(tr: Transaction) => readonly StateEffect<any>[]>;
  export const isolateHistory: AnnotationType<"before" | "after" | "full">;
}
