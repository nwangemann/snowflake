// A small IndexedDB in memory, for tests of what is kept when storage misbehaves: as much of it as
// `db.ts` uses. Transactions run one at a time and are undone when anything in them fails. A test
// can have any request refused, and can close the page before any step of the database, which
// undoes a transaction that had not completed and leaves the page without another answer.

type Entries = Map<string, unknown>;
type Kind = 'open' | 'get' | 'getAll' | 'getAllKeys' | 'put' | 'delete' | 'count';

export interface MemoryDb {
  /** What is stored: by store, then by key. */
  stores: Record<'work' | 'flakes', Entries>;
  /** Asked for every request, with what a `put` writes; true makes that one fail. */
  refuses: (kind: Kind, store: string, key: string, value?: unknown) => boolean;
  /**
   * True for a browser that, once storage is full, undoes a transaction and then still carries out
   * what was asked of it before that, as Firefox does with many writes asked for at once.
   */
  leaks: boolean;
  /** Steps taken so far: every request answered and every transaction completed is one. */
  steps: number;
  /** The page closes in place of this step; Infinity for never. */
  closesAt: number;
  /** A new page on the same storage. */
  reopen: () => void;
  indexedDB: { open: () => EventTarget };
}

class Request extends EventTarget {
  result: unknown = undefined;
  error: Error | null = null;
  transaction: { abort: () => void } | null = null;
}

export function memoryDb(): MemoryDb {
  let page = {};
  let last: Promise<void> = Promise.resolve();
  const db: MemoryDb = {
    stores: { work: new Map(), flakes: new Map() },
    refuses: () => false,
    leaks: false,
    steps: 0,
    closesAt: Infinity,
    reopen: () => {
      page = {};
      last = Promise.resolve();
      db.steps = 0;
      db.closesAt = Infinity;
    },
    indexedDB: { open },
  };

  /** Takes a step; false when the page has closed. */
  const step = (mine: object): boolean => {
    if (mine !== page || db.steps >= db.closesAt) return false;
    db.steps += 1;
    return true;
  };

  function transaction(names: ('work' | 'flakes')[], mine: object): EventTarget {
    const tx = new EventTarget();
    const waiting: (() => void)[] = [];
    const state = { aborted: false };
    const objectStore = (name: 'work' | 'flakes') => {
      const ask = (
        kind: Kind,
        key: string,
        act: (entries: Entries) => unknown,
        written?: unknown,
      ) => {
        const request = new Request();
        request.transaction = { abort: () => (state.aborted = true) };
        waiting.push(() => {
          if (db.refuses(kind, name, key, written)) {
            request.error = new Error('refused');
            state.aborted = true;
            request.dispatchEvent(new Event('error'));
            return;
          }
          request.result = structuredClone(act(db.stores[name]));
          request.dispatchEvent(new Event('success'));
        });
        return request;
      };
      const all = () => ask('getAll', '', (e) => [...e.values()]);
      return {
        get: (key: string) => ask('get', key, (e) => e.get(key)),
        getAll: all,
        getAllKeys: () => ask('getAllKeys', '', (e) => [...e.keys()].toSorted()),
        put: (value: unknown, given?: string) => {
          const key = given ?? (value as { id: string }).id;
          const copy = structuredClone(value);
          return ask('put', key, (e) => e.set(key, copy) && key, copy);
        },
        add: (value: unknown) => {
          const key = (value as { id: string }).id;
          const copy = structuredClone(value);
          const act = (e: Entries) => {
            if (e.has(key)) throw new Error('there is one');
            return e.set(key, copy) && key;
          };
          return ask('put', key, act, copy);
        },
        delete: (key: string) => ask('delete', key, (e) => void e.delete(key)),
        count: () => ask('count', '', (e) => e.size),
        index: () => ({ getAll: all }),
      };
    };
    last = last.then(async () => {
      const before = names.map((name) => new Map(db.stores[name]));
      const undo = () => names.forEach((name, i) => (db.stores[name] = before[i]!));
      await Promise.resolve();
      while (waiting.length > 0 && !state.aborted) {
        if (!step(mine)) return undo();
        waiting.shift()!();
        await Promise.resolve();
      }
      if (state.aborted) {
        undo();
        const { refuses } = db;
        db.refuses = () => false;
        if (db.leaks) for (const act of waiting.splice(0)) act();
        db.refuses = refuses;
        tx.dispatchEvent(new Event('abort'));
      } else if (step(mine)) tx.dispatchEvent(new Event('complete'));
      else undo();
    });
    return Object.assign(tx, { objectStore, error: new Error('aborted') });
  }

  function open(): EventTarget {
    const request = new Request();
    const mine = page;
    queueMicrotask(() => {
      if (!step(mine)) return;
      if (db.refuses('open', '', '')) request.error = new Error('refused');
      else {
        request.result = {
          transaction: (names: ('work' | 'flakes')[]) => transaction(names, mine),
          close: () => {},
        };
      }
      request.dispatchEvent(new Event(request.error ? 'error' : 'success'));
    });
    return request;
  }

  return db;
}

