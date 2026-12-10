/**
 * Zero-dependency deterministic property-based testing engine with integrated
 * rose-tree shrinking (xoshiro128** seeded via splitmix32).
 *
 * Environment overrides:
 * - PROP_SEED=<uint32|string|random>  Replay any failing seed deterministically
 * - PROP_RUNS=<positive-int>          Override default iteration count
 */
import { randomBytes } from 'node:crypto';
import { inspect } from 'node:util';

export const DEFAULT_SEED = 20261209;
export const DEFAULT_RUNS = 40;
export const DEFAULT_MAX_SHRINKS = 400;
export const DEFAULT_MAX_SIZE = 100;

function hashString32(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function normalizeSeed(raw) {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.trunc(raw) >>> 0;
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (trimmed !== '') {
      if (/^\d+$/.test(trimmed)) {
        const num = Number(trimmed);
        if (Number.isSafeInteger(num)) return num >>> 0;
      }
      return hashString32(trimmed);
    }
  }
  return randomBytes(4).readUInt32BE(0);
}

function splitmix32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x9e3779b9) >>> 0;
    let t = Math.imul(a ^ (a >>> 16), 0x21f0aaad) >>> 0;
    t = Math.imul(t ^ (t >>> 15), 0x735a2d97) >>> 0;
    return (t ^ (t >>> 15)) >>> 0;
  };
}

function rotl32(x, k) {
  return ((x << k) | (x >>> (32 - k))) >>> 0;
}

export function createRng(seedInput = DEFAULT_SEED) {
  const seed = normalizeSeed(seedInput);
  const seeder = splitmix32(seed);
  let s0 = seeder();
  let s1 = seeder();
  let s2 = seeder();
  let s3 = seeder();
  if ((s0 | s1 | s2 | s3) === 0) s0 = 1;

  const nextUint32 = () => {
    const result = Math.imul(rotl32(Math.imul(s1, 5) >>> 0, 7), 9) >>> 0;
    const t = (s1 << 9) >>> 0;
    s2 = (s2 ^ s0) >>> 0;
    s3 = (s3 ^ s1) >>> 0;
    s1 = (s1 ^ s2) >>> 0;
    s0 = (s0 ^ s3) >>> 0;
    s2 = (s2 ^ t) >>> 0;
    s3 = rotl32(s3, 11);
    return result;
  };

  const nextFloat = () => nextUint32() / 4294967296;

  const int = (min, max) => {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (lo > hi) throw new RangeError(`createRng.int: invalid range [${min}, ${max}]`);
    if (lo === hi) return lo;
    const span = hi - lo + 1;
    if (span <= 0x100000000) {
      const limit = Math.floor(0x100000000 / span) * span;
      let r = nextUint32();
      while (r >= limit) r = nextUint32();
      return lo + (r % span);
    }
    return lo + Math.floor(nextFloat() * span);
  };

  const bool = (trueProb = 0.5) => nextFloat() < trueProb;
  const pick = (items) => {
    if (!Array.isArray(items) || items.length === 0) {
      throw new RangeError('createRng.pick: expected non-empty array');
    }
    return items[int(0, items.length - 1)];
  };

  return {
    seed,
    nextUint32,
    nextFloat,
    int,
    bool,
    pick,
    fork: () => createRng(nextUint32()),
  };
}

export function resolveSeed(options = {}) {
  if (!options.ignoreEnv) {
    const envSeed = process.env.PROP_SEED;
    if (typeof envSeed === 'string' && envSeed.trim() !== '') {
      const lowered = envSeed.trim().toLowerCase();
      if (lowered === 'random' || lowered === 'rand') {
        return randomBytes(4).readUInt32BE(0);
      }
      return normalizeSeed(envSeed);
    }
  }
  if (options.seed !== undefined && options.seed !== null) {
    return normalizeSeed(options.seed);
  }
  if (typeof options.name === 'string' && options.name.length > 0) {
    return hashString32(options.name, DEFAULT_SEED);
  }
  return DEFAULT_SEED;
}

export function resolveRuns(options = {}) {
  if (!options.ignoreEnv) {
    const envRuns = process.env.PROP_RUNS;
    if (typeof envRuns === 'string' && envRuns.trim() !== '') {
      const parsed = Number.parseInt(envRuns.trim(), 10);
      if (Number.isInteger(parsed) && parsed > 0) return parsed;
    }
  }
  if (Number.isInteger(options.runs) && options.runs > 0) {
    return options.runs;
  }
  return DEFAULT_RUNS;
}

