import { eventFont } from "./paperStyle";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  BackHandler,
  Image,
  Modal,
  PixelRatio,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { dayKey } from "./calendar";
import { shiftMonth } from "./monthly";
import {
  dayAppearance,
  eventPreview,
  jumpMonth,
  monthDays,
  noteKeys,
  sourceIcons,
} from "./navigatorModel";
import { floatingTab } from "./floatingTab";
import { defaultWorkHours, workTimeLabel } from "./workHours";
import artwork from "./source-icons.json";

const ink = "#000000",
  muted = "#777777",
  border = "#AAAAAA",
  shade = "#D8D8D8";
const pixel = 1 / PixelRatio.get();
const px = (value) => value * pixel;
const toolbarArt = {
  menu: require("../assets/menu.png"),
  refresh: require("../assets/refresh.png"),
  add: require("../assets/add.png"),
  30: [
    require("../assets/calendar30off.png"),
    require("../assets/calendar30on.png"),
  ],
  7: [
    require("../assets/calendar7off.png"),
    require("../assets/calendar7on.png"),
  ],
  1: [
    require("../assets/calendar1off.png"),
    require("../assets/calendar1on.png"),
  ],
};
const hourLabel = (hour) => String(hour).padStart(2, "0") + ":00";
function Toggle({ on, title, onPress, disabled }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityState={{ checked: on, disabled: !!disabled }}
      onPress={onPress}
      disabled={disabled}
      style={s.toggle}
    >
      <Text style={s.regular}>{on ? "ON" : "OFF"}</Text>
      <View style={[s.pill, on && s.pillOn]}>
        <View style={[s.knob, on && s.knobOn]} />
      </View>
    </Pressable>
  );
}
function SettingRow({ label, children }) {
  return (
    <View style={s.settingRow}>
      <Text style={s.regular}>{label}</Text>
      {children}
    </View>
  );
}
function Section({ label, children }) {
  return (
    <View style={[s.settingRow, s.section]}>
      <Text style={s.heading}>{label}</Text>
      {children}
    </View>
  );
}
const kinds = [
  ["month", "30", "月間"],
  ["week", "7", "週間"],
  ["day", "1", "日次"],
];

function Icon({ name, size = 19 }) {
  return artwork[name] ? (
    <Image
      source={{ uri: artwork[name] }}
      fadeDuration={0}
      resizeMethod="scale"
      style={[s.icon, { width: px(size), height: px(size) }]}
    />
  ) : null;
}
const Control = React.memo(function Control({
  label,
  title,
  onPress,
  onLongPress,
  selected,
  disabled,
  toolbar = false,
  calendar = false,
  art,
  failed,
  pending,
  buttonStyle,
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title || label}
      accessibilityState={{ disabled: !!disabled, selected: !!selected }}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      style={[
        s.control,
        toolbar ? s.toolbarControl : s.outline,
        disabled && s.disabled,
        buttonStyle,
      ]}
    >
      {art || calendar ? (
        <Image
          source={
            calendar ? toolbarArt[label][selected ? 1 : 0] : toolbarArt[art]
          }
          fadeDuration={0}
          style={{
            width: px(calendar ? 56 : 48),
            height: px(calendar ? 56 : 48),
          }}
        />
      ) : (
        <Text
          style={[s.controlText, selected && s.selected, disabled && s.dim]}
        >
          {label}
        </Text>
      )}
      {failed && <Text style={s.failureBadge}>!</Text>}
      {/* Issue #10: white-rimmed dot, top right. Update needed = black,
          fetch failed / not fetched / not confirmed = gray. */}
      {(pending === "update" || pending === "fetch") && (
        <View style={[s.updateBadge, pending === "fetch" && s.fetchBadge]} />
      )}
    </Pressable>
  );
});
function Dialog({ title, close, children, inline = false }) {
  const content = (
    <View style={s.dialogShell}>
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={close}
        accessibilityLabel="閉じる"
      />
      <View style={s.dialog}>
        <Text style={s.dialogTitle}>{title}</Text>
        <ScrollView
          bounces={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={s.dialogContent}
        >
          {children}
        </ScrollView>
      </View>
    </View>
  );
  if (inline) return <View style={StyleSheet.absoluteFill}>{content}</View>;
  return (
    <Modal visible transparent animationType="none" onRequestClose={close}>
      {content}
    </Modal>
  );
}
const DayCell = React.memo(function DayCell({
  date,
  month,
  holidays,
  index,
  isSelected,
  isToday,
  selected,
  marked,
  list,
}) {
  const { holiday, shaded } = dayAppearance(date, holidays);
  const preview = eventPreview(list);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={date + (marked ? " 作成済み" : "")}
      accessibilityState={{ selected: isSelected }}
      onPress={() => selected(date)}
      style={[s.cell, index % 7 === 0 && s.firstCell, shaded && s.shaded]}
    >
      <View style={s.dateRow}>
        <Text
          style={[s.date, !date.startsWith(month) && s.dim, isToday && s.today]}
        >
          {Number(date.slice(-2))}
        </Text>
        {!!holiday && (
          <Text numberOfLines={1} style={s.holiday}>
            {holiday}
          </Text>
        )}
        {marked && <View style={s.mark} />}
      </View>
      {preview.events.map((row, i) => (
        <View key={i} style={s.event}>
          <Icon name={row.calendarIcon} />
          <Text style={s.eventText} allowFontScaling={false} numberOfLines={1}>
            {row.title}
          </Text>
        </View>
      ))}
      {!!preview.overflow && (
        <View style={s.event}>
          <Text style={s.eventText} allowFontScaling={false} numberOfLines={1}>
            ほか{preview.overflow}件
          </Text>
        </View>
      )}
      {isSelected && (
        <View
          pointerEvents="none"
          style={[StyleSheet.absoluteFill, s.cellSelection]}
        />
      )}
    </Pressable>
  );
});

