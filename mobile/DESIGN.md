# Phone apps: computers as accounts, projects as groups, sessions as topics

This is the contract both phone apps (`mobile/iOS`, `mobile/Android`) and the web app (`relay/app`, section "Web")
implement, so they look and work the same.

The model is Telegram's: one person (the relay account) with several **accounts** under it, one per linked
**computer**. The Sessions tab shows only the selected computer, like Telegram shows only the current account. On a
computer, each **project** is a **group with topics** (Telegram's forum), and each **session** is a **topic** in it.

| crok | Telegram | where |
|---|---|---|
| relay account (Clerk user: name, email, picture) | you | Profile header, Profile tab icon |
| a linked computer | an account (long-press the Settings tab, "Add Account") | computer switcher, Profile's computer list |
| a project on that computer | a group with topics (forum) | Sessions tab rows |
| a session in the project | a topic | project screen rows, session screen |
| archived sessions of that computer | Archived Chats | first row of the Sessions tab |

## Inbox

The Inbox at the top of Sessions spans all linked computers. Opening a session here keeps the selected computer
and project order intact. Each live request counts once, oldest activity first. Failed sessions and unread results
follow, newest first in each section. **Review next** opens the first session in this order. Answer requests in
the session itself. Working sessions have a separate count and never add to the badge. Archived sessions and
disconnected hosts' stale requests stay out of the Inbox. Unread replies remain available offline.

## Session screen

**Pending requests** sit above the setup row (the model and thinking pills) in the composer bar, in the same card
(header "Crok on <computer> asks:" with a small spinner while this phone's answer is on its way, every control
disabled until the computer takes it). A permission request shows its title, its detail and a capsule per choice,
allowing ones accent-filled. **The question card**: each question with "Choose one" / "Choose any" under it, then
its choices as rows with a radio glyph (one pick) or a checkbox (`multiSelect`) and the choice's description muted
under its label; tapping the pick again clears it. Under the choices an "Other answer…" field for the person's own
words; picks and words may go together. Footer: **Skip** and **Send**, enabled once any question has a pick or words
that are not blank, "Send (1 of 2)" while some are left; it sends every question with either. The questions scroll
inside the card once the card would be taller than about half of the session screen's height between the top bar
and the keyboard or home indicator (never under about two choices), so the header, Skip and Send and the composer
stay on screen, keyboard up or down. The picks and words belong to the pending request's id and start over for a
new one. A question request whose `questions` this build cannot read shows as a permission card (its title, its
detail and Skip).

### Thinking and tool calls

After Crok Desktop's reasoning and tool rows, but **status only**: the phones never show a thought's text or a
tool's output (the relay does not send them), so nothing expands. Both sit on the agent's side like its bubbles and
draw on the theme's card fill, which reads on Crok Day and Night, every session theme and a photo alike; the state
tints go on top of that fill.

## Model and thinking level

**The list.** `devices:models({deviceId})` for the session's computer (or the new session's), subscribed while the
screen is open; it changes only when that computer's list changes. A computer with OpenRouter signed in lists about
500 models; the relay sends them in picker order (the computer's default, its own providers, then OpenRouter).
`sessions:get`'s `models` is the fallback only when `devices:models` fails (an older relay without the query); it is
null for lists over 200. The session's current choice is `sessions:get`'s `model` and `effort` (the level: the effort
whose `value ?? id` equals it). The bot cards read the same list.

**Finding the session's model in the list**: by id; else by the id without its provider — an older crok names a
session's model as its provider does (`claude-sonnet-5-5`, `deepseek-flash`, OpenRouter's
`deepseek/deepseek-v4.1-flash`) while the list says `anthropic/claude-sonnet-5-5`, `deepseek/deepseek-flash`,
`openrouter/deepseek/deepseek-v4.1-flash`: the first model whose id after its first `/` equals the session's model
(ignoring case), in the list's order; else by name (ignoring case). Current crok sends the list's id. Every place
that looks up the session's model uses this (pills, Session info, bot cards).

**Both pills whenever the session says**: an open session shows its model and its thinking level together. Where
the model's levels are not known — the list still on its way, no list (an older crok there), or a model the list
lacks — the thinking pill shows the session's `effort` by its level name (another value as it is): not tappable
while the list loads or for a model the list lacks, dimmed with the same tap message as the model pill when there is
no list. While the list loads the model pill shows the session's model, not tappable yet. A level the model's list
does not name shows by its level name too (not "Default"). The thinking pill is left out only for a model the list
says has no levels, or when neither the list nor the session names a level.

## Session themes

Telegram's chat themes, drawn by Crok (no Telegram assets): each has a light and a dark variant. A theme sets the
session background and the person's bubbles; agent bubbles, cards and the accent stay as they are. The pattern is
the theme's doodle glyphs (iOS SF Symbols, Android Material Icons, outlined, same subjects) on a jittered grid from
a random generator seeded with the theme id, so it never moves between launches.

## Web (`relay/app`)

The web app follows this contract too, laid out like Telegram Web (web.telegram.org/a) instead of tabs. Same relay
calls, same words, same behaviour; only the gestures and the frame change.

## Dev builds

Debug builds (`mobile/scripts/build-apps.sh test`, the dev relay) carry a **yellow** icon, release builds (prod)
the blue one.

## o11y (dev builds)

Debug builds (`build-apps.sh test`, the dev relay) have a third tab, **o11y**, to the right of Profile: the relay
owner's Grafana Cloud stack on a phone — the LLM Observability dashboards, crok's evaluation (online evaluators,
guards, offline experiments) and Agent Observability (agents, conversations, SLOs, alerts). Release builds have no
such tab. The relay reads Grafana and sends each screen as a **page** of ready-made blocks; the phones only draw
pages, so both draw exactly the same thing and a new dashboard needs no app update. The look is Telegram's channel
statistics: grouped cards, a numbers grid with changes, charts with a legend under them, ranked rows.