// --- Rose Tree & Integrated Shrinking ---

function* emptyShrink() {}

export function makeTree(value, shrink = emptyShrink) {
  return { value, shrink };
}

function treeMap(tree, fn) {
  return {
    value: fn(tree.value),
    *shrink() {
      for (const child of tree.shrink()) yield treeMap(child, fn);
    },
  };
}

function treeFilter(tree, pred, maxSkipDepth = 2) {
  return {
    value: tree.value,
    *shrink() {
      const seen = new Set();
      function* collect(node, depth) {
        for (const child of node.shrink()) {
          if (pred(child.value)) {
            const v = child.value;
            if (v === null || typeof v !== 'object') {
              if (seen.has(v)) continue;
              seen.add(v);
            }
            yield treeFilter(child, pred, maxSkipDepth);
          } else if (depth < maxSkipDepth) {
            yield* collect(child, depth + 1);
          }
        }
      }
      yield* collect(tree, 0);
    },
  };
}

function makeFlatMapTree(outerTree, innerTree, fn, subSeed, size) {
  return {
    value: innerTree.value,
    *shrink() {
      for (const shrunkOuter of outerTree.shrink()) {
        const nextInner = fn(shrunkOuter.value).generate(createRng(subSeed), size);
        yield makeFlatMapTree(shrunkOuter, nextInner, fn, subSeed, size);
      }
      for (const shrunkInner of innerTree.shrink()) {
        yield makeFlatMapTree(outerTree, shrunkInner, fn, subSeed, size);
      }
    },
  };
}

function makeOneOfTree(idx, chosenTree, gens, subSeed, size) {
  return {
    value: chosenTree.value,
    *shrink() {
      if (idx > 0) yield gens[0].generate(createRng(subSeed), size);
      for (const shrunk of chosenTree.shrink()) {
        yield makeOneOfTree(idx, shrunk, gens, subSeed, size);
      }
    },
  };
}

function makeIntTree(value, target) {
  return {
    value,
    *shrink() {
      if (value === target) return;
      const diff = value - target;
      yield makeIntTree(target, target);
      const emitted = new Set([target]);
      let step = Math.trunc(diff / 2);
      while (step !== 0) {
        const candidate = value - step;
        if (candidate !== value && !emitted.has(candidate)) {
          emitted.add(candidate);
          yield makeIntTree(candidate, target);
        }
        step = Math.trunc(step / 2);
      }
      const stepOne = value - Math.sign(diff);
      if (stepOne !== value && !emitted.has(stepOne)) {
        yield makeIntTree(stepOne, target);
      }
    },
  };
}

function makeArrayTree(itemTrees, minLength) {
  return {
    value: itemTrees.map((t) => t.value),
    *shrink() {
      const len = itemTrees.length;
      if (len > minLength) {
        const firstChunk = Math.floor(len / 2);
        if (minLength === 0) {
          yield makeArrayTree([], 0);
        } else if (len - firstChunk > minLength) {
          yield makeArrayTree(itemTrees.slice(0, minLength), minLength);
        }
        let chunk = firstChunk;
        while (chunk >= 1) {
          if (len - chunk >= minLength) {
            for (let start = 0; start + chunk <= len; start += chunk) {
              const next = itemTrees.slice(0, start).concat(itemTrees.slice(start + chunk));
              if (next.length >= minLength && next.length < len) {
                yield makeArrayTree(next, minLength);
              }
            }
          }
          chunk = Math.floor(chunk / 2);
        }
      }
      for (let i = 0; i < len; i += 1) {
        for (const shrunkItem of itemTrees[i].shrink()) {
          const next = itemTrees.slice();
          next[i] = shrunkItem;
          yield makeArrayTree(next, minLength);
        }
      }
    },
  };
}

function makeTupleTree(trees) {
  return {
    value: trees.map((t) => t.value),
    *shrink() {
      for (let i = 0; i < trees.length; i += 1) {
        for (const shrunkItem of trees[i].shrink()) {
          const next = trees.slice();
          next[i] = shrunkItem;
          yield makeTupleTree(next);
        }
      }
    },
  };
}

