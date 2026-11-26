_Written by hand from the console log of the final run (Hackney + Brixton, 119 candidates found, 115 passed the metadata shortlist). The run's own `run.json` summary was not saved: Gemini prepay credit ran out partway through, so the venues after about the twelfth were **not judged** and are not counted below. Nothing here is estimated: every line is from the log._

### Funnel (final run)

| Stage | Venues |
|---|---|
| Candidates found by Places search | 119 |
| Passed the metadata shortlist (not chains, enough reviews, can be contacted…) | 115 |
| Fully judged before the credit ran out | 12 |
| Got a frame that passed the frontage gate | 2 (Running Late Coffee, Urban Social Coffee) |
| Passed the composite quality gate (**delivered**) | **1 / 3** |

### Every venue that was judged

| Venue | Outcome | Main reasons |
|---|---|---|
| **Running Late Coffee** | **Delivered** (Street View, generative) | first Street View panorama: only 0.7 m free pavement / door too small; second panorama: accepted; composite passed on try 1 |
| Urban Social Coffee-Hackney | Frame OK (Google photo), composite rejected after 4 tries | fidelity 5–6/10, scale 4–5/10, perspective 5/10, shadow 4–5/10, lighting 5/10 |
| Down to Earth | No usable frame | frontage already dressed (planters present), door too small or occluded, faces visible |
| sevente | No usable frame | facade too oblique (about 72°), entrance occluded, already dressed, faces visible |
| Only The Brave | No usable frame | Street View could not locate the door; photos already dressed or door not visible |
| sons | No usable frame | entrance not visible in Google photos |
| Specialty Cafetiere | No usable frame | door too small in frame, facade too oblique; website images not facades |
| Bean's Café | No usable frame | Street View could not locate the door; photos oblique or already dressed |
| Bad Coffee | No usable frame | entrance occluded, already dressed, faces visible |
| Drupe Cafe • Broadway Market | No usable frame | door too small, only 0.6 m free pavement |
| Rocola Studio | No usable frame | facade too oblique (55–65°), door not visible |
| Ornella | No usable frame | door could not be located; photos show no facade |

### What the numbers say
- **Capture yield is the main limit:** about 2 of 12 judged venues produced a usable frame. The common reasons are Street View not showing the door (parked cars, bus stops, oblique angles), venues that are already dressed, and Google or website photos that are interiors or food rather than frontages. All of these are correct rejections.
- **The composite gate is strict and noisy:** the one delivered venue passed on its first try; the other venue that reached composite failed all four tries, with judge scores varying by 1–2 points between tries.
- An earlier run of the same areas (before several fixes) delivered 0 of 3, so the fixes mattered, but the sample is small and I would not claim a measured success rate from 12 venues.

### Delivered result and a near miss

**Delivered: Running Late Coffee.** It passed every automated gate. On visual inspection it is convincing at a glance; at zoom the contact shadow looks like a soft smear and the white planters are slightly brighter than the overcast scene. The Google watermark is visible (evaluation use only, see §5).

![Running Late Coffee after](outputs/running-late-coffee.after.jpg)

**Near miss (not delivered): Urban Social Coffee-Hackney**, best of four rejected tries. Shown for transparency only.

![Urban Social near miss](docs/near-miss-urban-social.jpg)
