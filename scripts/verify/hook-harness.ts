/**
 * Runs React hooks in the verification suites (`verify-store`, `verify-hooks`) without a DOM
 * library: a small fake browser (window, storage, BroadcastChannel), `renderHook()`, which mounts
 * a hook in the real React DOM renderer under a component that draws nothing, and the printed
 * report both suites share.
 *
 * Import this file before any `@/` module: some of them look at `window` while loading.
 */

import * as React from "react";

type Listener = (event: Record<string, unknown>) => void;

/** The listeners of one event target, and a way to fire them. */
class FakeEventTarget {
  private readonly listeners = new Map<string, Set<Listener>>();

  addEventListener = (type: string, listener: Listener): void => {
    const known = this.listeners.get(type) ?? new Set<Listener>();
    this.listeners.set(type, known.add(listener));
  };

  removeEventListener = (type: string, listener: Listener): void => {
    this.listeners.get(type)?.delete(listener);
  };

  fire(type: string, event: Record<string, unknown> = {}): void {
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener({ type, ...event });
  }

  countListeners(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
}

class FakeStorage {
  private readonly items = new Map<string, string>();
  get length(): number {
    return this.items.size;
  }
  key = (index: number): string | null => [...this.items.keys()][index] ?? null;
  getItem = (key: string): string | null => this.items.get(key) ?? null;
  setItem = (key: string, value: string): void => void this.items.set(key, String(value));
  removeItem = (key: string): void => void this.items.delete(key);
  clear = (): void => this.items.clear();
}

/** Same rules as the browser's: a copy goes to every other open channel of that name, later. */
class FakeBroadcastChannel extends FakeEventTarget {
  private static readonly open = new Set<FakeBroadcastChannel>();
  onmessage: Listener | null = null;

  constructor(readonly name: string) {
    super();
    FakeBroadcastChannel.open.add(this);
  }

  postMessage(data: unknown): void {
    const copy = structuredClone(data);
    for (const channel of [...FakeBroadcastChannel.open]) {
      if (channel === this || channel.name !== this.name) continue;
      queueMicrotask(() => {
        if (!FakeBroadcastChannel.open.has(channel)) return;
        channel.onmessage?.({ type: "message", data: copy });
        channel.fire("message", { data: copy });
      });
    }
  }

  close(): void {
    FakeBroadcastChannel.open.delete(this);
  }
}

const documentTarget = new FakeEventTarget();
const attributes = new Map<string, string>();
const fakeDocument = Object.assign(documentTarget, {
  nodeType: 9,
  cookie: "",
  activeElement: null,
  createElement: () => ({ style: {}, setAttribute: () => {} }),
  documentElement: {
    getAttribute: (name: string) => attributes.get(name) ?? null,
    setAttribute: (name: string, value: string) => void attributes.set(name, value),
  },
});

const windowTarget = new FakeEventTarget();
const fakeWindow = Object.assign(windowTarget, {
  document: fakeDocument,
  localStorage: new FakeStorage(),
  sessionStorage: new FakeStorage(),
  BroadcastChannel: FakeBroadcastChannel,
  HTMLIFrameElement: class {},
  location: { origin: "http://cbs.test", pathname: "/dashboard", search: "", href: "" },
  focus: () => {},
});
Object.assign(fakeDocument, { defaultView: fakeWindow });

Object.assign(globalThis, {
  window: fakeWindow,
  document: fakeDocument,
  localStorage: fakeWindow.localStorage,
  sessionStorage: fakeWindow.sessionStorage,
  BroadcastChannel: FakeBroadcastChannel,
  IS_REACT_ACT_ENVIRONMENT: true,
});

/** The fake browser window: `fire()` an event on it, or read its storage and location. */
export const browser = fakeWindow;

/** A second browser tab or popup on the same bus. */
export const openPeerChannel = (name: string) => new FakeBroadcastChannel(name);

/** Runs `work`, then lets React finish every update, effect and awaited reply it started. */
export async function act(work: () => unknown = () => {}): Promise<void> {
  await React.act(async () => {
    await work();
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
}

/** Waits for work a timer started (a TanStack Query fetch), at most about 2 seconds. */
export async function waitFor(isDone: () => boolean): Promise<void> {
  for (let i = 0; i < 200 && !isDone(); i++) {
    await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
  }
}

/** Lets a suite load server-only modules (the offline core), as `verify-mock-core` does. */
export function stubServerOnly(): void {
  const path = require.resolve("server-only");
  require.cache[path] = { id: path, filename: path, loaded: true, exports: {} } as NodeModule;
}

/** Runs `work`, which logs an error on purpose, without printing it. */
export async function quietly<T>(work: () => Promise<T>): Promise<T> {
  const print = console.error;
  console.error = () => {};
  try {
    return await work();
  } finally {
    console.error = print;
  }
}

export interface RenderedHook<T> {
  /** What the hook returned on its last render */
  readonly current: T;
  readonly renders: number;
  /** Renders again, for a hook that reads a variable of its test */
  readonly rerender: () => Promise<void>;
  readonly unmount: () => Promise<void>;
}

type Wrapper = React.ComponentType<{ children: React.ReactNode }>;

/** Mounts `useHook` (inside `wrapper`, for its providers) and keeps its latest result. */
export async function renderHook<T>(
  useHook: () => T,
  wrapper: Wrapper = React.Fragment as unknown as Wrapper,
): Promise<RenderedHook<T>> {
  const { createRoot } = await import("react-dom/client");
  const container = Object.assign(new FakeEventTarget(), {
    nodeType: 1,
    nodeName: "DIV",
    tagName: "DIV",
    namespaceURI: "http://www.w3.org/1999/xhtml",
    ownerDocument: fakeDocument,
    textContent: "",
    firstChild: null,
    lastChild: null,
  });
  const seen = { renders: 0 } as { renders: number; result?: T };

  function Probe(): null {
    seen.result = useHook();
    seen.renders += 1;
    return null;
  }

  const root = createRoot(container as unknown as Element);
  const rerender = () =>
    act(() => root.render(React.createElement(wrapper, null, React.createElement(Probe))));
  await rerender();
  return {
    get current() {
      return seen.result as T;
    },
    get renders() {
      return seen.renders;
    },
    rerender,
    unmount: () => act(() => root.unmount()),
  };
}

/** Prints each case with its input and output, then the summary; a failed case exits with 1. */
export function createReport(name: string) {
  const failed: string[] = [];
  let total = 0;
  const line = "=".repeat(80);
  console.log(`\n${line}\n             ${name}\n${line}`);
  return {
    check(title: string, input: unknown, output: unknown, passed: boolean): void {
      total += 1;
      if (!passed) failed.push(title);
      const text = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value));
      console.log(`\n${passed ? "\x1b[32m✔ [PASS]" : "\x1b[31m✖ [FAIL]"}\x1b[0m ${title}`);
      console.log(`       Input  : ${text(input)}`);
      console.log(`       Output : ${text(output)}`);
    },
    /** Ends the process: an open BroadcastChannel or timer would keep it alive. */
    finish(): never {
      console.log(`\n${line}`);
      if (failed.length === 0) console.log(`>>> SUCCESS: ALL ${total} CASES PASSED <<<`);
      else console.error(`>>> FAILURE: ${failed.length} OF ${total} CASES FAILED <<<`);
      console.log(`${line}\n`);
      process.exit(failed.length === 0 ? 0 : 1);
    },
  };
}
