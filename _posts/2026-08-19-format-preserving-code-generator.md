---
title: "Format-Preserving Code Generator"
date: 2026-08-19
summary: >-
  A way to issue unique, random-looking, fixed-length codes from a plain counter, without ever asking a database whether a code is already taken. It suits anything printed on a product, such as gift card codes, coupons or licence keys. The core is an unbalanced Feistel permutation with cycle walking, written in JavaScript and checked exhaustively for duplicates at short lengths and by sampling up to length 10, with an interactive demo.
stack: [JavaScript, Node.js, HTML, Canvas]
demo: https://rayy1218.github.io/format-preserving-code-generator/demonstration.html
code: https://github.com/rayy1218/format-preserving-code-generator
---

Say you need to issue a million gift card codes, eight characters each, over `[0-9a-z]`. No code may ever repeat, and no code may be guessable from the others. This project generates codes that meet both rules from a single counter, with zero storage lookups.

## The problem

The problem is the tension between those two rules. If you count upwards (`00000001`, `00000002`) uniqueness is free, but anyone holding one code can guess the next. If you pick at random, codes are unpredictable, but the only way to know a pick is unused is to ask storage whether it has been used. That puts a lookup on the write path of every code you issue.

The same tension appears in licence keys, coupons, referral links and any identifier printed on a physical product. The project is an attempt to get both properties without the lookup, and to prove it rather than assume it.

## What it does

You give it a key, a code length and a counter value. It returns a code. The same three inputs always return the same code, and a code decodes back to its counter value with no lookup.

```js
const FPE = require('./reference/fpe.js');

const key = 0xC0FFEE31;
const length = 8;

FPE.encode(key, length, 0);           // '0t0p3rpy'
FPE.encode(key, length, 1);           // '0y6lt304'
FPE.decode(key, length, '8fdaaqma');  // 2
```

The only state is one integer counter. The intended way to issue a batch is to reserve a range of the counter in one atomic step, and each worker generates from its own range without coordinating with the others. A retried worker regenerates identical codes, so retries are idempotent.

