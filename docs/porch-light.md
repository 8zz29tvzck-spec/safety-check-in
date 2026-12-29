# Porch light: design and plan

Chosen 29 December 2026 from three looks (Porch light, Kitchen calendar, Clear line).

**Idea.** The door is lit while all is well. A missed check-in turns the screen to night and the door goes dark until the person checks in. The last five minutes turn deep red. Red is kept for warnings and for asking for help.

**For.** Adults who live alone or want someone to notice if they go quiet, and their contacts. They may be stressed, older or in a hurry, and are often one-handed.

**Does not change.** Alert steps, timers, message wording, accounts, contacts, running cost. The public prototype follows the look and never connects to the server.

## Colours

| Use | Colour |
|---|---|
| Day sky, wall, ink | `#CDE8E4`, `#0F4F4C`, `#0E3130` |
| Lit door and "I'm OK" | `#FFCB45` |
| Night sky, wall | `#1A2247`, `#0C1230` |
| Last warning sky, wall | `#7D1B16`, `#3D0F0D` |
| Help and destructive actions | `#A3231C` |

Type is Figtree. Sizes follow the phone's own text size, up to 28px, and "Larger text" adds a quarter.

## Plan

1. Server, read only additions, each with a test: an optional phone number shown to a contact during an alert, and why an alert ended (`clear`).
2. `style.css`: the colours and shapes above, as variables set by a class on `body` (`night`, `last`).
3. `app.client.js`: home, missed, alerted and checked in screens; tabs; Back; grouped Settings; PIN typed twice, with Show; plain first screen.
4. `contact.html` and `contact.client.js`: separate advice for a call for help, reply buttons in reach, a Call button, and an ending that says the person is safe.
5. Prototype: same colours, home and missed screens. Icons to match.
6. Checks: all server tests; every screen at 390, 375 and 320 wide and with large text; contrast; both sides of a full alert.
