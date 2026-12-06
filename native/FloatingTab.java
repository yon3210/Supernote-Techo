package jp.planner.nomad;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.RectF;
import android.graphics.Typeface;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.WindowManager;
import android.widget.LinearLayout;
import com.facebook.react.bridge.*;
import com.facebook.react.modules.core.DeviceEventManagerModule;

// Issue #13: the floating index tab. One overlay window with four buttons, from the
// bottom: the navigator (B: calendar grid), 30 (this month's Monthly), 7 (this
// week's Weekly), 1 (today's Daily). JS computes each note's state with the
// navigator's own checks (#10) and sends it with setStates; a tap or long press is
// sent back as PlannerFloatingTabTap {target, long}. A long press on the navigator
// button moves the whole tab: up and down, and to the other screen edge when the
// finger crosses the middle. The position is saved in this module's preferences.
public final class FloatingTab extends ReactContextBaseJavaModule {
    private static final String[] TARGETS = {"day", "week", "month", "nav"}; // top to bottom
    private static final String[] LABELS = {"1", "7", "30", ""};
    private static final String[] NAMES = {"日次", "週間", "月間", ""};
    // Nomad: 300 PPI. Default: right edge, 15 mm above the bottom (as before #13).
    private static final int DEFAULT_OFFSET = Math.round(15f / 25.4f * 300f);
    private final ReactApplicationContext context;
    private final SharedPreferences settings;
    private final Handler ui = new Handler(Looper.getMainLooper());
    private final String[] states = {"unknown", "unknown", "unknown"};
    private Strip tab;
    private WindowManager window;
    private WindowManager.LayoutParams layout;
    private boolean visible;
    private boolean destroyed;
    private long lastTap = -1200L;

    FloatingTab(ReactApplicationContext context) {
        super(context);
        this.context = context;
        settings = context.getSharedPreferences("jp.planner.nomad.floating", Context.MODE_PRIVATE);
    }

    @Override public String getName() { return "NomadPlannerFloatingTab"; }

    @ReactMethod public void enabled(Promise promise) {
        promise.resolve(settings.getBoolean("enabled", false));
    }

    @ReactMethod public void setEnabled(boolean enabled, Promise promise) {
        ui.post(() -> {
            if (enabled && !Settings.canDrawOverlays(context)) {
                promise.reject("OVERLAY_PERMISSION", "フローティング表示の権限がありません");
                return;
            }
            if (!settings.edit().putBoolean("enabled", enabled).commit()) {
                promise.reject("OVERLAY_SETTING", "表示設定を保存できません");
                return;
            }
            updateWindow();
            promise.resolve(enabled);
        });
    }

    @ReactMethod public void status(Promise promise) {
        ui.post(() -> {
            if (!settings.getBoolean("enabled", false)) promise.resolve("無効");
            else if (destroyed) promise.resolve("ホスト終了");
            else if (visible) promise.resolve("手帳表示中");
            else if (!Settings.canDrawOverlays(context)) promise.resolve("表示権限なし");
            else if (tab == null) promise.resolve("表示できません");
            else promise.resolve("表示中");
        });
    }

    // Issue #13: {month, week, day}: "on" / "off" / "error" / "unknown", optionally
    // followed by ":update" or ":fetch".
    @ReactMethod public void setStates(ReadableMap values) {
        ui.post(() -> {
            for (int i = 0; i < 3; i++) {
                if (values.hasKey(TARGETS[i]) && values.getType(TARGETS[i]) == ReadableType.String)
                    states[i] = values.getString(TARGETS[i]);
            }
            if (tab != null) tab.refresh();
        });
    }

    @ReactMethod public void position(Promise promise) {
        ui.post(() -> promise.resolve(positionMap()));
    }

    // side: "left" / "right"; offset: pixels above the bottom edge, -1 for the default.
    @ReactMethod public void setPosition(String side, int offset, Promise promise) {
        ui.post(() -> {
            if (!"left".equals(side) && !"right".equals(side)) {
                promise.reject("OVERLAY_POSITION", "位置を保存できません");
                return;
            }
            int value = offset < 0 ? DEFAULT_OFFSET : clamp(offset);
            if (!settings.edit().putString("side", side).putInt("offset", value).commit()) {
                promise.reject("OVERLAY_POSITION", "位置を保存できません");
                return;
            }
            place();
            promise.resolve(positionMap());
        });
    }