function makeRecordTree(keys, trees) {
  const buildValue = (ts) => {
    const obj = {};
    for (let i = 0; i < keys.length; i += 1) obj[keys[i]] = ts[i].value;
    return obj;
  };
  return {
    value: buildValue(trees),
    *shrink() {
      for (let i = 0; i < trees.length; i += 1) {
        for (const shrunkItem of trees[i].shrink()) {
          const next = trees.slice();
          next[i] = shrunkItem;
          yield makeRecordTree(keys, next);
        }
      }
    },
  };
}

function scaledMax(min, max, size) {
  if (max <= min) return min;
  const factor = Math.min(1, Math.max(0.2, size / 50));
  return Math.min(max, Math.max(min, min + Math.ceil((max - min) * factor)));
}

export function makeGen(generate) {
  const g = {
    generate,
    map(fn) {
      return makeGen((rng, size) => treeMap(g.generate(rng, size), fn));
    },
    flatMap(fn) {
      return makeGen((rng, size) => {
        const subSeed = rng.nextUint32();
        const outerTree = g.generate(rng, size);
        const innerTree = fn(outerTree.value).generate(createRng(subSeed), size);
        return makeFlatMapTree(outerTree, innerTree, fn, subSeed, size);
      });
    },
    filter(pred, maxTries = 64) {
      return makeGen((rng, size) => {
        for (let attempt = 0; attempt < maxTries; attempt += 1) {
          const tree = g.generate(rng, size);
          if (pred(tree.value)) return treeFilter(tree, pred);
        }
        throw new Error(`gen.filter: failed after ${maxTries} attempts`);
      });
    },
    noShrink() {
      return makeGen((rng, size) => makeTree(g.generate(rng, size).value));
    },
  };
  return g;
}

export const gen = {
  constant(value) {
    return makeGen(() => makeTree(value));
  },

  bool(trueProb = 0.5) {
    return makeGen((rng) => {
      const value = rng.bool(trueProb);
      return makeTree(value, function* () {
        if (value) yield makeTree(false);
      });
    });
  },

  int(min = 0, max = 100) {
    const lo = Math.ceil(min);
    const hi = Math.floor(max);
    if (lo > hi) throw new RangeError(`gen.int: invalid range [${min}, ${max}]`);
    const target = lo <= 0 && hi >= 0 ? 0 : (lo > 0 ? lo : hi);
    return makeGen((rng) => makeIntTree(rng.int(lo, hi), target));
  },

  float(min = 0, max = 1) {
    if (min > max) throw new RangeError(`gen.float: invalid range [${min}, ${max}]`);
    const target = min <= 0 && max >= 0 ? 0 : (min > 0 ? min : max);
    const makeFloatTree = (value, depth = 0) => ({
      value,
      *shrink() {
        if (value === target || depth >= 16) return;
        yield makeFloatTree(target, 16);
        const mid = target + (value - target) / 2;
        if (mid !== value && mid !== target) yield makeFloatTree(mid, depth + 1);
        const rounded = Math.trunc(value);
        if (
          rounded !== value
          && rounded >= min
          && rounded <= max
          && Math.abs(rounded - target) < Math.abs(value - target)
        ) {
          yield makeFloatTree(rounded, depth + 1);
        }
      },
    });
    return makeGen((rng) => makeFloatTree(min + rng.nextFloat() * (max - min), 0));
  },

  constantFrom(...values) {
    if (values.length === 0) throw new RangeError('gen.constantFrom: expected at least one value');
    return gen.int(0, values.length - 1).map((i) => values[i]);
  },

  oneOf(...gens) {
    if (gens.length === 0) throw new RangeError('gen.oneOf: expected at least one generator');
    if (gens.length === 1) return gens[0];
    return makeGen((rng, size) => {
      const idx = rng.int(0, gens.length - 1);
      const subSeed = rng.nextUint32();
      const chosenTree = gens[idx].generate(createRng(subSeed), size);
      if (idx === 0) return chosenTree;
      return makeOneOfTree(idx, chosenTree, gens, subSeed, size);
    });
  },

  array(itemGen, { minLength = 0, maxLength = 10 } = {}) {
    if (minLength < 0 || maxLength < minLength) {
      throw new RangeError(`gen.array: invalid length bounds [${minLength}, ${maxLength}]`);
    }
    return makeGen((rng, size) => {
      const hi = scaledMax(minLength, maxLength, size);
      const len = rng.int(minLength, hi);
      const trees = [];
      for (let i = 0; i < len; i += 1) trees.push(itemGen.generate(rng, size));
      return makeArrayTree(trees, minLength);
    });
  },

  uniqueArray(itemGen, { minLength = 0, maxLength = 8, key = (x) => x, maxTries = 64 } = {}) {
    const isUnique = (arr) => {
      const seen = new Set();
      for (const item of arr) {
        const k = key(item);
        if (seen.has(k)) return false;
        seen.add(k);
      }
      return true;
    };
    return makeGen((rng, size) => {
      const hi = scaledMax(minLength, maxLength, size);
      const targetLen = rng.int(minLength, hi);
      const trees = [];
      const seen = new Set();
      let tries = 0;
      while (trees.length < targetLen && tries < targetLen * maxTries + maxTries) {
        tries += 1;
        const t = itemGen.generate(rng, size);
        const k = key(t.value);
        if (!seen.has(k)) {
          seen.add(k);
          trees.push(t);
        }
      }
      if (trees.length < minLength) {
        throw new Error(`gen.uniqueArray: could only sample ${trees.length} unique values`);
      }
      return treeFilter(makeArrayTree(trees, minLength), isUnique, 1);
    });
  },

  tuple(...gens) {
    return makeGen((rng, size) => makeTupleTree(gens.map((g) => g.generate(rng, size))));
  },

  record(shape) {
    const keys = Object.keys(shape);
    const gens = keys.map((k) => shape[k]);
    return makeGen((rng, size) => makeRecordTree(keys, gens.map((g) => g.generate(rng, size))));
  },

  string({
    minLength = 0,
    maxLength = 20,
    alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 _-',
  } = {}) {
    const chars = Array.from(alphabet);
    if (chars.length === 0) throw new RangeError('gen.string: alphabet must be non-empty');
    return gen
      .array(gen.int(0, chars.length - 1), { minLength, maxLength })
      .map((indices) => indices.map((i) => chars[i]).join(''));
  },
};

