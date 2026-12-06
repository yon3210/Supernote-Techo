import { RattaFileSelector } from "sn-plugin-lib";
import {
  closeTabLaunch,
  holdTabTaps,
  pluginViewShown,
  showTabLaunch,
  shownFromTab,
} from "./floatingTab";

// Issue #17: the SDK file picker (RattaFileSelector.selectFile) is a host activity
// started below the plugin view. The plugin view is a full-screen system window
// (TYPE_PHONE) above every activity.
//   - Plugin menu of the note app: the host hides the view when the note editor
//     stops, and shows it again after the picker answers.
//   - Floating tab (showPluginView): the host keeps the view on top, so the picker
//     opened under it, out of sight and out of reach, and the add dialog waited on
//     it for good (no back, no other note).
// From the floating tab the view now steps aside with the public closePluginView
// while the picker is open and comes back with showPluginView after its answer.
//
// The wait never blocks the dialog: abandonPick() (取消, back, a tab tap while the
// view is aside) gives up the waiting pick at once; its late answer is ignored. At
// most one picker runs: a pick started while the previous picker has not answered
// waits for that picker (shown again by stepping aside) instead of opening a second.
const ABANDONED = {};
let running = null; // the selectFile call the host has not answered yet
let current = null; // the pick the dialog waits for: { abandon }

export function abandonPick() {
  current?.abandon();
}

export async function selectFile(options, before) {
  abandonPick();
  let abandon;
  const abandoned = new Promise((resolve) => {
    abandon = () => resolve(ABANDONED);
  });
  const pick = { abandon };
  current = pick;
  let aside = false;
  let releaseTab = null;
  async function run() {
    if (before) await before();
    if (current !== pick) return ABANDONED;
    if (shownFromTab()) {
      // While the view is aside the tab shows; a tap there brings the dialog back.
      releaseTab = holdTabTaps(abandonPick);
      if ((await closeTabLaunch()) !== true)
        throw Error("ファイル選択画面を表示できません");
      if (current !== pick) {
        // Given up while stepping aside: the wait below has already ended.
        await reveal();
        return ABANDONED;
      }
      aside = true;
    }
    if (!running) {
      running = Promise.resolve()
        .then(() => RattaFileSelector.selectFile(options))
        .finally(() => {
          running = null;
        });
    }
    return running;
  }
  try {
    const result = await Promise.race([run(), abandoned]);
    return result === ABANDONED || current !== pick ? null : result;
  } finally {
    if (current === pick) current = null;
    releaseTab?.();
    if (aside) await reveal();
  }
}

// The host shows the view again by itself after the picker answers, but sends no
// lifecycle "shown"; showTabLaunch also hides the tab over the view again.
async function reveal() {
  if (pluginViewShown()) return;
  try {
    await showTabLaunch();
  } catch {}
}
