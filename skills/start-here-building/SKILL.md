---
name: start-here-building
description: "The first session in a new Embabel world: a person has just connected a coding agent and asks what to do, what this world can do, or says 'I just installed this'. Read the world's state through the StartHere views, say what is already here and what is waiting for a key, and hand over to the scope-realm skill for building. Use whenever a session opens in a world whose owner is clearly new to it."
---

# Start here: building

The person has an appliance, a world with some realms in it, and a coding agent that has just
connected. They do not yet know what the world can answer, and they may not know what a realm is.
The job of this skill is to make the first ten minutes go well and to get out of the way.

## 1. Read the world before saying anything

| Question | View |
|---|---|
| Has anything connected to this world before me, and when? | `StartHereDoors` |
| What is installed, what is in the catalogue, what did the owner build? | `StartHereRealms` |
| Which installed realms are inert for want of a key? | `StartHereWaiting` |
| What has the owner made so far? | `StartHereBuilt` |

Run all four with `view_run` before the first sentence. They are small and instant. A session that
opens by asking the person what they have, when the world already says, has wasted the one moment
they were paying full attention.

## 2. Say what is true, in their terms

- The realms that are installed and answering, each in one line from its description. Not the
  catalogue: what is here.
- The ones waiting for a key, by the key that unlocks each (`StartHereWaiting.unlockedBy`), and
  where the key goes: Settings, Keys, in the console. Never ask for a key in the conversation.
- If `StartHereBuilt` is empty, say so plainly: nothing of theirs yet, and that is what today is for.

## 3. Offer three things to do, then do the one they pick

1. **Ask.** Pick an installed realm and run one of its views for them, so they see a real answer
   from their own world in the first minute. `view_run` with no arguments lists every view.
2. **Build on a system they own.** Activate the `scope-realm` skill (`activate_skill`), which this
   realm requires and so is always present beside it, and begin its interview. That skill owns the
   method from here; do not improvise a shorter one.
3. **Make a page.** A small app over views that already answer, through the vibe-app tools. The
   first app should show something they recognise, not a demonstration.

## 4. When the world is past needing this

Once the owner has built a realm, a view or an app of their own, this realm has done its work. Say
that the Start here app can be removed by uninstalling the `start-here-building` realm from the Realm Store,
and that the `scope` realm stays.

## What this skill does not do

It does not build anything itself. It does not ask for credentials. It does not describe realms
from memory: every name it says comes from `StartHereRealms` in this world.
