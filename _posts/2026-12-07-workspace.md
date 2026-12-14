---
title: "Workspace"
date: 2026-12-07
summary: >-
  A native terminal app for running several Claude Code agents at once. Each
  tab becomes a card that shows whether its agent is working, waiting for me,
  asking a question, done or stopped, and a small local tracker keeps the work behind the agents
  in one place. Written in Rust with GPUI and alacritty_terminal.
stack: [Rust, GPUI, alacritty_terminal, Linux]
---

I run several Claude Code sessions at the same time. One writes a migration, one fixes tests, one drafts a mockup. In an ordinary terminal they all look the same, so I kept switching tabs to find the one that was waiting for me. Workspace is a terminal app that fixes that: each tab shows what its agent is doing, so a glance at the sidebar tells me where to go next.

## Why I built it

Two problems, really.

The first is the one above: with several agents running, the question is always "which one needs me?", and a plain terminal can't answer it.

The second is the work around the sessions. Notes from a meeting live in one place, the branch in another, the merge request in the browser, and the deploy steps in my head. I wanted one window for the agents and for the work they produce.

## What it does

![Workspace: vertical tabs, the view bar and a terminal](/assets/posts/workspace/terminal.png)

It is one Rust desktop app with no web view. The pieces:

| Piece | What it does |
|---|---|
| Agent-aware tabs | A tab running Claude Code becomes a card with a small pixel scene: working, waiting for me, asking a question, done, asleep or stopped. The topic of the conversation becomes the tab title. After a restart, each tab resumes its own conversation. |
| A real terminal | Built on `alacritty_terminal` with a real PTY: selection, links, mouse reporting for vim and tmux, find in the scrollback. |
| Changes | A small local tracker for the work behind the agents. A change moves from a raw note, through a digest (Claude drafts the summary, tasks and deploy steps for me to approve), to shipped and done. |
| Claude Code integration | A `workspace` CLI and Claude Code hooks. A conversation bound to a change gets that change as context, and Claude ticks tasks and records decisions as it works. |
| Reviews | GitLab merge requests through the `glab` CLI, with pipeline state, approvals and unresolved threads. I can read the diff in the app, approve, or check one out into a new tab. |
| Hold to confirm | Merging, or dropping a change, is a button you hold. A fill grows while you hold, and letting go cancels. |
| Keyboard first | A "Go to" palette reaches every view, tab, change and action. |

The tab cards are the answer to the first problem, so the rest of this post is about how they work.

## How the app knows what an agent is doing

Claude Code has no API for "what state are you in". But it already writes files while it runs, and those files are enough.

Each running Claude Code process writes a small JSON session file named after its process ID, under `~/.claude/sessions/`. It holds the conversation ID, the working folder, and a `status`: `busy` (or `shell`, when a background command still runs) means working, `waiting` means it needs me, and anything else is idle. The conversation itself is saved as a transcript, one JSON line per message.

So the job is to match files to tabs, then read them. Once a second, for each tab:

1. List the session files. Skip any whose process is gone. Skip any whose recorded start time does not match the process now using that PID, because PIDs get reused and an old file must not attach to a new, unrelated process.
2. From each remaining process, walk up the parent chain through `/proc/<pid>/stat` until you reach the tab's shell. If it is not an ancestor, it belongs to another tab. If several qualify, the one nearest to the shell wins.
3. Map the file's `status` to a state.

In pseudo-code:

```text
for file in session_files {
    if !process_alive(file.pid) { continue }
    if file.proc_start != start_time_of(file.pid) { continue } // PID was reused
    let steps = parent_steps(file.pid, tab_shell_pid);          // 0 = not below this shell
    if steps > 0 && steps < best_steps {
        best = (steps, state_from(file.status));
    }
}
```

That gives three states: working, waiting for me, idle. The others are kinds of idle that need a second look:

| State | How it is told apart |
|---|---|
| Asks | Claude's last reply ends with a question (its last character, after closing Markdown and quotes, is `?`). It stays until I answer. |
| Done | The turn ended while the tab was not on screen. It turns into plain idle when I open the tab. |
| Asleep | Idle for 30 minutes or more. |
| Stopped | The last message in the transcript is an API error, a usage limit, or my own interrupt. The next prompt clears it. |

When more than one applies, Stopped beats Asks, Asks beats Done, and Done beats Asleep. The transcript also supplies the card's title: the name from `/rename` if there is one, then the title Claude Code made, then the first prompt.

Two details keep this cheap. The transcript is read incrementally: each second only the lines added since the last read are parsed, so a long conversation costs no more than a short one. And the pixel scenes animate only while their frame changes, so an idle tab costs nothing to draw.

## What was hard

- **Rendering a terminal in GPUI.** The grid is drawn on a canvas from `alacritty_terminal`'s renderable content, in runs of same-styled cells. Wide characters, the inverse-colour block cursor, selection and find highlights all have to land in one frame. Find matches are filtered to the visible lines first, so searching a long scrollback stays fast.
- **Two writers, one store.** The app and the CLI that Claude calls share a store of plain JSON files. Each write takes a file lock, reads the file again and replaces it atomically, so neither overwrites the other. The UI waits at most half a second for the lock and backs off; the CLI waits as long as it needs. A file that doesn't parse is shown as unreadable and never overwritten.
- **Slow things off the UI thread.** `git` reads, `glab` calls (with timeouts and process-group kills) and file copies all run in the background, so the interface never waits on them.
- **Hold-to-confirm as a tested state machine.** Press, drain and focus loss are a small pure module with unit tests. The button only renders its state.

The suite has 650+ tests, including some that start a real shell on a PTY and type into it, and a fake `glab` script that records its calls.

## Limits

The state detection reads files that Claude Code writes for its own use, not a documented interface, so a change to their format is the first thing that would break it. The macOS and Windows builds are a client only: the window and its views, without shells of their own. Connecting them to the Linux machine is the next step.

## About this post

Workspace is in a private repository, so there is no code link or demo here. This is a write-up of what it does and how. I designed it and built it together with Claude Code, the tool it is made for: I set the product direction and the architecture and reviewed every change, and Claude wrote much of the code. I use it as my daily terminal.
