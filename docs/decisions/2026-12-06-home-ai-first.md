# 2026-12-06 — Home: every device, AI-first

**Decided by:** the Owner (direction), the agent (design), recorded in PRD FR-93 and
FR-100 to FR-105, architecture AD-59 and AD-60, Epic 23 Wave 7.

## What the Owner asked

After the first Home tab went live with the water heater alone, the Owner asked for:
every connected device, controllable; a much more visual page; an AI-oriented design that
learns from the problems of Home Assistant's own interface and is convenient to use; and
the Dreame X50 robot vacuum connected.

## Decisions

1. **The configured catalog is replaced by discovery plus a per-domain fence.** Devices
   come from HA's registries by area; what Echo may do is a reviewed table of domains and
   services in code (`HomeFence`). Locks, alarms, gates, scripts, scenes, automations and
   unreviewed kinds are refused. This replaces AD-59's former rule that only devices listed
   in chart values were reachable.
2. **Echo stores presentation choices.** The Owner's names, rooms, hidden devices, merges
   and shortcuts are Owner settings documents (kinds `home` and `home-shortcuts`, AD-41),
   validated and written only by the Home module. A separate `home` schema was considered
   and dropped the same day: it would need its own roles, migrations and backup entries for
   one small document. This replaces AD-59's former "no schema" rule; device state is
   still never copied.
3. **Ask Home: the AI proposes, the Owner confirms.** Gemini turns words into answers or
   action cards; nothing changes without a tap. Echo's Assistant and MCP endpoint still get
   no Home tools, so autonomous AI control stays with HA's MCP server and its kill switch.
   This refines AD-59's former rule that kept all AI out of Echo's Home.
4. **The brief, attention and suggestions are computed, not generated.** No device state
   goes to an AI provider unless the Owner asks.
5. **Shortcuts run only on a tap; Echo runs no schedules.** Schedules stay HA automations.
6. **Live updates by one backend WebSocket to HA and Server-Sent Events to the tab**,
   replacing 5-second polling.
7. **The vacuum through the community `dreame_vacuum` integration**, vendored at a pinned
   commit in git (no HACS) and reviewed, only if the X50's exact model code is supported; Matter (about 4 entities) and
   Valetudo (firmware flashing) were rejected.

8. **Hardening from the design review (same day).** The fence allows exact service pairs
   with typed bodies and a single-entity target; integration settings (`config`,
   `diagnostic` entities) and new devices start read-only; the heater timer is capped at
   90 minutes; action cards are written by Echo from the stored actions, not by the model.

## Superseded

- AD-59 rule 4 (configured catalog per kind), rule 1 (no schema), rule 7 (no AI in Echo's
  Home) — replaced by the current AD-59 and AD-60.
- Chart values `backend.home.devices` and `users.*` are retired by story 23.16.