There is an [interactive demonstration](https://rayy1218.github.io/format-preserving-code-generator/demonstration.html) that puts every three-character code on screen at once and compares guess-and-check against this approach as the space fills up.

## The technical part

### Why guess-and-check gets expensive

If a share `ρ` of the code space is already issued, a random guess is free with probability `1 − ρ`, so you expect `1 / (1 − ρ)` attempts per code, and every attempt is a lookup.

| Space used | Lookups per code |
|---|---|
| 10% | 1.1 |
| 50% | 2 |
| 90% | 10 |
| 99% | 100 |

A system that is fine at launch gets slower as it succeeds, and it shows up as a slow curve rather than an error. There is also a second cost. Filling a space with random draws is the coupon collector's problem: draw exactly `N` times over `N` codes and you have covered only about 63% of them. Over the 45,656 three-character codes, drawing 45,656 times covered 63.25%, wasted 16,778 attempts, and performed 45,656 lookups. A permutation covers 100% with no lookups.

### The idea: deal from a shuffled deck

A shuffled deck is in random order, yet every card appears exactly once, and you never check the discard pile before dealing. So number every valid code from `0` to `N − 1`, keep one counter, and hand out card `k`.

You cannot store a shuffled deck of trillions of cards, but you do not need to. A permutation is a reversible function, and a reversible function cannot send two inputs to the same output. Build a reversible function from the counter to the code and the deck exists without being written down. Uniqueness stops being a question you ask storage and becomes a property of the arithmetic.

### Three stages

`encode` runs three stages, and `decode` runs them backwards.

**1. Ranking.** The counter runs over `[0, N)` where `N = 36^length − 10^length`. The subtraction removes codes that are entirely digits, so a code can never be mistaken for a plain number. Those codes are scattered through the space, so mapping the counter onto valid codes takes a short walk left to right: while every character so far has been a digit, choosing another digit leaves `36^rem − 10^rem` valid completions, otherwise all `36^rem`. That is at most `length × 36` operations regardless of how many codes exist.

**2. The permutation.** Split the value into two halves and run an unbalanced alternating Feistel network for eight rounds:

```
even rounds:  left  = (left  + f(round, right)) mod 36^u
odd rounds:   right = (right + f(round, left )) mod 36^v
```

Each round is an addition modulo a fixed size, so each round is undone by a subtraction. A composition of reversible steps is reversible. Making the network unbalanced means odd lengths need no special handling.

The guarantee does not depend on `f`. A weak, broken or constant `f` still gives a bijection. `f` only decides how random the output looks; the arithmetic decides that it is unique. That is the opposite of a hash-based scheme, where output quality and collision behaviour are the same property.

**3. Cycle walking.** The permutation covers every combination, including the all-digit ones stage 1 excluded. Instead of skipping them, permute again until the result lands in the valid set. Repeatedly applying a permutation until you land inside a subset is itself a permutation of that subset, so uniqueness survives. The chance of needing another pass is `(10/36)^length`, which is 2.1% at length 3 and about 1 in 100,000 at length 9.

## What was hard

The subtle part was a bug in my first version. I skipped stage 1 and fed the raw counter straight into the permutation, and it produced duplicate codes.

Cycle walking is a permutation of a subset only when its input already belongs to that subset. Feed it the full range and the excluded values get absorbed into their neighbours' walks. If `π(i)` happens to be an all-digit value, then encoding `i` walks past it and lands on `π²(i)`, and encoding `π(i)` starts from the all-digit value, walks once, and also lands on `π²(i)`. Two counters, one code.

I checked it exhaustively:

| Length | Counter values in | Distinct codes out | Collisions |
|---|---|---|---|
| 2 | 1,296 | 1,196 | 100 |
| 4 | 1,679,616 | 1,669,616 | 10,000 |

The collisions land on exactly `10^length`, one for every excluded value. At length 12 that works out to roughly 212 duplicate pairs per billion codes, which is rare enough to survive testing and fatal to a design whose whole point is that duplicates are impossible.

What made it easy to misread is that the output count was right. 1,669,616 distinct codes at length 4 is exactly `36^4 − 10^4`. The bug was not in what came out; the input mapping was many-to-one. Ranking the counter into the valid set first closes the set, and cycle walking becomes a permutation again.

`FPE.verify(key, length)` encodes every index in the domain, checks the result is a bijection onto the valid set, and round-trips each one. That is practical up to length 4 (1,669,616 encodes). Beyond that I sampled 300,000 consecutive indices at each of lengths 5 to 10: zero duplicates, zero round-trip failures.

## What I'd change, and the limits

The round function in the reference implementation is two 32-bit avalanche steps. It is fast and looks random, but it is not cryptographic: someone who collects enough issued codes could in principle recover the permutation and derive codes you have not issued. If that matters, replace `roundFn` with a keyed function such as HMAC-SHA256 or an AES block over `(round, input)`, and nothing else changes. If the code is only an identifier and something else authenticates the bearer, the cheap version is fine. The point is to decide deliberately.

Other limits:

- **Length 1 to 10 in JavaScript.** `36^10` fits inside the 2^53 exact-integer range and `36^11` does not. A language with true 64-bit integers reaches 12.
- **Short codes are enumerable regardless.** At length 3 there are only 45,656 codes. No permutation makes that unguessable; only a longer code does.
- **Changing the key reshuffles the deck.** Old codes stay valid but their indices stop resolving, so rotating keys means recording which key issued which range.
- **One counter per `(key, length)`.** Two counters over the same pair deal from the same deck and will collide.

The construction itself is not new. It is format-preserving encryption: cycle walking and the small-domain Feistel come from Black and Rogaway (2002), NIST SP 800-38G standardises FF1 and FF3, and Luby and Rackoff's 1988 result sits underneath all of it. What this repository adds is a worked implementation, exhaustive bijectivity checks for small domains, a fix for the excluded-value problem, and a visualisation of why the alternative degrades.

## Links

- [Interactive demonstration](https://rayy1218.github.io/format-preserving-code-generator/demonstration.html)
- [Source on GitHub](https://github.com/rayy1218/format-preserving-code-generator)