// --- Property Runner & Failure Formatting ---

function formatFailureMessage({ name, runIndex, seed, shrinkSteps, counterexample, error }) {
  const label = name ? ` (${name})` : '';
  const errMsg = error instanceof Error ? (error.message || String(error)) : String(error);
  const formattedVal = inspect(counterexample, { depth: 6, maxArrayLength: 40, maxStringLength: 400 })
    .split('\n')
    .map((line) => `  ${line}`)
    .join('\n');
  return [
    `Property failed${label} on run ${runIndex} (shrunk ${shrinkSteps} times)`,
    `Reproduce with: PROP_SEED=${seed}`,
    'Minimal counterexample:',
    formattedVal,
    `Error: ${errMsg}`,
  ].join('\n');
}

function normalizeRunOptions(options = {}) {
  return {
    seed: resolveSeed(options),
    numRuns: resolveRuns(options),
    maxShrinks: Number.isInteger(options.maxShrinks) && options.maxShrinks >= 0
      ? options.maxShrinks
      : DEFAULT_MAX_SHRINKS,
    maxSize: Number.isInteger(options.maxSize) && options.maxSize > 0
      ? options.maxSize
      : DEFAULT_MAX_SIZE,
  };
}

function sizeForRun(index, numRuns, maxSize) {
  return numRuns <= 1 ? maxSize : Math.max(1, Math.round(((index + 1) / numRuns) * maxSize));
}

function evaluateSync(predicate, value) {
  try {
    const res = predicate(value);
    if (res && typeof res.then === 'function') {
      throw new TypeError('Async predicate requires assertPropertyAsync / checkPropertyAsync.');
    }
    if (res === false) return { ok: false, error: new Error('Property predicate returned false') };
    return { ok: true, error: null };
  } catch (error) {
    if (error instanceof TypeError && error.message.includes('assertPropertyAsync')) throw error;
    return { ok: false, error };
  }
}

async function evaluateAsync(predicate, value) {
  try {
    const res = await predicate(value);
    if (res === false) return { ok: false, error: new Error('Property predicate returned false') };
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error };
  }
}