export function Navigator({
  day,
  selected,
  entries,
  marked,
  flags,
  updates = {},
  sources,
  status,
  fetchLines = [],
  notice,
  busy,
  loading,
  ready,
  refresh,
  requestNote,
  updateNote,
  confirmation,
  cancelNote,
  approveNote,
  settings,
  openSettings,
  closeSettings,
  settingsValue,
  saveSetting,
  tabEnabled,
  toggleTab,
  tabPosition,
  moveTab,
  updatePrompt,
  clearUpdatePrompt,
  saveCalendar,
  pickCalendarFile,
  readCalendarUrl,
  cancelCalendarPick,
  setCalendarVisible,
  deleteCalendar,
  fromTab,
  close,
}) {
  const [preview, setPreview] = useState(null);
  const [updateKind, setUpdateKind] = useState(null);
  // Issue #13: a long press on the floating tab's 30 / 7 / 1 opens the same dialog.
  useEffect(() => {
    if (!updatePrompt) return;
    setUpdateKind(updatePrompt);
    clearUpdatePrompt?.();
  }, [updatePrompt]);
  const savingVisibility = useRef(false);
  const holidays =
    preview?.kind === "holiday"
      ? preview.visible
      : settingsValue.holidays !== false;
  async function previewVisibility(next, save) {
    if (savingVisibility.current || loading) return;
    savingVisibility.current = true;
    setPreview(next);
    try {
      await save();
    } finally {
      savingVisibility.current = false;
      setPreview(null);
    }
  }
  const [year, setYear] = useState(null);
  const choosingMonth = year !== null;
  const [draft, setDraft] = useState(null);
  const [range, setRange] = useState(null);
  const [editingWorkHours, setEditingWorkHours] = useState(false);
  const workHours = settingsValue.workHours ?? defaultWorkHours;
  const [diagnostics, setDiagnostics] = useState(false);
  const [overlayState, setOverlayState] = useState("");
  const [error, setError] = useState("");
  const [picking, setPicking] = useState(false);
  // Issue #17: a file or TXT selection in progress. Unlike saving (picking), it never
  // locks the dialog: 取消 and back give it up, and its late answer is ignored.
  const [selecting, setSelecting] = useState(false);
  const selection = useRef(0);
  function stopSelecting() {
    selection.current++;
    setSelecting(false);
    cancelCalendarPick?.();
  }
  const editingCalendar = draft !== null;
  const inlineDialog = choosingMonth || editingCalendar || range !== null || updateKind !== null;
  useEffect(() => {
    if (!inlineDialog) return;
    const subscription = BackHandler.addEventListener(
      "hardwareBackPress",
      () => {
        if (choosingMonth) setYear(null);
        else if (updateKind !== null) setUpdateKind(null);
        else if (range !== null) setRange(null);
        else if (selecting) stopSelecting();
        else if (!picking) setDraft(null);
        return true;
      },
    );
    return () => subscription.remove();
  }, [choosingMonth, inlineDialog, picking, range, selecting, updateKind]);
  // The dialog closed some other way: its pick must not fill a later dialog.
  useEffect(() => {
    if (!editingCalendar && selecting) stopSelecting();
  }, [editingCalendar, selecting]);
  const month = day.slice(0, 7);
  const today = dayKey();
  const dates = useMemo(() => monthDays(month + "-01"), [month]);
  const calendarPreview = preview?.kind === "calendar" ? preview : null;
  const calendars = useMemo(
    () => entries(dates, calendarPreview),
    [dates, entries, calendarPreview],
  );
  const updateDraft = (value) =>
    setDraft((current) => current && { ...current, ...value });
  const changeKind = (kind) =>
    updateDraft({
      kind,
      source: kind === draft.originalKind ? draft.originalSource : "",
    });
  function edit(calendar) {
    setError("");
    setDraft(
      calendar
        ? {
            ...calendar,
            originalKind: calendar.kind,
            originalSource: calendar.source,
          }
        : { kind: "file", name: "", source: "", icon: "" },
    );
  }
  async function importSource(kind) {
    if (picking || selecting) return;
    const id = ++selection.current;
    setSelecting(true);
    setError("");
    try {
      const value = await (kind === "file"
        ? pickCalendarFile()
        : readCalendarUrl());
      if (id === selection.current && value != null)
        updateDraft({ source: value });
    } catch (error) {
      if (id !== selection.current) return;
      setError(
        kind === "file"
          ? "ICSファイルを選択できません"
          : error?.code === "TEXT_READ"
            ? "TXTを読み込めません。UTF-8形式（16 KB以下）で保存してください。"
            : "TXTにHTTPSの購読URLを1件だけ入力してください。",
      );
    } finally {
      if (id === selection.current) setSelecting(false);
    }
  }
  async function finishDraft() {
    if (picking || selecting) return;
    setPicking(true);
    try {
      await saveCalendar(draft);
      setDraft(null);
    } catch (e) {
      setError(e.message);
    } finally {
      setPicking(false);
    }
  }
  return (
    <View style={s.root}>
      <View
        style={s.toolbar}
        importantForAccessibility={
          inlineDialog ? "no-hide-descendants" : "auto"
        }
      >
        <Control
          toolbar
          label="設定"
          art="menu"
          title="設定メニュー"
          onPress={settings ? closeSettings : openSettings}
        />
        <View
          style={s.leftTools}
          pointerEvents={settings ? "none" : "auto"}
          importantForAccessibility={settings ? "no-hide-descendants" : "auto"}
        >
          {kinds.map(([kind, label, name]) => (
            <Control
              key={kind}
              toolbar
              calendar
              label={label}
              title={
                name +
                "ノート " +
                (flags[kind] === true
                  ? updates[kind] === "update"
                    ? "表示（予定の更新あり）"
                    : updates[kind] === "fetch"
                      ? "表示（予定未確認）"
                      : "表示"
                  : flags[kind] === false
                    ? "作成"
                    : flags[kind] === "error"
                      ? "確認失敗"
                      : "確認中")
              }
              selected={flags[kind] === true}
              failed={flags[kind] === "error"}
              pending={flags[kind] === true ? updates[kind] : undefined}
              disabled={
                busy || !ready || settings
              }
              onPress={() => requestNote(kind)}
              onLongPress={flags[kind] === true && updateNote ? () => setUpdateKind(kind) : undefined}
            />
          ))}
        </View>
        <View
          style={s.centerTools}
          pointerEvents={settings ? "none" : "auto"}
          importantForAccessibility={settings ? "no-hide-descendants" : "auto"}
        >
          <Control
            toolbar
            label="◀"
            title="前月"
            onPress={() => selected(shiftMonth(day, -1))}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="年月を選択"
            onPress={() => setYear(Number(day.slice(0, 4)))}
            style={s.period}
          >
            <Text style={s.periodText}>
              {day.slice(0, 4)}年{Number(day.slice(5, 7))}月
            </Text>
          </Pressable>
          <Control
            toolbar
            label="▶"
            title="翌月"
            onPress={() => selected(shiftMonth(day, 1))}
          />
        </View>
        <View
          style={s.rightTools}
          pointerEvents={settings ? "none" : "auto"}
          importantForAccessibility={settings ? "no-hide-descendants" : "auto"}
        >
          <Control toolbar label="今日" onPress={() => selected(today)} />
          <Control
            toolbar
            label="更新"
            art="refresh"
            title="更新"
            disabled={!ready || loading || preview !== null}
            onPress={refresh}
          />
          {(fromTab || tabEnabled) && (
            <Control
              toolbar
              label="閉じる"
              title="起動元へ戻る"
              onPress={close}
            />
          )}
        </View>
      </View>
      <View
        style={s.body}
        importantForAccessibility={
          inlineDialog ? "no-hide-descendants" : "auto"
        }
      >
        <View style={s.weekdays}>
          {Array.from("月火水木金土日", (name) => (
            <Text key={name} allowFontScaling={false} style={s.weekday}>
              {name}
            </Text>
          ))}
        </View>
        <View style={s.days}>
          {Array.from({ length: 6 }, (_, week) => (
            <View style={s.week} key={week}>
              {dates.slice(week * 7, week * 7 + 7).map((date, i) => (
                <DayCell
                  key={date}
                  {...{
                    date,
                    month,
                    holidays,
                    index: i,
                    isSelected: date === day,
                    isToday: date === today,
                    selected,
                  }}
                  marked={marked[date]}
                  list={calendars[week * 7 + i]}
                />
              ))}
            </View>
          ))}
        </View>
        <View style={s.status}>
          {!!notice && !settings && (
            <Text accessibilityLiveRegion="polite" style={s.small}>
              {notice}
            </Text>
          )}
          {/* Issue #9: fetch results, kept apart from the note notice above. One
              line per calendar, cut at the end; the settings screen has the rest. */}
          {fetchLines.map((line, i) => (
            <Text
              key={i}
              numberOfLines={1}
              ellipsizeMode="tail"
              accessibilityLiveRegion="polite"
              style={s.small}
            >
              {line}
            </Text>
          ))}
        </View>
        {settings && (
          <>
            <Pressable
              accessibilityLabel="設定を閉じる"
              style={StyleSheet.absoluteFill}
              onPress={closeSettings}
            />
            <View style={s.drawer}>
              <Text style={s.drawerTitle}>設定</Text>
              <View style={s.drawerContent}>
                <Section label="カレンダー">
                  <Control
                    toolbar
                    label="追加"
                    art="add"
                    disabled={busy || loading || preview !== null}
                    onPress={() => edit(null)}
                  />
                </Section>
                <ScrollView
                  style={s.calendars}
                  keyboardShouldPersistTaps="handled"
                >
                  {sources.map((calendar) => (
                    <View style={s.source} key={calendar.id}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={calendar.name + "を編集"}
                        style={s.sourceMain}
                        disabled={busy || loading || preview !== null}
                        onPress={() => edit(calendar)}
                      >
                        <View style={s.row}>
                          <Icon name={calendar.icon} size={34} />
                          <Text numberOfLines={1} style={s.sourceName}>
                            {calendar.name}
                          </Text>
                        </View>
                        <Text style={s.small}>
                          {calendar.kind === "file" ? "ローカルICS" : "URL購読"}
                        </Text>
                        <Text style={s.small}>
                          {calendar.status || "未取得"}　
                          {calendar.lastSuccess
                            ? "最終成功 " +
                              new Date(calendar.lastSuccess).toLocaleString(
                                "ja-JP",
                              )
                            : "最終成功なし"}
                        </Text>
                      </Pressable>
                      <Toggle
                        on={
                          calendarPreview?.id === calendar.id
                            ? calendarPreview.visible
                            : calendar.visible !== false
                        }
                        title={calendar.name + "の表示切替"}
                        disabled={busy || loading || preview !== null}
                        onPress={() => {
                          const visible = calendar.visible === false;
                          void previewVisibility(
                            { kind: "calendar", id: calendar.id, visible },
                            () => setCalendarVisible(calendar, visible),
                          );
                        }}
                      />
                    </View>
                  ))}
                </ScrollView>
                <Section label="手帳" />
                <SettingRow label="日本の祝日を表示">
                  <Toggle
                    on={holidays}
                    title="日本の祝日を表示"
                    disabled={loading || preview !== null}
                    onPress={() => {
                      void previewVisibility(
                        { kind: "holiday", visible: !holidays },
                        () => saveSetting({ holidays: !holidays }),
                      );
                    }}
                  />
                </SettingRow>
                <SettingRow label="時間軸">
                  <Control
                    toolbar
                    label={
                      settingsValue.range.map(hourLabel).join("〜") + "　›"
                    }
                    title="時間軸"
                    disabled={loading || preview !== null}
                    onPress={() => {
                      setError("");
                      setEditingWorkHours(false);
                      setRange(settingsValue.range);
                    }}
                  />
                </SettingRow>
                <SettingRow label="非稼働時間をグレー表示">
                  <Toggle
                    title="非稼働時間をグレー表示"
                    on={settingsValue.shadeNonWorking !== false}
                    disabled={loading || preview !== null}
                    onPress={() => saveSetting({ shadeNonWorking: settingsValue.shadeNonWorking === false })}
                  />
                </SettingRow>
                <SettingRow label="稼働時間">
                  <Control
                    toolbar
                    label={workHours.map(workTimeLabel).join("〜") + "　›"}
                    title="稼働開始・終了時刻"
                    disabled={loading || preview !== null}
                    onPress={() => {
                      setEditingWorkHours(true);
                      setRange(workHours);
                    }}
                  />
                </SettingRow>
                <Section label="起動方法" />
                <SettingRow label="フローティングタブ">
                  <Toggle
                    title="フローティングタブ"
                    on={tabEnabled}
                    disabled={busy}
                    onPress={toggleTab}
                  />
                </SettingRow>
                {/* Issue #13: the four buttons move together. The navigator button can
                    also be held and dragged on the screen. */}
                {tabEnabled && tabPosition && moveTab && (
                  <SettingRow label="タブの位置">
                    <View style={s.row}>
                      <Control
                        toolbar
                        label={tabPosition.side === "left" ? "左" : "右"}
                        title="タブを左右の反対側へ移動"
                        disabled={busy}
                        onPress={() => moveTab("side")}
                      />
                      <Control
                        toolbar
                        label="上へ"
                        title="タブを上へ移動"
                        disabled={busy || tabPosition.offset >= tabPosition.maxOffset}
                        onPress={() => moveTab("up")}
                      />
                      <Control
                        toolbar
                        label="下へ"
                        title="タブを下へ移動"
                        disabled={busy || tabPosition.offset <= 0}
                        onPress={() => moveTab("down")}
                      />
                      <Control
                        toolbar
                        label="初期位置"
                        title="タブを初期位置（右下）へ戻す"
                        disabled={busy}
                        onPress={() => moveTab("reset")}
                      />
                    </View>
                  </SettingRow>
                )}
                <Section label="システム情報" />
                <SettingRow label="保存先">
                  <Text style={[s.regular, s.wrapValue]}>{settingsValue.noteRoot}</Text>
                </SettingRow>
                <SettingRow label="詳細・診断情報">
                  <Control
                    toolbar
                    label="›"
                    title="詳細・診断情報"
                    onPress={() => {
                      setDiagnostics(true);
                      floatingTab
                        .status()
                        .then(setOverlayState, () =>
                          setOverlayState("確認失敗"),
                        );
                    }}
                  />
                </SettingRow>
                {!!notice && <Text style={s.small}>{notice}</Text>}
              </View>
              <View style={s.footer}>
                <Text style={s.small}>手帳</Text>
                <Text style={s.small}>{settingsValue.version}</Text>
              </View>
            </View>
          </>
        )}
      </View>
      {year !== null && (
        <Dialog inline title={year + "年"} close={() => setYear(null)}>
          <View style={s.yearNavigation}>
            <Control
              label="前年"
              onPress={() => setYear(Math.max(1900, year - 1))}
            />
            <Control
              label="翌年"
              onPress={() => setYear(Math.min(2099, year + 1))}
            />
          </View>
          {[0, 6].map((offset) => (
            <View key={offset} style={s.monthButtons}>
              {Array.from({ length: 6 }, (_, i) => {
                const monthNumber = offset + i + 1;
                return (
                  <Control
                    key={monthNumber}
                    label={monthNumber + "月"}
                    buttonStyle={s.monthButton}
                    onPress={() => {
                      selected(jumpMonth(day, year, monthNumber));
                      setYear(null);
                    }}
                  />
                );
              })}
            </View>
          ))}
          <Control label="取消" onPress={() => setYear(null)} />
        </Dialog>
      )}
      {updateKind && (
        <Dialog inline title="予定を更新" close={() => setUpdateKind(null)}>
          <Text style={s.regular}>
            予定（自動更新）レイヤーを書き直します。このレイヤーに書いた内容は消去されます。
          </Text>
          <View style={s.row}>
            <Control label="取消" onPress={() => setUpdateKind(null)} />
            <Control label="予定を更新" disabled={busy} onPress={() => {
              const kind = updateKind;
              setUpdateKind(null);
              updateNote(kind);
            }} />
          </View>
        </Dialog>
      )}
      {confirmation && (
        <Dialog
          title={
            confirmation.empty
              ? "カレンダーは未取得です"
              : "ノートを作成しますか？"
          }
          close={cancelNote}
        >
          <Text style={s.regular}>
            {confirmation.empty ? "予定は反映されません。" : confirmation.label}
          </Text>
          <View style={s.row}>
            <Control label="戻る" onPress={cancelNote} />
            <Control
              label={confirmation.empty ? "予定なしで作成" : "作成"}
              disabled={busy}
              onPress={approveNote}
            />
          </View>
        </Dialog>
      )}
      {draft && (
        <Dialog
          inline
          title={draft.id ? "カレンダーを編集" : "カレンダーを追加"}
          close={() => !picking && setDraft(null)}
        >
          <Text style={s.label}>名前</Text>
          <View style={s.field}>
            <TextInput
              accessibilityLabel="カレンダー名"
              placeholder="カレンダー名"
              value={draft.name}
              onChangeText={(name) => updateDraft({ name })}
              style={s.input}
            />
            <Control
              toolbar
              label="⊗"
              title="名前を消去"
              onPress={() => updateDraft({ name: "" })}
            />
          </View>
          <Text style={s.label}>識別アイコン</Text>
          <View style={s.wrapped}>
            {[...Object.entries(sourceIcons), ["", "なし"]].map(
              ([id, text]) => (
                <Pressable
                  key={id}
                  accessibilityRole="button"
                  accessibilityLabel={text}
                  accessibilityState={{ selected: (draft.icon || "") === id }}
                  onPress={() => updateDraft({ icon: id })}
                  style={[
                    s.iconOption,
                    (draft.icon || "") === id && s.iconSelected,
                  ]}
                >
                  {id ? (
                    <Icon name={id} size={41} />
                  ) : (
                    <Text style={s.small}>なし</Text>
                  )}
                </Pressable>
              ),
            )}
          </View>
          <Text style={s.label}>取得方式</Text>
          <View style={s.row}>
            {[
              ["file", "ローカルICS"],
              ["url", "URL購読"],
            ].map(([kind, label]) => (
              <Pressable
                key={kind}
                style={s.radioRow}
                accessibilityRole="radio"
                accessibilityLabel={label}
                accessibilityState={{ checked: draft.kind === kind }}
                onPress={() => changeKind(kind)}
              >
                <View style={s.radio}>
                  {draft.kind === kind && <View style={s.radioDot} />}
                </View>
                <Text style={s.regular}>{label}</Text>
              </Pressable>
            ))}
          </View>
          <SettingRow label="削除された予定を非表示">
            <Toggle
              title="削除された予定を非表示"
              on={draft.followFeed === true}
              onPress={() =>
                updateDraft({ followFeed: draft.followFeed !== true })
              }
            />
          </SettingRow>
          {draft.kind === "file" ? (
            <>
              <Text style={s.label}>ICSファイル</Text>
              <View style={s.field}>
                <Text style={s.fieldText} numberOfLines={1}>
                  {draft.source.split("/").pop() || "ファイルを選択"}
                </Text>
                <Control
                  toolbar
                  label="選択　›"
                  title="ICSファイルを選択"
                  disabled={picking || selecting}
                  onPress={() => importSource("file")}
                />
              </View>
            </>
          ) : (
            <>
              <Text style={s.label}>購読URL</Text>
              <View style={s.field}>
                <TextInput
                  accessibilityLabel="ICS購読URL"
                  placeholder="HTTPSのICS購読URL"
                  value={draft.source}
                  onChangeText={(source) => updateDraft({ source })}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={s.input}
                />
                <Control
                  toolbar
                  label="⊗"
                  title="URLを消去"
                  onPress={() => updateDraft({ source: "" })}
                />
              </View>
              <View style={s.row}>
                <Control
                  label="TXTから取り込む"
                  disabled={picking || selecting}
                  onPress={() => importSource("url")}
                />
              </View>
              <Text style={s.small} accessibilityLiveRegion="polite">
                {draft.source
                  ? "URL入力済み。登録または保存を押すと取得します。"
                  : "登録または保存を押すと取得します。"}
              </Text>
            </>
          )}
          {!!draft.id && (
            <>
              <Text style={s.small}>
                取得元を変更すると別のカレンダーとして登録します。
              </Text>
              <View style={s.row}>
                <Control
                  label="削除…"
                  disabled={picking || selecting || loading}
                  onPress={() => deleteCalendar(draft, () => setDraft(null))}
                />
              </View>
            </>
          )}
          {!!error && <Text style={s.small}>{error}</Text>}
          <View style={s.actions}>
            <Control
              label="取消"
              disabled={picking}
              onPress={() => {
                if (selecting) stopSelecting();
                setDraft(null);
              }}
            />
            <Control
              label={draft.id ? "保存" : "登録"}
              disabled={picking || selecting || loading || !draft.source.trim()}
              onPress={finishDraft}
            />
          </View>
        </Dialog>
      )}
      {range && (
        <Dialog inline title={editingWorkHours ? "稼働時間の設定" : "時間軸の設定"} close={() => setRange(null)}>
          <View style={s.wheels}>
            {range.map((value, i) => {
              const stepSize = editingWorkHours ? 30 : 1;
              const lastValue = editingWorkHours ? 1440 : 24;
              const labelTime = editingWorkHours ? workTimeLabel : hourLabel;
              const min = i ? range[0] + stepSize : 0;
              const max = i ? lastValue : range[1] - stepSize;
              const title = i ? "終了" : "開始";
              const move = (step) =>
                setRange((old) =>
                  old.map((hour, j) => {
                    const lower = i ? old[0] + stepSize : 0;
                    const upper = i ? lastValue : old[1] - stepSize;
                    return i === j
                      ? Math.min(upper, Math.max(lower, hour + step * stepSize))
                      : hour;
                  }),
                );
              return (
                <View key={title} style={s.wheel}>
                  <Text style={s.label}>{title}</Text>
                  <Control
                    toolbar
                    label="▲"
                    title={title + "を早める"}
                    disabled={value <= min}
                    onPress={() => move(-1)}
                  />
                  <Text style={s.small}>
                    {value > min ? labelTime(value - stepSize) : "—"}
                  </Text>
                  <Text style={s.wheelValue}>{labelTime(value)}</Text>
                  <Text style={s.small}>
                    {value < max ? labelTime(value + stepSize) : "—"}
                  </Text>
                  <Control
                    toolbar
                    label="▼"
                    title={title + "を遅らせる"}
                    disabled={value >= max}
                    onPress={() => move(1)}
                  />
                </View>
              );
            })}
          </View>
          <Text style={s.small}>変更は新規作成するノートに適用します。</Text>
          <View style={s.actions}>
            <Control label="取消" onPress={() => setRange(null)} />
            <Control
              label="確定"
              disabled={loading}
              onPress={async () => {
                const change = editingWorkHours ? { workHours: range } : { range };
                if (await saveSetting(change)) setRange(null);
              }}
            />
          </View>
        </Dialog>
      )}
      {diagnostics && (
        <View style={s.diagnostics}>
          <View style={s.diagnosticHeader}>
            <Control
              toolbar
              label="〈"
              title="設定へ戻る"
              onPress={() => setDiagnostics(false)}
            />
            <Text style={s.heading}>詳細・診断情報</Text>
          </View>
          <ScrollView contentContainerStyle={s.diagnosticBody}>
            <Section label="システム情報" />
            <SettingRow label="手帳のバージョン">
              <Text style={s.regular}>{settingsValue.version}</Text>
            </SettingRow>
            <SettingRow label="ノートの保存先">
              <Text style={[s.regular, s.wrapValue]}>{settingsValue.noteRoot}</Text>
            </SettingRow>
            <SettingRow label="日本の祝日データ">
              <Text style={s.regular}>同梱版　1955–2027年</Text>
            </SettingRow>
            <SettingRow label="フローティングタブ">
              <Text style={s.regular}>{overlayState}</Text>
            </SettingRow>
            <Section label="カレンダー" />
            {sources.map((calendar, i) => (
              <View key={calendar.id}>
                <SettingRow label={"カレンダー " + (calendar.number ?? i + 1)}>
                  <Text style={s.regular}>{calendar.status || "未取得"}</Text>
                </SettingRow>
                <Text style={s.small}>
                  {calendar.kind === "file" ? "ローカルICS" : "URL購読"}　
                  {calendar.lastSuccess
                    ? "最終成功 " +
                      new Date(calendar.lastSuccess).toLocaleString("ja-JP")
                    : "最終成功なし"}
                </Text>
                {!!calendar.diagnostic && (
                  <SettingRow label="失敗した処理">
                    <Text style={s.small}>{calendar.diagnostic}</Text>
                  </SettingRow>
                )}
              </View>
            ))}
            {kinds
              .filter(([kind]) => flags[kind] === "error")
              .map(([kind, , name]) => (
                <SettingRow key={kind} label={name + "ノート"}>
                  <Text style={s.small}>確認失敗（ファイルの照会）</Text>
                </SettingRow>
              ))}
          </ScrollView>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#FFFFFF" },
  toolbar: {
    height: px(112),
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: px(2),
    borderColor: ink,
    paddingHorizontal: px(6),
  },
  leftTools: { flexDirection: "row", alignItems: "center" },
  centerTools: {
    position: "absolute",
    left: "33%",
    right: "33%",
    height: "100%",
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
  },
  rightTools: {
    marginLeft: "auto",
    flexDirection: "row",
    alignItems: "center",
  },
  period: {
    justifyContent: "center",
    alignItems: "center",
    height: "100%",
    paddingHorizontal: px(4),
  },
  periodText: {
    fontFamily: "serif",
    color: ink,
    fontSize: px(42),
    fontWeight: "600",
  },
  control: {
    minHeight: px(70),
    paddingHorizontal: px(15),
    justifyContent: "center",
    alignItems: "center",
  },
  toolbarControl: { minWidth: px(76), minHeight: px(70) },
  outline: {
    borderWidth: px(2),
    borderColor: ink,
    borderRadius: px(10),
    minWidth: px(148),
  },
  controlText: { color: ink, fontSize: px(30) },
  selected: { color: "#FFFFFF", backgroundColor: ink },
  disabled: { opacity: 0.55 },
  updateBadge: {
    position: "absolute",
    right: px(6),
    top: px(4),
    width: px(20),
    height: px(20),
    borderRadius: px(10),
    borderWidth: px(4),
    borderColor: "#FFFFFF",
    backgroundColor: ink,
  },
  fetchBadge: { backgroundColor: "#999999" },
  failureBadge: {
    position: "absolute",
    right: px(4),
    top: 0,
    fontSize: px(24),
    fontWeight: "700",
    color: ink,
  },
  dim: { color: muted },
  body: { flex: 1 },
  weekdays: {
    marginHorizontal: px(16),
    flexDirection: "row",
    alignItems: "center",
    height: px(72),
  },
  weekday: { flex: 1, textAlign: "center", color: ink, fontSize: px(32) },
  days: {
    flex: 1,
    marginHorizontal: px(16),
    borderTopWidth: pixel,
    borderColor: border,
  },
  week: { flex: 1, flexDirection: "row" },
  cell: {
    flex: 1,
    minWidth: 0,
    borderBottomWidth: pixel,
    borderRightWidth: pixel,
    borderColor: border,
    paddingHorizontal: px(10),
    paddingTop: px(9),
  },
  firstCell: { borderLeftWidth: pixel },
  shaded: { backgroundColor: shade },
  cellSelection: { borderWidth: px(3), borderColor: ink },
  today: { backgroundColor: ink, color: "#FFFFFF", borderRadius: px(22) },
  dateRow: {
    flexDirection: "row",
    alignItems: "center",
    height: px(46),
    gap: px(8),
    paddingRight: px(19),
  },
  date: {
    fontFamily: "serif",
    fontSize: px(35),
    width: px(43),
    height: px(43),
    textAlign: "center",
    textAlignVertical: "center",
    includeFontPadding: false,
    color: ink,
  },
  holiday: { flex: 1, color: ink, fontSize: px(20) },
  event: { flexDirection: "row", alignItems: "center", height: px(34), flexShrink: 0 },
  eventText: {
    flex: 1,
    color: ink,
    fontSize: px(eventFont),
    lineHeight: px(34),
    height: px(34),
    textAlignVertical: "center",
    includeFontPadding: false,
  },
  icon: { marginRight: px(4), flexShrink: 0 },
  mark: {
    position: "absolute",
    top: px(5),
    right: 0,
    width: px(11),
    height: px(11),
    borderRadius: px(6),
    backgroundColor: ink,
  },
  status: { height: px(188), paddingHorizontal: px(26), paddingTop: px(24) },
  small: { color: muted, fontSize: px(24) },
  regular: { color: ink, fontSize: px(30) },
  // v1.1.0: a long value (the folder while its move waits) wraps inside the row.
  wrapValue: { flexShrink: 1, textAlign: "right" },
  heading: { color: ink, fontSize: px(34), fontWeight: "600" },
  drawer: {
    position: "absolute",
    left: 0,
    top: 0,
    bottom: 0,
    width: "50%",
    backgroundColor: "#FFFFFF",
    borderRightWidth: px(2),
    borderColor: border,
  },
  drawerTitle: {
    backgroundColor: ink,
    color: "#FFFFFF",
    paddingHorizontal: px(35),
    height: px(78),
    textAlignVertical: "center",
    fontSize: px(34),
  },
  drawerContent: { flex: 1, paddingHorizontal: px(35) },
  calendars: { flexGrow: 0, flexShrink: 1 },
  source: {
    flexDirection: "row",
    alignItems: "center",
    gap: px(16),
    borderBottomWidth: px(2),
    borderColor: ink,
    paddingVertical: px(16),
    paddingRight: px(12),
    minHeight: px(125),
  },
  sourceMain: { flex: 1, minWidth: 0 },
  sourceName: { color: ink, fontSize: px(30), flex: 1 },
  footer: {
    height: px(88),
    borderTopWidth: px(2),
    borderColor: ink,
    marginHorizontal: px(35),
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    minHeight: px(90),
    borderBottomWidth: px(2),
    borderColor: ink,
    gap: px(10),
  },
  section: { marginTop: px(32), minHeight: px(65), borderBottomWidth: 0 },
  row: { flexDirection: "row", alignItems: "center", gap: px(16) },
  toggle: {
    flexDirection: "row",
    alignItems: "center",
    gap: px(12),
    minHeight: px(65),
  },
  pill: {
    width: px(89),
    height: px(46),
    borderWidth: px(3),
    borderColor: ink,
    borderRadius: px(30),
    justifyContent: "center",
    paddingHorizontal: px(5),
  },
  pillOn: { backgroundColor: ink, alignItems: "flex-end" },
  knob: {
    width: px(29),
    height: px(29),
    borderRadius: px(15),
    backgroundColor: ink,
  },
  knobOn: { backgroundColor: "#FFFFFF" },
  yearNavigation: { flexDirection: "row", justifyContent: "space-between" },
  monthButtons: { flexDirection: "row", gap: px(16) },
  monthButton: { flex: 1, minWidth: 0 },
  wrapped: { flexDirection: "row", flexWrap: "wrap" },
  dialogShell: { flex: 1, justifyContent: "center", alignItems: "center" },
  dialog: {
    backgroundColor: "#FFFFFF",
    width: "75.5%",
    maxHeight: "94%",
    borderWidth: px(2),
    borderColor: ink,
    borderRadius: px(12),
    overflow: "hidden",
  },
  dialogTitle: {
    color: ink,
    fontSize: px(37),
    fontWeight: "600",
    height: px(94),
    textAlign: "center",
    textAlignVertical: "center",
    borderBottomWidth: px(2),
    borderColor: ink,
  },
  dialogContent: {
    paddingHorizontal: px(55),
    paddingTop: px(36),
    paddingBottom: px(42),
    gap: px(10),
  },
  label: { color: ink, fontSize: px(28), fontWeight: "600", marginTop: px(14) },
  field: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: px(71),
    borderBottomWidth: px(2),
    borderColor: ink,
  },
  input: {
    flex: 1,
    minHeight: px(70),
    padding: 0,
    color: ink,
    fontSize: px(30),
  },
  fieldText: { flex: 1, color: ink, fontSize: px(30) },
  iconOption: {
    width: "15.65%",
    marginRight: "1%",
    marginBottom: px(8),
    height: px(66),
    alignItems: "center",
    justifyContent: "center",
    borderWidth: pixel,
    borderColor: "#CCCCCC",
  },
  iconSelected: { borderWidth: px(3), borderColor: ink },
  radioRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: px(14),
    marginRight: px(16),
    minHeight: px(70),
  },
  radio: {
    width: px(31),
    height: px(31),
    borderWidth: px(3),
    borderColor: ink,
    borderRadius: px(17),
    justifyContent: "center",
    alignItems: "center",
  },
  radioDot: {
    width: px(17),
    height: px(17),
    backgroundColor: ink,
    borderRadius: px(9),
  },
  actions: {
    flexDirection: "row",
    justifyContent: "center",
    gap: px(32),
    marginTop: px(25),
  },
  wheels: {
    flexDirection: "row",
    justifyContent: "space-evenly",
    marginBottom: px(20),
  },
  wheel: { alignItems: "center", gap: px(10) },
  wheelValue: {
    color: ink,
    fontSize: px(43),
    paddingHorizontal: px(30),
    borderTopWidth: px(2),
    borderBottomWidth: px(2),
    borderColor: border,
  },
  diagnostics: { ...StyleSheet.absoluteFillObject, backgroundColor: "#FFFFFF" },
  diagnosticHeader: {
    height: px(112),
    borderBottomWidth: px(2),
    borderColor: ink,
    flexDirection: "row",
    alignItems: "center",
    gap: px(34),
  },
  diagnosticBody: { paddingHorizontal: px(64), paddingTop: px(25) },
});
