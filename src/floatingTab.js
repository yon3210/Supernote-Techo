import { DeviceEventEmitter, NativeModules } from "react-native";
import { PluginManager } from "sn-plugin-lib";

export const floatingTab = NativeModules.NomadPlannerFloatingTab;
let visible = false;
let pendingLaunch = null;
let onLaunch;
let onHidden;

// Issue #13: the listener gets (cold, request): request.target is "nav", "month",
// "week" or "day"; request.long is true for a long press.
export function observeTabLaunch(listener) {
  onLaunch = listener;
  if (pendingLaunch) {
    const request = pendingLaunch;
    pendingLaunch = null;
    listener(true, request);
  }
  return () => {
    if (onLaunch === listener) onLaunch = undefined;
  };
}

// Issue #13: called when the plugin view goes away (a note may have been created
// or updated), so the tab states can be checked again.
export function observeTabHidden(listener) {
  onHidden = listener;
}

export const pluginViewShown = () => visible;

// Issue #17: the view was shown by a tab tap (showPluginView), not by the note
// app's plugin menu. The host does not move such a view aside for a host activity.
let fromTab = false;
export const shownFromTab = () => visible && fromTab;
// Issue #17: while the view is aside for the file picker, a tab tap calls this
// handler (bring the dialog back) instead of launching. Answers the release.
let tapHold = null;
export function holdTabTaps(handler) {
  tapHold = handler;
  return () => {
    if (tapHold === handler) tapHold = null;
  };
}

// Issue #15 (v1.1.1): a plain tap on 30 / 7 / 1 goes to the note without the plugin
// view. direct(target, begin) answers:
//   "same"     the note is already shown in the note editor (nothing changes, #13 review)
//   "opened"   the note was opened straight from the tap
//   "missing"  not created yet: the navigator asks to create it (data fetch kept)
//   "refused"  the host would not open it here: the navigator path (#8), no fetch
//   "pending"  openFile did not answer in time; it may still open, never open twice
//   "unsaved"  the shown note could not be saved (Issue #18): nothing opened, the
//              navigator shows a notice only
//   "expired"  this tap was given up (see below); nothing is done
// direct calls begin() right before it opens the note; begin() answers false when the
// tap was given up or timed out, and the note is then not opened.
let tabDirect;
// The checks before the note is opened (inspect, isOpen) must answer within this;
// otherwise the navigator path is taken, without a fetch.
export const DIRECT_WAIT = 2000;
// Issue #15 D: over a non-note screen (or a restarted plugin host) neither the host
// replies nor the JS timers run, so a tap could stay "in progress" for good and every
// later tap was ignored. A tap is given up when a lifecycle change arrives, or when a
// new tap comes this long after it (wall clock, so it holds while timers are paused).
// Its late answers are then ignored, and a late timeout does not show the navigator.
export const TAP_EXPIRY = 6000;
export function setTabDirect(direct) {
  tabDirect = direct;
}
let tapCount = 0;
let pendingTap = null;
function runDirect(target, current, startedAt) {
  return new Promise((resolve) => {
    let opening = false;
    let late = false;
    const timer = setTimeout(() => {
      if (opening) return;
      late = true;
      // A timer that fires long after its time was paused: the tap is stale.
      resolve(Date.now() - startedAt > DIRECT_WAIT * 2 ? "expired" : "refused");
    }, DIRECT_WAIT);
    const begin = () => {
      if (late || !current()) return false;
      opening = true;
      return true;
    };
    Promise.resolve()
      .then(() => tabDirect(target, begin))
      .then(
        (result) => resolve(result),
        () => resolve(opening ? "pending" : "refused"),
      )
      .finally(() => clearTimeout(timer));
  });
}

function updateVisibility(shown) {
  visible = shown;
  floatingTab.setViewVisible(shown);
  if (!shown) onHidden?.();
}

// Issue #17: shows the view again after the file picker. The host sends no
// lifecycle "shown" then, so the tab is hidden here (as after a tab launch).
export async function showTabLaunch() {
  const shown = await PluginManager.showPluginView();
  if (shown) updateVisibility(true);
  return shown;
}

export async function closeTabLaunch() {
  const closed = await PluginManager.closePluginView();
  if (closed) {
    if (!tapHold) fromTab = false;
    updateVisibility(false);
  }
  return closed;
}

export function initializeFloatingTab() {
  PluginManager.registerPluginLifeListener({
    onMsg({ state }) {
      if (state === 5) {
        floatingTab.dispose();
      } else if (state === 2 || state === 3 || state === 4) {
        // A pending tap is given up when the plugin view goes away (Issue #15 D).
        if (state !== 2) pendingTap = null;
        // Stepping aside for the file picker keeps the tab launch (Issue #17).
        if (state !== 2 && !tapHold) fromTab = false;
        updateVisibility(state === 2);
      }
    },
  });
  floatingTab.setViewVisible(visible);
  DeviceEventEmitter.addListener("PlannerFloatingTabTap", (event) => handleTap(event));
}

export async function handleTap(event) {
  const now = Date.now();
  if (visible) return;
  if (tapHold) return void tapHold();
  if (pendingTap && now - pendingTap.at < TAP_EXPIRY) return;
  const target = ["month", "week", "day"].includes(event?.target) ? event.target : "nav";
  const request = { target, long: target !== "nav" && event?.long === true };
  const tap = { id: ++tapCount, at: now };
  pendingTap = tap;
  const current = () => pendingTap === tap;
  try {
    if (target !== "nav" && !request.long && tabDirect) {
      const result = await runDirect(target, current, now);
      if (!current() || result === "expired") return;
      if (result === "same" || result === "opened" || result === "pending") return;
      if (result === "unsaved") {
        // Issue #18: the shown note could not be saved, so nothing was opened. The
        // navigator only tells the user (no fetch, no automatic open); a new press
        // tries again.
        request.target = "nav";
        request.long = false;
        request.unsaved = true;
      }
      // "missing" keeps the fetch the note creation needs; "refused" does not fetch.
      request.fetch = result === "missing";
    }
    if (onLaunch) onLaunch(false, request);
    else pendingLaunch = request;
    if (await PluginManager.showPluginView()) {
      fromTab = true;
      updateVisibility(true);
    } else pendingLaunch = null;
  } catch {
    pendingLaunch = null;
  } finally {
    if (current()) pendingTap = null;
  }
}
