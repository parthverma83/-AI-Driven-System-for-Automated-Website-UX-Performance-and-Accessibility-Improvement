// Background jobs that generate an audit's AI summary.
//
// /analyze returns as soon as the audit is done, with ai: { status: 'pending',
// jobId }. The model runs here in the background (one job at a time, since a
// local model on CPU slows down sharply when run in parallel) and the
// frontend polls GET /ai-summary/:jobId until the job is done or failed.

const crypto = require('node:crypto');

const JOB_TTL_MS = 15 * 60 * 1000;
const MAX_JOBS = 500;
const MAX_WAITING = 20;

function createAiJobs(llm) {
  const jobs = new Map();
  let queue = Promise.resolve();
  let waiting = 0;

  function prune() {
    const now = Date.now();
    for (const [id, job] of jobs) {
      if (now - job.createdAt > JOB_TTL_MS) jobs.delete(id);
    }
    while (jobs.size > MAX_JOBS) jobs.delete(jobs.keys().next().value);
  }

  const view = job => ({
    status: job.status,
    jobId: job.id,
    provider: job.provider,
    model: job.model,
    ...(job.status === 'done' && { summary: job.summary, topPriority: job.topPriority }),
    ...(job.status === 'failed' && { error: job.error }),
  });

  // Start summarizing `audit`. Resolves to the pending job view, or null if
  // no AI provider is available. `onSettled(view)` runs when the job ends.
  async function start(audit, onSettled = () => {}) {
    const target = await llm.resolve();
    if (!target) return null;
    if (waiting >= MAX_WAITING) {
      return { status: 'failed', provider: target.provider, model: target.model, error: 'AI queue is full' };
    }

    prune();
    const job = {
      id: crypto.randomUUID(),
      status: 'pending',
      provider: target.provider,
      model: target.model,
      createdAt: Date.now(),
    };
    jobs.set(job.id, job);

    waiting++;
    queue = queue
      .then(async () => {
        try {
          const { summary, topPriority } = await llm.summarize(audit, target);
          Object.assign(job, { status: 'done', summary, topPriority });
        } catch (err) {
          const reason = err.name === 'TimeoutError' ? 'the model took too long' : err.message;
          console.warn(`⚠️  AI summary failed (${target.provider} ${target.model}): ${reason}`);
          Object.assign(job, { status: 'failed', error: 'AI summary could not be generated' });
        }
      })
      .finally(() => {
        waiting--;
        try {
          onSettled(view(job));
        } catch {}
      });

    return view(job);
  }

  function get(id) {
    const job = jobs.get(id);
    return job ? view(job) : null;
  }

  return { start, get, idle: () => queue };
}

module.exports = { createAiJobs };