/** A localStorage on `kept`, which outlives the pages: its keys are its own properties. */
export function memoryStorage(kept: Map<string, string>): Storage {
  const methods = {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  };
  return new Proxy(methods as unknown as Storage, {
    ownKeys: () => [...kept.keys()],
    getOwnPropertyDescriptor: (_, key) =>
      kept.has(String(key)) ? { enumerable: true, configurable: true } : undefined,
  });
}

/** Channels in memory: what one tab posts reaches the others, in turn. */
export function memoryChannels(): new (name: string) => EventTarget {
  const open = new Set<EventTarget & { name: string }>();
  return class extends EventTarget {
    constructor(name: string) {
      super();
      this.name = name;
      open.add(this);
    }
    name: string;
    postMessage(data: unknown): void {
      for (const other of open)
        if (other !== this && other.name === this.name)
          queueMicrotask(() =>
            other.dispatchEvent(
              Object.assign(new Event('message'), { data: structuredClone(data) }),
            ),
          );
    }
    close(): void {
      open.delete(this);
    }
  };
}

interface Asked {
  tab: object;
  name: string;
  give: () => Promise<void>;
}

export interface MemoryLocks {
  /** What `navigator` is in the tab opened next: tabs opened on this share one set of locks. */
  tab: () => { navigator: { locks: LockManager }; crash: () => void };
}

/** Web Locks in memory, as much of them as `paperLock.ts` uses: first come, first served. */
export function memoryLocks(): MemoryLocks {
  /** By the lock's name. */
  const holders = new Map<string, Asked>();
  let line: Asked[] = [];
  const serve = () => {
    const first = line.find(({ name }) => !holders.has(name));
    if (!first) return;
    line = line.filter((asked) => asked !== first);
    holders.set(first.name, first);
    void Promise.resolve()
      .then(first.give)
      .finally(() => {
        if (holders.get(first.name) !== first) return;
        holders.delete(first.name);
        serve();
      });
    serve();
  };
  const query = () => Promise.resolve({ held: [...holders.keys()].map((name) => ({ name })) });
  const tab = () => {
    const mine = {};
    const request = (
      name: string,
      ...given: [{ signal: AbortSignal }, () => Promise<void>] | [() => Promise<void>]
    ): Promise<void> =>
      new Promise((resolve, reject) => {
        const held = given.at(-1) as () => Promise<void>;
        const signal = given.length === 2 ? given[0].signal : new AbortController().signal;
        const asked: Asked = { tab: mine, name, give: () => held().then(resolve, reject) };
        signal.addEventListener('abort', () => {
          if (!line.includes(asked)) return;
          line = line.filter((other) => other !== asked);
          reject(new Error('aborted'));
        });
        line.push(asked);
        serve();
      });
    const crash = () => {
      line = line.filter((asked) => asked.tab !== mine);
      for (const [name, asked] of holders) if (asked.tab === mine) holders.delete(name);
      serve();
    };
    return { navigator: { locks: { request, query } as unknown as LockManager }, crash };
  };
  return { tab };
}
