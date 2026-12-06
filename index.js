import React from "react";
import { AppRegistry, Image } from "react-native";
import { PluginManager } from "sn-plugin-lib";
import App, { updateFromNoteMenu, watchFloatingTabState } from "./src/App";
import { initializeFloatingTab } from "./src/floatingTab";
AppRegistry.registerComponent("SupernotePlanner", () => () => (
  <App navigator />
));
async function register() {
  await PluginManager.init();
  initializeFloatingTab();
  watchFloatingTabState();
  await PluginManager.registerButton(1, ["NOTE"], {
    id: 101,
    name: "手帳",
    showType: 1,
    icon: Image.resolveAssetSource(require("./assets/icon.png")).uri,
  });
  PluginManager.registerButtonListener({
    onButtonPress(event) {
      if (event.id === 104) void updateFromNoteMenu();
    },
  });
  await PluginManager.registerButton(1, ["NOTE"], {
    id: 104,
    name: "予定を更新",
    showType: 1,
    icon: Image.resolveAssetSource(require("./assets/icon.png")).uri,
  });
}
register();
