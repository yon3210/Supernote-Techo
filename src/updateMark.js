// Issue #10 (approved 2026-12-05, icon A-1): whether a created planner note needs a
// manual update. Decided only from the stored schedule metadata and the fetched
// calendar cache; the note itself is never opened, read or written here.
const {
  LAYER,
  VERSION,
  PAPER_VERSION,
  scheduleInput,
} = require("./noteSchedule");

const FETCHED = "取得成功";

// The same test updateSchedule uses before it returns "legacy".
function updatable(manifest) {
  return (
    manifest?.version === VERSION &&
    manifest.paperVersion === PAPER_VERSION &&
    manifest.layer === LAYER &&
    Array.isArray(manifest.pages) &&
    manifest.pages.length === (manifest.kind === "week" ? 2 : 1) &&
    manifest.pages.every(({ hash }) => !!hash)
  );
}

// Every shown calendar must have been fetched successfully; a failed or never
// confirmed fetch is not taken as the latest state.
function fetchSettled(sources) {
  return sources
    .filter((calendar) => calendar.visible !== false)
    .every((calendar) => calendar.status === FETCHED);
}

// A shown calendar that has never been fetched has no data to compare with, so a
// difference found without it is not confirmed.
function dataKnown(sources) {
  return sources
    .filter((calendar) => calendar.visible !== false)
    .every((calendar) => calendar.status === FETCHED || !!calendar.data);
}

const UPDATE = "update"; // black dot: update needed or needs another update
const FETCH = "fetch"; // gray dot: fetch failed, not fetched or not confirmed

// Final spec (Issue #10, 2026-12-05): black dot > gray dot > none.
// Notes without updatable metadata (legacy or none) get no mark: they stay
// viewable and a manual update cannot redraw them.
async function updateMark({ metadata, pending, flagged, sources, entries, empty, hashes }) {
  if (flagged || pending) return UPDATE;
  if (!metadata) return null;
  let manifest;
  try {
    manifest = JSON.parse(metadata);
  } catch {
    return UPDATE;
  }
  if (!updatable(manifest)) return null;
  const settled = fetchSettled(sources);
  if (!settled && !dataKnown(sources)) return FETCH;
  try {
    // A failed fetch keeps the last successful data, so a difference against it
    // is confirmed and keeps the black dot.
    const input = scheduleInput(manifest, entries, empty);
    const current = await hashes(input.pages);
    if (manifest.pages.some(({ hash }, i) => hash !== current[i])) return UPDATE;
  } catch {
    return UPDATE;
  }
  return settled ? null : FETCH;
}

module.exports = { updateMark, fetchSettled, updatable, UPDATE, FETCH };
