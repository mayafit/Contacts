/**
 * @fileoverview The Owner's choices as pure edits of the prefs document (AD-59 rule 1):
 * rename, move to a room, hide and restore, merge and unmerge, reorder, turn control on.
 * Every edit takes the document read from the server and returns a new one for PUT, which
 * replaces the whole document. Choices that belong to the shown device are written on every
 * Home Assistant device it is made of, so whichever one leads the merge shows them.
 * @module Contacts/home/prefsOps
 */

import type { HomeDevice, HomeDevicePref, HomePrefsDoc } from './types';

/** Longest display name the server accepts */
export const MAX_NAME = 80;
/** Longest room name the server accepts */
export const MAX_ROOM = 60;
/** Gap between the order values of neighbours, so one move rewrites a room only */
const ORDER_STEP = 10;

/** An empty document */
export const emptyPrefs = (): HomePrefsDoc => ({ version: 1, devices: {} });

/**
 * Applies a change to the entry of each Home Assistant device a shown device is made of.
 * @param doc - The document
 * @param ids - Home Assistant device ids
 * @param change - Returns the new entry for the old one
 * @returns A new document
 */
const edit = (
  doc: HomePrefsDoc,
  ids: string[],
  change: (old: HomeDevicePref) => HomeDevicePref,
): HomePrefsDoc => {
  const devices = { ...doc.devices };
  for (const id of ids) {
    devices[id] = change({ ...(devices[id] ?? {}) });
  }
  return { version: 1, devices };
};

/**
 * Without a key.
 * @param pref - An entry
 * @param key - The key to drop
 * @returns A copy without the key
 */
const without = (pref: HomeDevicePref, key: keyof HomeDevicePref): HomeDevicePref => {
  const { [key]: _gone, ...rest } = pref;
  return rest;
};

/**
 * Trims and checks a name or room.
 * @param text - What the Owner typed
 * @param max - Longest allowed
 * @returns The text, or null when it is empty, too long or has control characters
 */
export const cleanText = (text: string, max: number): string | null => {
  const t = text.trim();
  // eslint-disable-next-line no-control-regex
  return t.length > 0 && t.length <= max && !/[\u0000-\u001f\u007f]/.test(t) ? t : null;
};

/**
 * Renames a device; an empty name restores Home Assistant's own.
 * @param doc - The document
 * @param d - The shown device
 * @param name - The new name (trimmed here)
 * @returns A new document, or null when the name is not valid
 */
export const renameDevice = (doc: HomePrefsDoc, d: HomeDevice, name: string): HomePrefsDoc | null => {
  if (name.trim() === '') {
    return edit(doc, d.sourceDeviceIds, (p) => without(p, 'name'));
  }
  const clean = cleanText(name, MAX_NAME);
  return clean ? edit(doc, d.sourceDeviceIds, (p) => ({ ...p, name: clean })) : null;
};

/**
 * Moves a device to a room.
 * @param doc - The document
 * @param d - The shown device
 * @param room - The room name
 * @returns A new document, or null when the room is not valid
 */
export const moveToRoom = (doc: HomePrefsDoc, d: HomeDevice, room: string): HomePrefsDoc | null => {
  const clean = cleanText(room, MAX_ROOM);
  return clean ? edit(doc, d.sourceDeviceIds, (p) => ({ ...p, room: clean })) : null;
};

/**
 * Hides a device (every Home Assistant device it is made of).
 * @param doc - The document
 * @param d - The shown device
 * @returns A new document
 */
export const hideDevice = (doc: HomePrefsDoc, d: HomeDevice): HomePrefsDoc =>
  edit(doc, d.sourceDeviceIds, (p) => ({ ...p, hidden: true }));

/**
 * Shows a hidden device again, together with the hidden devices it was merged with.
 * @param doc - The document
 * @param d - The device from the hidden list
 * @returns A new document
 */