    @ReactMethod public void setViewVisible(boolean shown) {
        ui.post(() -> {
            visible = shown;
            updateWindow();
        });
    }

    @ReactMethod public void dispose() {
        ui.post(() -> {
            destroyed = true;
            remove();
        });
    }

    @Override public void invalidate() {
        dispose();
        super.invalidate();
    }

    private WritableMap positionMap() {
        WritableMap map = Arguments.createMap();
        map.putString("side", side());
        map.putInt("offset", clamp(settings.getInt("offset", DEFAULT_OFFSET)));
        map.putInt("defaultOffset", DEFAULT_OFFSET);
        map.putInt("maxOffset", maxOffset());
        map.putInt("step", dp(28));
        return map;
    }

    private String side() {
        return "left".equals(settings.getString("side", "right")) ? "left" : "right";
    }

    private int stripHeight() { return dp(56) * TARGETS.length; }

    // Leaves room for the note app's top toolbar.
    private int maxOffset() {
        int screen = context.getResources().getDisplayMetrics().heightPixels;
        return Math.max(0, screen - stripHeight() - dp(96));
    }

    private int clamp(int offset) { return Math.max(0, Math.min(maxOffset(), offset)); }

    private void place() {
        if (tab == null) return;
        boolean left = "left".equals(side());
        layout.gravity = (left ? Gravity.LEFT : Gravity.RIGHT) | Gravity.BOTTOM;
        layout.y = clamp(settings.getInt("offset", DEFAULT_OFFSET));
        tab.left = left;
        tab.refresh();
        try {
            window.updateViewLayout(tab, layout);
        } catch (IllegalArgumentException ignored) {
            // The host already detached this view.
        }
    }

    private void emit(String target, boolean longPress) {
        if (!longPress) {
            long now = SystemClock.elapsedRealtime();
            if (now - lastTap < 1200L) return;
            lastTap = now;
        }
        if (!context.hasActiveReactInstance()) return;
        WritableMap event = Arguments.createMap();
        event.putString("target", target);
        event.putBoolean("long", longPress);
        context.getJSModule(DeviceEventManagerModule.RCTDeviceEventEmitter.class)
            .emit("PlannerFloatingTabTap", event);
    }

