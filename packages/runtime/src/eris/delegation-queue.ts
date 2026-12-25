/** A worker holds a place only while executing. A baton or a remote question can take as
 * long as the person needs. Resuming competes for the same four places as new work. */
import type { Store } from "../shell/state";
import type { Job, Waiting } from "./delegation-tasks";

const PARALLEL = 4;
type Reserve = (id: string) => Promise<void> | undefined;
const reservations = new WeakMap<Store, Reserve>();
export const reserveAnswer = (store: Store, id: string) => reservations.get(store)?.(id);

export function scheduler(
  store: Store,
  run: (job: Job) => Promise<void>,
  wait: (id: string, reason?: Waiting) => void,
) {
  const queue: Job[] = [];
  const running = new Set<Job>();
  const questions = new Map<string, Job>();
  const resumes = new Map<Job, () => void>();
  let open = true;
  const release = (job: Job) => {
    running.delete(job);
    questions.delete(job.row.id);
    pump();
  };
  const pump = () => {
    while (open && running.size < PARALLEL && queue.length) {
      const ready = queue.findIndex((job) => job.needs.every((dep) => dep.end));
      if (ready < 0) break;
      const [job] = queue.splice(ready, 1);
      if (!job) break;
      running.add(job);
      const resume = resumes.get(job);
      if (resume) {
        resumes.delete(job);
        wait(job.row.id);
        resume();
      } else
        void run(job).finally(() => {
          running.delete(job);
          pump();
        });
    }
    for (const job of queue) wait(job.row.id, "turn");
  };
  const resume = (job: Job) =>
    new Promise<void>((resolve) => {
      resumes.set(job, resolve);
      queue.push(job);
      pump();
    });
  reservations.set(store, (id) => {
    const job = questions.get(id);
    if (!job) return;
    if (running.has(job) || resumes.has(job)) return Promise.reject(new Error("Already answering"));
    return resume(job);
  });
  return {
    queue,
    pump,
    release,
    waiting: (job: Job) => queue.includes(job) && !resumes.has(job),
    park(job: Job) {
      // Called synchronously as pump starts a job. Let its loop admit the next
      // worker in order, otherwise the last sibling would ask for approval first.
      running.delete(job);
      return () => resume(job);
    },
    question(job: Job) {
      questions.set(job.row.id, job);
      running.delete(job);
      pump();
    },
    joined(job: Job) {
      running.add(job);
    },
    off() {
      open = false;
      reservations.delete(store);
      queue.length = 0;
      resumes.clear();
      questions.clear();
      running.clear();
    },
  };
}