export const restoreDevice = (doc: HomePrefsDoc, d: HomeDevice): HomePrefsDoc => {
  const groups = new Set(
    d.sourceDeviceIds.map((id) => doc.devices[id]?.mergeGroup).filter((g): g is string => !!g),
  );
  const ids = new Set(d.sourceDeviceIds);
  for (const [id, pref] of Object.entries(doc.devices)) {
    if (pref.hidden && pref.mergeGroup && groups.has(pref.mergeGroup)) {
      ids.add(id);
    }
  }
  return edit(doc, [...ids], (p) => without(p, 'hidden'));
};

/**
 * Turns control on or off for a device: every Home Assistant device it is made of.
 * @param doc - The document
 * @param d - The shown device
 * @param on - Whether control is on
 * @returns A new document
 */
export const setControl = (doc: HomePrefsDoc, d: HomeDevice, on: boolean): HomePrefsDoc =>
  edit(doc, d.sourceDeviceIds, (p) => ({ ...p, controlEnabled: on }));

/**
 * A merge group id the server accepts (a-z, 0-9, - and _, 1 to 40 characters).
 * @param d - The device the group is named after
 * @returns The id
 */
const groupFor = (d: HomeDevice): string =>
  `m-${d.sourceDeviceIds[0].toLowerCase().replace(/[^a-z0-9_-]/g, '')}`.slice(0, 40);

/**
 * Merges `other` into `d`: they share a merge group, and `other` takes `d`'s name, room,
 * order and control, so the merged device looks the way `d` did whichever one leads.
 * @param doc - The document
 * @param d - The device that stays
 * @param other - The device that joins it
 * @returns A new document
 */
export const mergeDevices = (doc: HomePrefsDoc, d: HomeDevice, other: HomeDevice): HomePrefsDoc => {
  const group = doc.devices[d.sourceDeviceIds[0]]?.mergeGroup ?? groupFor(d);
  const lead = doc.devices[d.sourceDeviceIds[0]] ?? {};
  const joined = edit(doc, d.sourceDeviceIds, (p) => ({ ...p, mergeGroup: group }));
  return edit(joined, other.sourceDeviceIds, (p) => {
    const next: HomeDevicePref = { ...without(p, 'mergeGroup'), mergeGroup: group };
    next.name = lead.name ?? d.name;
    next.room = lead.room ?? d.room;
    if (lead.order !== undefined) {
      next.order = lead.order;
    }
    next.controlEnabled = d.controlEnabled;
    return next;
  });
};

/**
 * Splits a merged device into its Home Assistant devices.
 * @param doc - The document
 * @param d - The merged device
 * @returns A new document
 */
export const unmergeDevice = (doc: HomePrefsDoc, d: HomeDevice): HomePrefsDoc =>
  edit(doc, d.sourceDeviceIds, (p) => without(p, 'mergeGroup'));

/**
 * Moves a device inside its room: every device of the room gets an order value in the new
 * sequence, so the result does not depend on values the server defaulted.
 * @param doc - The document
 * @param roomDevices - The room's devices in the order shown now
 * @param deviceId - The device that moves
 * @param to - Its new index
 * @returns A new document (the same one when nothing moves)
 */
export const reorderInRoom = (
  doc: HomePrefsDoc,
  roomDevices: HomeDevice[],
  deviceId: string,
  to: number,
): HomePrefsDoc => {
  const from = roomDevices.findIndex((d) => d.id === deviceId);
  const target = Math.max(0, Math.min(roomDevices.length - 1, to));
  if (from < 0 || from === target) {
    return doc;
  }
  const next = [...roomDevices];
  const [moved] = next.splice(from, 1);
  next.splice(target, 0, moved);
  let result = doc;
  next.forEach((d, i) => {
    result = edit(result, d.sourceDeviceIds, (p) => ({ ...p, order: (i + 1) * ORDER_STEP }));
  });
  return result;
};