    private void updateWindow() {
        if (destroyed || visible || !settings.getBoolean("enabled", false) ||
                !Settings.canDrawOverlays(context)) {
            remove();
            return;
        }
        if (tab != null) return;
        WindowManager manager = context.getSystemService(WindowManager.class);
        Strip strip = new Strip(context);
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            dp(44), stripHeight(), WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL,
            PixelFormat.TRANSLUCENT);
        boolean left = "left".equals(side());
        params.gravity = (left ? Gravity.LEFT : Gravity.RIGHT) | Gravity.BOTTOM;
        params.y = clamp(settings.getInt("offset", DEFAULT_OFFSET));
        params.setTitle("SupernotePlannerFloatingTab");
        strip.left = left;
        try {
            manager.addView(strip, params);
            tab = strip;
            window = manager;
            layout = params;
            strip.refresh();
        } catch (WindowManager.BadTokenException | SecurityException ignored) {
            // The host may restrict overlays on the current surface.
        }
    }

    private void remove() {
        if (tab == null) return;
        try {
            window.removeViewImmediate(tab);
        } catch (IllegalArgumentException ignored) {
            // The host already detached this view.
        } finally {
            tab = null;
            window = null;
            layout = null;
        }
    }

    private int dp(float value) {
        return Math.round(context.getResources().getDisplayMetrics().density * value);
    }

    // The tab outline: rounded on the side away from the screen edge.
    private final class Strip extends LinearLayout {
        private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Button[] buttons = new Button[TARGETS.length];
        boolean left;
        boolean moving;

        Strip(Context context) {
            super(context);
            setOrientation(VERTICAL);
            setWillNotDraw(false);
            for (int i = 0; i < TARGETS.length; i++) {
                buttons[i] = new Button(context, i);
                addView(buttons[i], new LinearLayout.LayoutParams(LayoutParams.MATCH_PARENT, 0, 1f));
            }
        }

        void refresh() {
            for (Button button : buttons) button.describe();
            invalidate();
            for (Button button : buttons) button.invalidate();
        }

        @Override protected void onDraw(Canvas canvas) {
            float w = getWidth(), h = getHeight(), r = dp(8.5f);
            Path edge = new Path();
            if (left) {
                edge.moveTo(0, 1); edge.lineTo(w - r, 1);
                edge.quadTo(w - 1, 1, w - 1, r); edge.lineTo(w - 1, h - r);
                edge.quadTo(w - 1, h - 1, w - r, h - 1); edge.lineTo(0, h - 1);
            } else {
                edge.moveTo(w, 1); edge.lineTo(r, 1);
                edge.quadTo(1, 1, 1, r); edge.lineTo(1, h - r);
                edge.quadTo(1, h - 1, r, h - 1); edge.lineTo(w, h - 1);
            }
            ink.setStyle(Paint.Style.FILL); ink.setColor(0xffd8d8d8);
            canvas.drawPath(edge, ink);
            ink.setStyle(Paint.Style.STROKE); ink.setColor(moving ? Color.BLACK : 0xff777777);
            ink.setStrokeWidth(moving ? 5 : 2);
            canvas.drawPath(edge, ink);
            ink.setStrokeWidth(1); ink.setColor(0xffaaaaaa);
            float slot = h / TARGETS.length;
            for (int i = 1; i < TARGETS.length; i++) {
                canvas.drawLine(left ? 0 : dp(6), slot * i, left ? w - dp(6) : w, slot * i, ink);
            }
        }
    }

    private final class Button extends View {
        private final int index;
        private final Paint ink = new Paint(Paint.ANTI_ALIAS_FLAG);
        private float downX, downY, startOffset;
        private boolean pressed, held, dragged;
        private final Runnable hold = this::onHold;

        Button(Context context, int index) {
            super(context);
            this.index = index;
            ink.setStrokeCap(Paint.Cap.ROUND);
            ink.setStrokeJoin(Paint.Join.ROUND);
            setClickable(true);
            setLongClickable(true);
        }

        private String state() { return index < 3 ? states[index] : ""; }

        // Same wording as the navigator's 30/7/1 buttons (#10), for TalkBack and adb.
        void describe() {
            if (index == 3) {
                setContentDescription("手帳を開く");
                return;
            }
            String state = state(), base = state.split(":")[0];
            String mark = state.contains(":") ? state.substring(state.indexOf(':') + 1) : "";
            String text = "on".equals(base)
                ? ("update".equals(mark) ? "表示（予定の更新あり）" : "fetch".equals(mark) ? "表示（予定未確認）" : "表示")
                : "off".equals(base) ? "作成" : "error".equals(base) ? "確認失敗" : "確認中";
            setContentDescription("今日の" + NAMES[index] + "ノート " + text);
        }

        @Override public CharSequence getAccessibilityClassName() {
            return android.widget.Button.class.getName();
        }

        @Override public boolean onTouchEvent(MotionEvent event) {
            Strip strip = (Strip) getParent();
            switch (event.getActionMasked()) {
                case MotionEvent.ACTION_DOWN:
                    downX = event.getRawX(); downY = event.getRawY();
                    startOffset = layout == null ? 0 : layout.y;
                    pressed = true; held = false; dragged = false;
                    postDelayed(hold, ViewConfiguration.getLongPressTimeout());
                    return true;
                case MotionEvent.ACTION_MOVE:
                    if (!pressed) return true;
                    float dx = event.getRawX() - downX, dy = event.getRawY() - downY;
                    int slop = ViewConfiguration.get(getContext()).getScaledTouchSlop();
                    if (!held && (Math.abs(dx) > slop || Math.abs(dy) > slop)) {
                        removeCallbacks(hold);
                        pressed = false; // a swipe is not a tap
                        return true;
                    }
                    if (held && strip.moving && layout != null) {
                        dragged = true;
                        layout.y = clamp(Math.round(startOffset - dy));
                        int width = getResources().getDisplayMetrics().widthPixels;
                        boolean left = event.getRawX() < width / 2f;
                        if (left != strip.left) {
                            strip.left = left;
                            layout.gravity = (left ? Gravity.LEFT : Gravity.RIGHT) | Gravity.BOTTOM;
                            strip.refresh();
                        }
                        try { window.updateViewLayout(strip, layout); } catch (IllegalArgumentException ignored) {}
                    }
                    return true;
                case MotionEvent.ACTION_UP:
                    removeCallbacks(hold);
                    if (strip.moving) {
                        strip.moving = false;
                        if (layout != null) {
                            settings.edit().putString("side", strip.left ? "left" : "right")
                                .putInt("offset", layout.y).commit();
                        }
                        strip.refresh();
                    } else if (pressed && !held) {
                        emit(TARGETS[index], false);
                    }
                    pressed = false;
                    return true;
                case MotionEvent.ACTION_CANCEL:
                    removeCallbacks(hold);
                    if (strip.moving) { strip.moving = false; place(); }
                    pressed = false;
                    return true;
                default:
                    return true;
            }
        }

        private void onHold() {
            if (!pressed) return;
            held = true;
            if (index == 3) {
                ((Strip) getParent()).moving = true; // drag to move the tab
                ((Strip) getParent()).refresh();
            } else {
                emit(TARGETS[index], true);
            }
        }

        @Override protected void onDraw(Canvas canvas) {
            super.onDraw(canvas);
            // The navigator's 56 px calendar icon (assets/calendar*.png), drawn as vectors.
            float size = dp(56f / 1.875f);
            canvas.save();
            canvas.translate((getWidth() - size) / 2, (getHeight() - size) / 2);
            canvas.scale(size / 56, size / 56);
            String state = state(), base = state.split(":")[0];
            boolean filled = "on".equals(base);
            ink.setColor(Color.BLACK);
            ink.setStyle(Paint.Style.FILL);
            canvas.drawRoundRect(new RectF(15, 5, 20, 12), 2, 2, ink);
            canvas.drawRoundRect(new RectF(36, 5, 41, 12), 2, 2, ink);
            RectF frame = new RectF(7, 13, 49, 49);
            if (filled) {
                canvas.drawRoundRect(new RectF(5, 11, 51, 51), 4, 4, ink);
            } else {
                ink.setColor(Color.WHITE);
                canvas.drawRoundRect(frame, 2, 2, ink);
                ink.setColor(Color.BLACK);
                ink.setStyle(Paint.Style.STROKE);
                ink.setStrokeWidth(4);
                canvas.drawRoundRect(frame, 2, 2, ink);
            }
            ink.setStyle(Paint.Style.FILL);
            if (index == 3) {
                // B: a 3 x 3 grid of days.
                for (int row = 0; row < 3; row++)
                    for (int col = 0; col < 3; col++)
                        canvas.drawRect(14 + col * 11, 19 + row * 9, 20 + col * 11, 24 + row * 9, ink);
            } else {
                ink.setColor(filled ? Color.WHITE : Color.BLACK);
                ink.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
                ink.setTextAlign(Paint.Align.CENTER);
                ink.setTextSize(LABELS[index].length() > 1 ? 25 : 27);
                canvas.drawText(LABELS[index], 28, 41, ink);
                String mark = state.contains(":") ? state.substring(state.indexOf(':') + 1) : "";
                if (filled && ("update".equals(mark) || "fetch".equals(mark))) {
                    // Issue #10: white-rimmed dot, top right. Black = update, gray = not confirmed.
                    ink.setColor(Color.WHITE);
                    canvas.drawCircle(49, 10, 10, ink);
                    ink.setColor("update".equals(mark) ? Color.BLACK : 0xff999999);
                    canvas.drawCircle(49, 10, 6, ink);
                } else if ("error".equals(base)) {
                    ink.setColor(Color.BLACK);
                    ink.setTextSize(22);
                    canvas.drawText("!", 51, 14, ink);
                }
            }
            canvas.restore();
        }
    }
}
