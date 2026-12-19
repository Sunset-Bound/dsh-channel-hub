// A bounded sweep joins overlapping ticks and isolates failures by slot.
export function createSweep(items, action, onError, width = 4) {
  let running,
    stopped = false;
  async function run() {
    let cursor = 0;
    async function worker() {
      while (!stopped && cursor < items.length) {
        const item = items[cursor++];
        try {
          await action(item);
        } catch (error) {
          onError(item, error);
        }
      }
    }
    await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
  }
  return {
    tick() {
      if (stopped) return Promise.resolve();
      return (running ??= Promise.resolve()
        .then(run)
        .finally(() => {
          running = undefined;
        }));
    },
    stop() {
      stopped = true;
    },
  };
}

// A forced refresh during a background read needs one fresh pass. All
// simultaneous manual callers await that pass, including after a failed read.
export function createRefresh(action) {
  let active, queued;
  function start(force) {
    const job = { force };
    job.promise = Promise.resolve()
      .then(() => action(force))
      .finally(() => {
        if (active === job) active = undefined;
      });
    active = job;
    return job.promise;
  }
  return function refresh(force = false) {
    if (queued) return queued;
    if (!active) return start(force);
    if (!force || active.force) return active.promise;
    function follow() {
      queued = undefined;
      return start(true);
    }
    return (queued = active.promise.then(follow, follow));
  };
}
