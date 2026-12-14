---
title: "Round-Robin Job Scheduler"
date: 2026-02-04
summary: >-
  A fair scheduler for systems that process user-submitted jobs in the
  background, so a 50-task job can't make a 5-task job wait until it finishes.
  Jobs sit in a rotating queue, and a fixed pool of workers takes one task at
  a time from the front. The design uses a Redis-style rotating list; the
  interactive demo, which runs it side by side with plain FIFO, is plain HTML
  and JavaScript.
stack: [JavaScript, HTML, CSS]
demo: https://rayy1218.github.io/round-robin-job-scheduler/demonstration.html
code: https://github.com/rayy1218/round-robin-job-scheduler
---

Submit a job with 50 tasks, then a job with 5 tasks a moment later. With a plain first-in-first-out queue, the small job waits for the whole big one to finish before it gets a worker. Nothing is broken. Every worker is busy, throughput is as high as it can be. But anyone who submitted the small job is looking at a screen that doesn't move.

This is a small scheduler that fixes that. Each job takes turns, so the small job finishes while the large one is still running. There is a [live demo](https://rayy1218.github.io/round-robin-job-scheduler/demonstration.html) that runs both strategies on the same jobs, and the [code and write-up](https://github.com/rayy1218/round-robin-job-scheduler) are on GitHub.

## The problem

The issue is called head-of-line blocking. A FIFO queue treats the job as the unit of work, so the first job to arrive owns the workers until it is done. In the write-up I drew it like this:

```
Without Round-Robin:
Large Job (50 tasks) ███████████████████████████.....
Small Job (5 tasks)  ···························█████

Small job waits until large job completes entirely
```

I wanted to deal with that without making the system do any less work. Resource use is already high in the FIFO case. What is poor is how it feels to the people with small requests: they wait in proportion to somebody else's job, not their own.

## What it does

You submit jobs, each made of some number of tasks. A fixed pool of workers (12 in the design and in the demo) processes tasks. The scheduler guarantees that every job in the queue keeps making progress, whatever its size or whenever it arrived.

With round-robin the same two jobs look like this:

```
With Round-Robin:
Large Job (50 tasks) █·█·█·█·█·█·█·█·█·█·█·█·█·█·█·█·█
Small Job (5 tasks)  ·█·█·█·█·█

Small job completes while large job is still running
```

The demo lets you add jobs of 5, 20 or 50 tasks, start and reset the simulation, change the speed, and flip into a comparison mode that shows the round-robin scheduler next to a FIFO one. Each task gets a random duration (one can take up to three times as long as another), so the workers don't move in lockstep.

## The technical part: how the rotation stops one job taking every worker

There are three pieces: a queue of jobs, a pool of workers, and two events that connect them.

### The queue holds jobs, not tasks

The queue contains job IDs. It is a circular list. When a worker claims a task, it takes the job at the front of the queue (`LPOP`) and puts it straight back on the end (`RPUSH`), so the next worker sees the next job. A job leaves the queue when its last task finishes.

```
Initial:  [Job-A] → [Job-B] → [Job-C]

After a worker claims a task from A:
          [Job-B] → [Job-C] → [Job-A]

After a worker claims a task from B:
          [Job-C] → [Job-A] → [Job-B]
```

That is the whole idea. Because a job goes to the back every time a task is claimed, a large job can never hold the front of the line. If job A has 50 tasks and job B has 5, A and B alternate: A, B, A, B. B is gone after about ten task cycles, and A carries on alone for the rest.

Storing only IDs keeps the queue cheap. The job data lives elsewhere, so the queue stays small even with thousands of active jobs, and `LPOP` and `RPUSH` on a Redis-style list are constant time.

### The worker pool is capped, and slots are claimed atomically

Workers come from a fixed pool. The lifecycle of one worker is:

1. Claim a slot with an atomic increment.
2. Take a task from the job at the front of the queue.
3. Process it.
4. Release the slot with an atomic decrement.
5. Trigger the next worker if the queue isn't empty.

The atomic counter is what enforces the limit when several things try to start workers at once.

### Two events drive everything

The system is driven by two events:

| Event | Trigger | Action |
|---|---|---|
| JobCreated | A new job is submitted | Add it to the queue, spawn workers up to the limit |
| WorkerRelease | A task finishes | Free the slot, spawn the next worker if there is one to spawn |

Both end in the same check: spawn a worker if a slot is free and the queue has something in it. A new job can start immediately if the pool has room, and a finished task hands its slot to whoever is at the front. Since the queue rotates, that is a different job each time.

Each task also moves through a small set of states: pending, preparing once a worker has claimed it, running, and then either success or failure.

## What was hard, and what I'd change

The write-up lists the trade-offs, and they are real:

| Cost | Why | How it is kept small |
|---|---|---|
| Large jobs finish a little later | They now share workers with everyone else | The write-up estimates the overhead at typically under 5%; the repo has no benchmark behind that figure |
| More queue bookkeeping | Every task claim touches the queue | `LPOP` and `RPUSH` are O(1) on a Redis-style list |
| The queue tracks every active job | One ID per job | Only IDs are stored, not job data |

Total throughput is the same either way. The same tasks run on the same workers. Round-robin only changes the order in which they run, so the small job's wait becomes proportional to its own size instead of to the job ahead of it.

A few things I would be careful about if this were going near production:

- **Fairness is per job, not per user.** If one person submits twenty jobs, they get twenty turns in the rotation. The design treats every job as equal, so if you care about fairness between people, the rotation needs a second level.
- **Tasks are treated as equal.** Rotating after one task assumes tasks are about the same length. A job made of very slow tasks still takes more worker time than one made of fast ones. The demo gives each task a random duration, but it does not model wildly uneven ones.
- **The demo is a simulation.** It shows the ordering and the fairness. It does not talk to Redis, and the numbers it shows are about queue behaviour, not about real network or storage cost. The write-up draws the rotation after each task completes; the demo rotates when a worker claims a task (and again when it finishes), which is what lets several workers share one job. 
- **Failure handling is a state, not a policy.** A task can end up in the failed state, and the write-up doesn't describe retries, so a failed task simply stays failed.

## Try it

Open the [demo](https://rayy1218.github.io/round-robin-job-scheduler/demonstration.html), add a 50-task job and then a 5-task job, and switch on comparison mode. In the FIFO panel the small job sits and waits. In the round-robin panel it is done almost straight away. The source and the full write-up are in the [GitHub repo](https://github.com/rayy1218/round-robin-job-scheduler).
