# Lennify Arcade

Free browser games for the phone, made by Lennify44. No install, no ads, no purchases.

**Play: https://lennify44.github.io/arcade/**

On iPhone: open a game in Safari, tap Share, then "Add to Home Screen" to get it as an app icon.

## Games

| Game | What it is |
|---|---|
| [Rooftop Roulette](https://lennify44.github.io/arcade/rooftop-roulette/) | A rooftop freerunning game with roulette wheels, slots, bosses, pests and a shop. |
| [Pigeon Revenge](https://lennify44.github.io/arcade/pigeon-revenge/) | Play a pigeon and snatch hats, fries and phones from the runners below. |
| [Elevator Roulette](https://lennify44.github.io/arcade/elevator-roulette/) | Ride up a tower, win a mini-game on every floor and cash out before the cable snaps. |
| [Volcano Bingo](https://lennify44.github.io/arcade/volcano-bingo/) | Tap the lava rocks that are on your bingo card, defuse the bombs, pick hotter cards. |
| [Room 404](https://lennify44.github.io/arcade/room-404/) | An escape room: get out of the hotel room that does not exist before checkout at noon. |
| [Rogue Ball](https://lennify44.github.io/arcade/rogue-ball/) | You are the roulette ball: drop into the called pocket, but win quietly or security throws you out. |
| [Weather Machine](https://lennify44.github.io/arcade/weather-machine/) | Be the weather above a tiny hill town where the neighbours all want something different. |
| [Crane Climb](https://lennify44.github.io/arcade/crane-climb/) | Wall-jump up a skyscraper under construction, dodge falling tools and stay ahead of the dust storm. |
| [Echo Run](https://lennify44.github.io/arcade/echo-run/) | Freerun the rooftops in a blackout: clap, and the echo draws the roofs for a moment. |
| [Shutter Run](https://lennify44.github.io/arcade/shutter-run/) | A parkour photographer: freerun the rooftops and catch birds and fireworks at their best moment, mid-jump. |
| [Skybreaker](https://lennify44.github.io/arcade/skybreaker/) | Tap to dash, smash a drone to get your dash back, chain them into the sky before the storm eats you. |
| [Airborne](https://lennify44.github.io/arcade/airborne/) | The sky keeps moving: run and jump across floating islands, stomp drones and never let the storm catch you. |
| [Sushi Empire](https://lennify44.github.io/arcade/sushi-empire/) | Roll sushi, open storefronts from a market stall to a space station, hire managers and build an empire. |
| [Deflector](https://lennify44.github.io/arcade/deflector/) | Swing the shield around your core, bounce the bots' shots back and blow them up. Perfect parries hit twice as hard. |
| [Paper Plane Post](https://lennify44.github.io/arcade/paper-plane/) | Fly paper planes across a street canyon into the lit windows before your inbox overflows. |
| [Magnet Core](https://lennify44.github.io/arcade/magnet-core/) | Drag your magnet core through a junkyard, grow a blob of scrap, ram the robots and blow it all up. |
| [Layer Up](https://lennify44.github.io/arcade/layer-up/) | An incremental where every new currency is a new game: a bazaar, a mine, a storm, a lab, a star port, a black hole and a greenhouse, each with its own little living scene. |
| [Demolition Day](https://lennify44.github.io/arcade/demolition-day/) | Swing a two-tonne ball from a crane, knock out the ground floor and let gravity flatten the rest before the clock runs out. |
| [Crash School](https://lennify44.github.io/arcade/crash-school/) | Teach artificial brains to drive: they crash, the best ones have children, and after a few hundred generations they break the track record. |
| [Fire Escape](https://lennify44.github.io/fire-escape/) | Lennify's hard platformer (own repo: [fire-escape](https://github.com/lennify44/fire-escape)). |

Scores and saves stay in your browser. The world leaderboards and the feedback button talk to a small Cloudflare Worker.

## Folders

Every game is one self-contained `index.html` in its own folder (no libraries, no build step needed to play).
The one exception is Crash School: it is 3D and ships [three.js](https://threejs.org) (MIT licence) next to its own modules.
`index.html` at the top is the Arcade itself, `feedback.js` adds the feedback button to every game.
Old links (`lennify44.github.io/rooftop-roulette/...`) forward here.
