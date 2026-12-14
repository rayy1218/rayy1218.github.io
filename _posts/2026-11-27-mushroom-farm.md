---
title: "Mushroom Farm"
date: 2026-11-27
summary: >-
  A farm-management app for a small mushroom farm in lowland Malaysia. It reads
  each grow room's sensors over Modbus, runs the fans, humidifier, dehumidifier,
  aircon and lights to keep the room inside the crop's bands, and also covers
  daily tasks, harvests, costs and profit. A device simulator and a room-physics
  simulation let me test the control logic without hardware. Node.js, SQLite
  and Modbus TCP, with no npm dependencies.
stack: [Node.js, SQLite, Modbus, Server-Sent Events, Docker]
demo: https://rayy1218.github.io/mushroom-farm/
code: https://github.com/rayy1218/mushroom-farm
---

A mushroom grow room has a narrow comfortable range. The app's default band is 21 to 23 °C, 85 to 95 % relative humidity, and CO₂ between 600 and 750 ppm, with outdoor air at about 420. In lowland Malaysia the outside is 25 to 33 °C with a dew point near 24 °C, so the room fights the weather all day. If it drifts out of band for a few hours, a crop can be lost, and nobody may notice until morning.

Mushroom Farm is the app I built for that problem. It reads every room every five seconds, switches the machines to keep the room in band, raises alarms when it can't, and tells the team what to do each day.

