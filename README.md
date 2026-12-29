# realm-start-here-building

> **Start here: building** is the start for a person with a coding agent: the agent discovers the world and builds on it. A sibling start, for a person who adds existing realms and asks, is a separate realm.

> **Experimental.** Tested on one appliance, as the first screen of a world that names it.

The first thing a person sees in a new Embabel world, as a realm. It ships one app, **Start here**,
that reads the world and says what to do next, and it changes as the person does it:

1. **Get a coding agent.** Claude Code or Codex, the install command for this machine. Both run on
   the person's own subscription, so a strong model costs the appliance nothing.
2. **Point it at this world.** The registration command, built from the page's own origin, with
   the token left as a placeholder: the console's *Settings → Coding agents* fills it in. Codex's
   config block, the Copilot, Cursor and Claude Desktop settings and any other MCP client's are
   tabs beside it, one showing at a time.
3. **Say hello.** The page watches the code door and ticks the step the moment an agent completes
   a handshake there. The appliance notices; nobody tells it.
4. **Ask for something real.** Prompts to copy, written against the realms this world actually
   holds, and, folded behind one line, the realms that are installed but inert for want of a key.

A finished step folds to its heading, with *Show* to open it again, so the page leads with what is
left. One button is the default, in the accent: the next step's own (the install command's Copy,
then the first prompt's), and none once every step is done.

When the person has built a realm, a view or an app of their own, the last step ticks and the page
says so. Uninstalling this realm takes the page away; the `scope` realm it requires stays, because
that is the skill the agent uses from then on.

The page is always under *Apps → Start here*, and `next-steps/start-here-building.yml` puts *Open Start here*
at the top of What next until a coding agent has connected. Links from the page into the console
(Settings → Coding agents, the Realm Store) open beside the page, through the console's app links,
never in its place.

## Views

| view | question |
|---|---|
| `StartHereDoors()` | has anything ever connected to the code door or the chat door; when; how many sessions |
| `StartHereRealms()` | the catalogue: installed or not, version, who wrote it, what it is for |
| `StartHereWaiting()` | APIs an installed realm declares but cannot call until a key is set, and which key |
| `StartHereBuilt()` | the views the person authored themselves, as opposed to what realms shipped |

All four read the appliance's own configuration nodes for the signed-in person. Nothing is
stored, nothing is written, and nothing can go stale.

`skills/start-here-building/SKILL.md` is the agent's half: a session that opens in a new world reads the
same four views, says what is here and what is waiting, and hands over to the `scope-realm` skill
for building.

## Making it the first screen

The world decides what opens on first arrival, never a realm. In a world template's
`config/world.yml`:

```yaml
welcome:
  open: app:start-here-building
```

The console finds the app by that stem among the apps the world serves (a realm's app is served
under the realm's installed name, which its author never chose), opens it once per person, and
remembers that on the appliance rather than in the browser. A world that names this app without
installing this realm falls back to *What next*, as a world naming a missing tour does.

The default world does both: it lists this realm in `config/realms.yml` and names the app in
`config/world.yml`.

## Verified

On 2026-11-28, against a scratch appliance with 21 realms installed:

- `tests/verify.py`: every view against a second door onto the same facts: the doors against the
  next-steps endpoint's own `coding-agent` step, the realms against `GET /api/v1/realms` to set
  equality, every waiting row naming its key, the app's manifest and How-it-works Cypher equal to
  the view file, the badge present, no token in the page, the served bytes equal to the shipped
  ones, preflight clean.
- `tests/app.spec.mjs`: Playwright over the real page against captured envelopes: the connected
  world, the unconnected world noticing a handshake and then stopping its watch, the OS tabs, the
  registration command naming the page's origin and no token, both empty states, a built thing
  ticking the last step, a failed view confined to its panel, a copy during a slow read (exact
  text, line breaks included), finished steps folding with the focus kept, the one default action
  following the next step, code blocks scrolling sideways and taking the keyboard when they do,
  descriptions cut at a word, the How-it-works page and the badge in the viewport.

Run both after any change:

```sh
APPLIANCE=http://127.0.0.1:11283 EMBABEL_AUTH=user:password python3 tests/verify.py
npm install && npm run test:app
```

Recapture `tests/fixtures/view-*.json` from live runs whenever a view changes.