function shrinkTreeSync(initialTree, initialError, predicate, maxShrinks) {
  let bestTree = initialTree;
  let bestError = initialError;
  let shrinkSteps = 0;
  let shrinkAttempts = 0;
  while (shrinkAttempts < maxShrinks) {
    let improved = false;
    for (const candidate of bestTree.shrink()) {
      if (shrinkAttempts >= maxShrinks) break;
      shrinkAttempts += 1;
      const verdict = evaluateSync(predicate, candidate.value);
      if (!verdict.ok) {
        bestTree = candidate;
        bestError = verdict.error;
        shrinkSteps += 1;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return { counterexample: bestTree.value, error: bestError, shrinkSteps, shrinkAttempts };
}

async function shrinkTreeAsync(initialTree, initialError, predicate, maxShrinks) {
  let bestTree = initialTree;
  let bestError = initialError;
  let shrinkSteps = 0;
  let shrinkAttempts = 0;
  while (shrinkAttempts < maxShrinks) {
    let improved = false;
    for (const candidate of bestTree.shrink()) {
      if (shrinkAttempts >= maxShrinks) break;
      shrinkAttempts += 1;
      const verdict = await evaluateAsync(predicate, candidate.value);
      if (!verdict.ok) {
        bestTree = candidate;
        bestError = verdict.error;
        shrinkSteps += 1;
        improved = true;
        break;
      }
    }
    if (!improved) break;
  }
  return { counterexample: bestTree.value, error: bestError, shrinkSteps, shrinkAttempts };
}

function throwPropertyError(result) {
  const err = new Error(result.failureMessage, { cause: result.error });
  err.seed = result.seed;
  err.counterexample = result.counterexample;
  err.shrinkSteps = result.shrinkSteps;
  throw err;
}

export function checkProperty(generator, predicate, options = {}) {
  const { seed, numRuns, maxShrinks, maxSize } = normalizeRunOptions(options);
  const rng = createRng(seed);
  for (let i = 0; i < numRuns; i += 1) {
    const tree = generator.generate(rng, sizeForRun(i, numRuns, maxSize));
    const verdict = evaluateSync(predicate, tree.value);
    if (!verdict.ok) {
      const shrunk = shrinkTreeSync(tree, verdict.error, predicate, maxShrinks);
      return {
        ok: false,
        seed,
        runs: i + 1,
        numRuns,
        originalCounterexample: tree.value,
        counterexample: shrunk.counterexample,
        shrinkSteps: shrunk.shrinkSteps,
        error: shrunk.error,
        failureMessage: formatFailureMessage({
          name: options.name,
          runIndex: i + 1,
          seed,
          shrinkSteps: shrunk.shrinkSteps,
          counterexample: shrunk.counterexample,
          error: shrunk.error,
        }),
      };
    }
  }
  return { ok: true, seed, runs: numRuns, numRuns, counterexample: null, shrinkSteps: 0, error: null, failureMessage: null };
}

export function assertProperty(generator, predicate, options = {}) {
  const result = checkProperty(generator, predicate, options);
  if (!result.ok) throwPropertyError(result);
  return result;
}

export async function checkPropertyAsync(generator, predicate, options = {}) {
  const { seed, numRuns, maxShrinks, maxSize } = normalizeRunOptions(options);
  const rng = createRng(seed);
  for (let i = 0; i < numRuns; i += 1) {
    const tree = generator.generate(rng, sizeForRun(i, numRuns, maxSize));
    const verdict = await evaluateAsync(predicate, tree.value);
    if (!verdict.ok) {
      const shrunk = await shrinkTreeAsync(tree, verdict.error, predicate, maxShrinks);
      return {
        ok: false,
        seed,
        runs: i + 1,
        numRuns,
        originalCounterexample: tree.value,
        counterexample: shrunk.counterexample,
        shrinkSteps: shrunk.shrinkSteps,
        error: shrunk.error,
        failureMessage: formatFailureMessage({
          name: options.name,
          runIndex: i + 1,
          seed,
          shrinkSteps: shrunk.shrinkSteps,
          counterexample: shrunk.counterexample,
          error: shrunk.error,
        }),
      };
    }
  }
  return { ok: true, seed, runs: numRuns, numRuns, counterexample: null, shrinkSteps: 0, error: null, failureMessage: null };
}

export async function assertPropertyAsync(generator, predicate, options = {}) {
  const result = await checkPropertyAsync(generator, predicate, options);
  if (!result.ok) throwPropertyError(result);
  return result;
}