![The Overview: four rooms with temperature, humidity and CO2 against the crop's bands](/assets/posts/mushroom-farm/overview.png)

## What problem it solves

The README is written for the farm owner first. These are the problems it is organised around:

| Problem | What the app does |
|---|---|
| A room runs too hot, dry or stuffy for hours | Controls fans, humidifier, dehumidifier, aircon and lights against bands that depend on the crop and its stage |
| Nobody notices until morning | Alarms on every page, and optionally a Telegram message. A room out of band turns Serious after 30 minutes and Critical past the crop's own limits |
| Workers forget tasks | A Today page per room and stage, ticked off on a phone |
| Nobody knows what a kilogram costs | Energy, water, harvests, costs and sales roll up into profit per run and per kg |

The farm's plan is to grow cool-climate crops like lion's mane in the hot lowlands, against highland growers and imports; the simulator exists partly to decide whether that pays. The app is built for that one farm, not for sale. The owner and the workers each sign in, on a desk or a phone. Workers see no money and can't change settings.

![A room's Now tab: readings against bands, the machines as they run, the crop's progress](/assets/posts/mushroom-farm/room.png)

The readings in the screenshots come from the device simulator.

## What it does

Climate control is the first module and the one everything else hangs off. On top of it sit harvest records, batches, inventory, sales and costs, runs (one crop cycle in one room), an Economics page that compares the farm's month with other ways to get the same crop, and printable sheets and CSV exports for paperwork. Every money record keeps its history and is voided rather than deleted.

It is one Node process with one SQLite file. There is no build step, and no npm packages on the server or in the browser: plain ES modules, the built-in `node:sqlite`, and `node:test` for tests. The server sends `web/` as it is. It runs on any PC that stays on, or on a free cloud VM, with no database server to install.

## The technical part: the control loop

The loop has four steps, repeated every poll interval (5 seconds by default).

1. **Poll.** `poller.js` reads every wired sensor and machine through a Modbus TCP gateway. Each gateway is polled at the same time, so a silent one doesn't slow the other rooms. A temperature and humidity probe is a function 04 read of two registers (values times 10, temperature signed). The CO₂ sensor is function 03, one register. The relay module is coils, written with function 05, and the aircon gateway is holding registers.
2. **Decide.** `decide()` in `controller.js` takes the room's bands, the controller's remembered state (is an air exchange running and since when, which side of its band the humidifier and dehumidifier are on), the latest readings, any sensor faults and the time, and returns the commands the room should have plus a plain-text reason for each. It is a pure function: no clock, no I/O, everything arrives as arguments.
3. **Protect.** `protect()` then takes what was decided and what is currently commanded, and holds back changes that would hurt a machine. The dehumidifier's compressor gets three minutes on and three off. The aircon changes command at most once every two minutes. The humidifier and dehumidifier are never on together. When a machine is held, the reason text says why and for how long: "Dehumidifier waits: minimum off time, 2 min 10 s to go".
4. **Send.** The controller sends only the differences, and re-sends if a machine doesn't follow.

### Why decide() is pure

Because `decide()` has no side effects, I can call it from anywhere with a made-up room and check what it does. The reason texts come out of the same function, so the screen explains every switch ("Fresh air: no air exchange for 15 min, fans on for 1 min") instead of showing a machine silently toggling.

It handles more than "above the band, turn it on":

- CO₂ is a band with a start and a stop point for air exchange, with a safety level above it.
- Outdoor air counts. An outdoor probe lets the controller use outside air for free cooling or drying when it is cooler or drier than the room, measured as absolute humidity so a cool, wet evening doesn't make things worse. Cooling starts when the outside is 2 °C cooler and stops at 1 °C, so it doesn't flap on the edge.
- A fresh-air run happens at least every N minutes even if CO₂ looks fine, and waits a little if the outside is much wetter or hotter than the room.
- Faulty sensors have fallbacks: if the CO₂ sensor is faulty, the exchange runs on a timer (10 minutes on, then a rest of 20 minutes or the fresh-air interval, whichever is shorter); if the humidity probe is faulty, the humidifier cycles 10 minutes on and 10 off.

One comment in the code records that a one-minute humidifier hold was too long, because a container's humidifier added 4 to 6 % RH in that minute and the room went over the band each time, so the hold is now 15 seconds.

### The simulation bench

So the whole thing can be tried before any hardware exists, there are two simulators.

**The device simulator** (`device/`) is a Modbus TCP server with a control page. It plays the sensors, relays and aircon, with a single-zone room model behind them: air temperature, water content and CO₂, plus thermal mass and surface moisture, because walls and blocks soak up and release heat and water. It models the aircon's capacity changing with a wetter room or a hotter day, and an intake filter that clogs. The farm app talks to it exactly as it would to a real gateway. For development, `npm run device` and `npm start` in two terminals give a running farm with no hardware.

**The room simulation** (`server/simulate.js`) uses the same air model in a worker thread, stepping 10 seconds at a time. At each step it calls the same `decide()` and `protect()` the live controller uses, with ideal sensors and machines that follow immediately. So a simulated day tests the real control code, not a copy of it. It answers owner questions like "would this room hold its band in a hot week?" and, through Suggest machines, "what size aircon does this room need?" before anything is bought.

![The Today page on a phone: tasks grouped by room and time of day](/assets/posts/mushroom-farm/today-phone.png)

## What was hard

- **Control that doesn't chatter.** Most of `controller.js` is not the band comparison; it is hold times, hysteresis and the interactions between machines. The humidifier and dehumidifier fight each other, the aircon is also dehumidifying, and outside air changes the answer for both.
- **A model good enough to trust but cheap to run.** The simulation calls `decide()` for every step. The code has a note that Intl number formatting in the reason text made simulations many times slower, so CO₂ formatting there is done by hand.
- **Gateways fail.** One gateway outage is one alarm, not one alarm per machine, and cleared alarms fold away.

## What I'd change

The simulator is a single-zone model, so a long room with the aircon at one end and the door at the other has gradients it can't show. What's planned next is on the record-keeping side: contamination records and the rest of the myGAP paperwork.

## Links

The live demo is at [rayy1218.github.io/mushroom-farm](https://rayy1218.github.io/mushroom-farm/), and the source is on [GitHub](https://github.com/rayy1218/mushroom-farm). The README covers running it with Docker or on a cloud VM, and lists the Modbus registers each device uses.
