package jp.planner.nomad;

import com.facebook.react.ReactPackage;
import com.facebook.react.bridge.NativeModule;
import com.facebook.react.bridge.ReactApplicationContext;
import com.facebook.react.uimanager.ViewManager;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public final class PlannerPackage implements ReactPackage {
    public List<NativeModule> createNativeModules(ReactApplicationContext context) {
        return Arrays.asList(new PlannerFiles(context), new FloatingTab(context));
    }
    public List<ViewManager> createViewManagers(ReactApplicationContext context) {
        return Collections.emptyList();
    }
}
