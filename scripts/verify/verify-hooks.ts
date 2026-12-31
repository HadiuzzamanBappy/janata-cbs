/**
 * Automated Verification Suite for the React Hooks (@/hooks, @/components/cbs-screen and the
 * record screens built on them)
 *
 * The screens talk to the offline core (@mock/core), so every record case shows the requests the
 * core really got. Each case shows its Input and Output:
 * 1. @/hooks: access, activity, idle logout, single browser tab, container width
 * 2. Shared screen hooks: tab persistence, idempotency keys, the unsaved-changes guard, record
 *    lookup, hotkeys behind a dialog
 * 3. useRecordEditor on a form (OpsForm): opening, new entries, every action and what it shows next,
 *    failures
 * 4. useRecordEditor on the four designers: the same steps, so no screen drifts from the others;
 *    and Form Design's "Copy from form" and dropdown options
 * 5. Each designer's General tab: the audit panel (the open record's own stamp, NEW for a new one)
 *    and Model Config's Other Tables
 * 6. The form header: the function and status badges, a tab whose first read failed, a disabled button
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-hooks.ts
 */

import { mock } from "node:test";
import * as React from "react";
import {
  act,
  browser,
  createReport,
  openPeerChannel,
  type RenderedHook,
  renderHook,
  stubServerOnly,
  waitFor,
} from "./hook-harness";

type AnyRecord = Record<string, unknown>;

async function runSuite() {
  stubServerOnly();
  const { AppRouterContext } = await import(
    "next/dist/shared/lib/app-router-context.shared-runtime"
  );
  const { mockCore } = await import("@mock/core");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const hooks = await import("@/hooks");
  const screen = await import("@/components/cbs-screen");
  const { toast } = await import("@/components/ui/toast");
  const { useFormActions } = await import("@/features/operations/forms/hooks/use-form-actions");
  const { useFormSchema } = await import("@/features/operations/forms/hooks/use-form-schema");
  const { useFormState } = await import("@/features/operations/forms/hooks/use-form-state");
  const { useFormConfig } = await import("@/features/system/form-config/hooks/use-form-config");
  const { SysFormConfig } = await import("@/features/system/form-config");
  const { InspectorLookupConfig } = await import(
    "@/features/system/form-config/components/designer/inspector/inspector-lookup-config"
  );
  const { SysInquiryConfig } = await import("@/features/system/inquiry-config");
  const { SysMenuDesigner } = await import("@/features/system/menu-designer");
  const { SysModelConfig } = await import("@/features/system/model-config");
  const { useInquiryConfig } = await import(
    "@/features/system/inquiry-config/hooks/use-inquiry-config"
  );
  const { useMenuDesigner } = await import(
    "@/features/system/menu-designer/hooks/use-menu-designer"
  );
  const { useModelConfig } = await import("@/features/system/model-config/hooks/use-model-config");
  const { CBS_RECORD_ACTION } = await import("@/lib/cbs-access");
  const { cbs } = await import("@/lib/cbs-client");
  const { registerCommandAdapter } = await import("@/lib/cbs-command");
  const { ScreenShownContext, useCbsHotkeys } = await import("@/lib/cbs-hotkeys");
  const { CBS_SCREEN_MESSAGE, getTabInstanceId } = await import("@/lib/cbs-screen");
  const { clientConfig } = await import("@/lib/core-config");
  const { readAuditStamp, serializeFormConfigRecord } = await import("@/lib/data-parsers");
  const { buildCoreReply, formConfigRecordSchema } = await import("@/lib/data-schemas");
  const store = await import("@/store");
  const {
    CBS_EDIT_MODE,
    CBS_IDLE_MODE,
    CBS_RECORD_ORIGIN,
    CBS_VIEW_MODE,
    CbsControlTable,
    CbsCorePath,
    CbsRecordFunction,
    CbsRecordStatus,
    CoreStatus,
  } = await import("@/types");
  const { check, finish } = createReport(
    "REACT HOOK VERIFICATION (@/hooks, screen hooks, record screens)",
  );
  const Stores = store.CbsAppStoreProvider;

  // ── The browser's server: the offline core behind `/api/proxy` ──
  const USER = {
    userId: "MAKER01",
    branchCode: "JB1001",
    branchName: "Dhaka",
    fullName: "Test Operator",
    userRole: [],
    accessibility: Object.values(CbsRecordFunction),
    txnDate: "2026-12-24",
    commandLine: true,
    initLogin: false,
  };
  interface Sent {
    readonly line: string;
    readonly context: AnyRecord;
  }
  let sent: Sent[] = [];
  let apiCalls: string[] = [];
  let toasts: string[] = [];
  /** Answers instead of the core, for the next request only (an outage) */
  let nextStatus: (typeof CoreStatus)[keyof typeof CoreStatus] | null = null;
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    const url = String(input);
    const answer = (reply: unknown, status = 200) =>
      new Response(JSON.stringify(reply), { status });
    if (url !== clientConfig.routes.api.proxy) {
      apiCalls.push(url);
      return answer(buildCoreReply(CoreStatus.TWOZ0, { data: USER }));
    }
    const { context, data } = JSON.parse(String(init?.body));
    const { requestType, recordFunction, controlName } = context;
    sent.push({
      line: `${requestType}+${recordFunction} ${controlName} ${data.recordId ?? ""}`.trim(),
      context,
    });
    if (nextStatus) {
      const status = nextStatus;
      nextStatus = null;
      return answer(buildCoreReply(status), status.http);
    }
    const body = {
      context: {
        authLevel: 1,
        servicePath: "default",
        channel: "web-client",
        ...context,
        userId: USER.userId,
        branchCode: USER.branchCode,
      },
      data,
    };
    const { httpStatus, reply } = mockCore(CbsCorePath.TRANSACTION, body, "mock-token-MAKER01");
    return answer(reply, httpStatus);
  }) as typeof fetch;
  (
    toast as unknown as Record<
      string,
      (listener: (event: { options: { title: string } }) => void) => void
    >
  )[" subscribe"]((event) => toasts.push(event.options.title));
  registerCommandAdapter({ notify: ({ title }) => void toasts.push(title) });

  /** What was sent and shown since the last call. */
  const since = () => {
    const seen = { sent: sent.map((request) => request.line), toasts };
    sent = [];
    toasts = [];
    return seen;
  };
  const same = (actual: unknown, expected: unknown) =>
    JSON.stringify(actual) === JSON.stringify(expected);

  /** A workbench tab as an earlier page (or a popup) left it, for a screen to start from. */
  const TAB = "tab-1";
  const restoreTab = (tab: AnyRecord | null) => {
    browser.sessionStorage.clear();
    if (!tab) return;
    const saved = { id: TAB, title: "T", componentName: "T", instanceNumber: 1, ...tab };
    browser.sessionStorage.setItem(
      clientConfig.storage.session.workbenchTabs,
      JSON.stringify({ state: { tabs: [saved], activeTabId: TAB }, version: 0 }),
    );
  };

  // ── 1. @/hooks ──
  const maker = await renderHook(() => {
    const open = {
      mode: CBS_VIEW_MODE,
      recordOrigin: CBS_RECORD_ORIGIN.LOADED,
      recordStatus: CbsRecordStatus.INAU,
      openFunction: CbsRecordFunction.AUTHORIZE,
    };
    return {
      own: hooks.useCbsAccess({ ...open, recordInputter: "MAKER01" }),
      others: hooks.useCbsAccess({ ...open, recordInputter: "MAKER02" }),
    };
  }, Stores);
  await act();
  const { own, others } = maker.current;
  const ownReason = own.getDisableReason(CBS_RECORD_ACTION.AUTHORIZE);
  await maker.unmount();
  check(
    "1.1 useCbsAccess judges with the signed-on user: they may authorize another maker's record, never their own",
    "MAKER01 · INAU record of MAKER01 · of MAKER02",
    {
      own: own.can(CBS_RECORD_ACTION.AUTHORIZE),
      ownReason,
      others: others.can(CBS_RECORD_ACTION.AUTHORIZE),
    },
    !own.can(CBS_RECORD_ACTION.AUTHORIZE) &&
      own.isFourEyesViolation &&
      Boolean(ownReason) &&
      others.can(CBS_RECORD_ACTION.AUTHORIZE),
  );

  const lastActivity = clientConfig.storage.local.lastActivity;
  const at = Date.parse("2026-12-24T10:00:00Z");
  mock.timers.enable({ apis: ["setInterval", "Date"], now: at });
  const recorded: number[] = [];
  const reporter = await renderHook(() =>
    hooks.useActivityReporter((now) => void recorded.push(now - at)),
  );
  for (const wait of [1000, 1500, 500, 2000]) {
    mock.timers.tick(wait);
    await act(() => browser.fire("keydown"));
  }
  const written = Number(browser.localStorage.getItem(lastActivity)) - at;
  await reporter.unmount();
  check(
    "1.2 useActivityReporter writes the shared activity time at most once every 2 seconds, and stops listening when its screen closes",
    "keydown at 1 s, 2.5 s, 3 s, 5 s",
    { recorded, written, listeners: browser.countListeners("keydown") },
    same(recorded, [2500, 5000]) && written === 5000 && browser.countListeners("keydown") === 0,
  );

  const pushed: string[] = [];
  const router = { push: (url: string) => void pushed.push(url), refresh: () => {} };
  const WithRouter = ({ children }: { children: React.ReactNode }) =>
    React.createElement(
      AppRouterContext.Provider,
      { value: router as never },
      React.createElement(Stores, null, children),
    );
  const mountIdle = async () => {
    browser.localStorage.clear();
    pushed.length = 0;
    const idle = await renderHook(
      () => ({
        ...hooks.useIdleTimeout({ timeoutMinutes: 15 }),
        user: store.useSessionStore((s) => s.user),
      }),
      WithRouter,
    );
    apiCalls = [];
    return idle;
  };
  const wait = (seconds: number) => act(() => mock.timers.tick(seconds * 1000));
  let idle = await mountIdle();
  const steps: AnyRecord = {};
  await wait(13 * 60);
  steps.at13min = idle.current.isWarningOpen;
  await wait(90);
  steps.at14min30 = [idle.current.isWarningOpen, idle.current.remainingSeconds];
  await act(() => browser.fire("keydown"));
  steps.afterKey = idle.current.isWarningOpen;
  await wait(14 * 60 + 30);
  steps.warnedAgain = idle.current.isWarningOpen;
  apiCalls = [];
  await act(() => idle.current.keepAlive());
  steps.stayedSignedOn = [idle.current.isWarningOpen, apiCalls.join()];
  apiCalls = [];
  await wait(15 * 60);
  steps.at15min = [apiCalls.join(), idle.current.user, pushed.join()];
  steps.clock = browser.localStorage.getItem(lastActivity);
  await idle.unmount();
  check(
    "1.3 useIdleTimeout warns in the last minute, a key press or Stay Signed On closes the warning, and 15 idle minutes sign the user out",
    "15 minutes: idle 13 min, 14 min 30 s, key, 14 min 30 s, keepAlive, 15 min",
    steps,
    steps.at13min === false &&
      same(steps.at14min30, [true, 30]) &&
      steps.afterKey === false &&
      steps.warnedAgain === true &&
      same(steps.stayedSignedOn, [false, clientConfig.routes.api.session]) &&
      same(steps.at15min, [clientConfig.routes.api.logout, null, clientConfig.routes.login]) &&
      steps.clock === null,
  );

  const bus = openPeerChannel(clientConfig.storage.broadcast.workbenchBus);
  const peers: Record<string, string> = {};
  for (const [name, happen] of Object.entries({
    activityElsewhere: () =>
      browser.fire("storage", { key: lastActivity, newValue: String(Date.now()) }),
    signedOutElsewhere: () => browser.fire("storage", { key: lastActivity, newValue: null }),
    sessionExpired: () =>
      bus.postMessage({ type: CBS_SCREEN_MESSAGE.SESSION_EXPIRED, tabId: "global" }),
  })) {
    idle = await mountIdle();
    await act(happen);
    peers[name] = pushed.join();
    await idle.unmount();
  }
  mock.timers.reset();
  check(
    "1.4 useIdleTimeout goes to the login page when another window signs out or its session expires, not when someone works there",
    Object.keys(peers).join(" · "),
    peers,
    peers.activityElsewhere === "" &&
      peers.signedOutElsewhere === clientConfig.routes.login &&
      peers.sessionExpired === clientConfig.routes.login,
  );

  const claims: string[] = [];
  bus.addEventListener("message", (event) => {
    const message = event.data as { type: string; tabId: string };
    if (message.type === CBS_SCREEN_MESSAGE.CLAIM_ACTIVE_TAB) claims.push(message.tabId);
  });
  const leader = clientConfig.storage.local.activeTabInstance;
  browser.localStorage.clear();
  const single = await renderHook(hooks.useSingleTab);
  const mine = getTabInstanceId();
  const leading: AnyRecord = { first: single.current.isOverridden };
  await act(() => bus.postMessage({ type: CBS_SCREEN_MESSAGE.CLAIM_ACTIVE_TAB, tabId: "other" }));
  leading.otherOpened = single.current.isOverridden;
  await act(() => single.current.takeOver());
  leading.tookOver = [single.current.isOverridden, browser.localStorage.getItem(leader) === mine];
  browser.localStorage.setItem(leader, "other");
  await act(() => browser.fire("focus"));
  leading.focusWhileOtherLeads = single.current.isOverridden;
  await act(() => browser.fire("storage", { key: leader, newValue: mine }));
  leading.givenBack = single.current.isOverridden;
  await single.unmount();
  check(
    "1.5 useSingleTab: one browser tab works at a time; the newest one leads, and Take Over claims it back",
    "open · another tab opens · takeOver · focus while the other leads · given back",
    { ...leading, claims: claims.length },
    leading.first === false &&
      leading.otherOpened === true &&
      same(leading.tookOver, [false, true]) &&
      leading.focusWhileOtherLeads === true &&
      leading.givenBack === false &&
      same(claims, [mine, mine]),
  );

  let resize: (width: number) => void = () => {};
  let observing = false;
  Object.assign(globalThis, {
    ResizeObserver: class {
      constructor(report: (entries: { contentRect: { width: number } }[]) => void) {
        resize = (width) => report([{ contentRect: { width } }]);
      }
      observe = () => {
        observing = true;
      };
      disconnect = () => {
        observing = false;
      };
    },
  });
  const element = { getBoundingClientRect: () => ({ width: 1000.4 }) } as HTMLDivElement;
  const box = await renderHook(() => {
    const result = hooks.useContainerWidth(860);
    result.ref.current = element;
    return result;
  });
  const wide = [box.current.width, box.current.isCompact];
  await act(() => resize(859.6));
  const edge = [box.current.width, box.current.isCompact];
  await act(() => resize(700));
  const narrow = [box.current.width, box.current.isCompact];
  await box.unmount();
  check(
    "1.6 useContainerWidth follows its element's width, says when it is compact, and stops watching when it closes",
    "threshold 860: 1000.4, 859.6, 700",
    { wide, edge, narrow, observing },
    same(
      [wide, edge, narrow],
      [
        [1000, false],
        [860, false],
        [700, true],
      ],
    ) && !observing,
  );

  // ── 2. Shared screen hooks ──
  const EMPTY: AnyRecord = {};
  const usePersistedTab = () => ({
    ...screen.useCbsPersistence<AnyRecord>({ tabId: TAB, initialData: EMPTY }),
    tab: store.useWorkbenchStore((s) => s.tabs[0]),
  });
  restoreTab({ searchRecordId: "", screenMode: CBS_IDLE_MODE });
  mock.timers.enable({ apis: ["setTimeout"] });
  let saved = await renderHook(usePersistedTab, Stores);
  await act(() => {
    saved.current.setRecordId("AC1001");
    saved.current.hydrate({ city: "Dhaka" });
    saved.current.setMode(CBS_EDIT_MODE);
  });
  const clean = saved.current.isDirty;
  await act(() => saved.current.setFormData((prev) => ({ ...prev, city: "Khulna" })));
  const typing = [saved.current.isDirty, saved.current.dirtyKeys, saved.current.tab.formData];
  await act(() => mock.timers.tick(400));
  const synced = [saved.current.tab.isDirty, saved.current.tab.formData];
  await act(() => saved.current.reset());
  const cleared = [
    saved.current.recordId,
    saved.current.mode,
    saved.current.tab.searchRecordId,
    saved.current.tab.isDirty,
  ];
  await saved.unmount();
  mock.timers.reset();
  check(
    "2.1 useCbsPersistence: a typed value is unsaved at once and reaches the tab after 400 ms; reset empties both",
    "hydrate({ city: Dhaka }) → city: Khulna → 400 ms → reset",
    { clean, typing, synced, cleared },
    !clean &&
      same(typing, [true, ["city"], { city: "Dhaka" }]) &&
      same(synced, [true, { city: "Khulna" }]) &&
      same(cleared, ["", CBS_IDLE_MODE, "", false]),
  );

  const draftTab = {
    searchRecordId: "AC1001",
    screenMode: CBS_EDIT_MODE,
    recordOrigin: CBS_RECORD_ORIGIN.LOADED,
    formData: { city: "typed" },
    baseline: { city: "Dhaka" },
    isDirty: true,
  };
  const carried: AnyRecord = {};
  restoreTab(draftTab);
  saved = await renderHook(usePersistedTab, Stores);
  await act(() => saved.current.hydrate({ city: "stored" }));
  carried.firstRead = [saved.current.formData, saved.current.isDirty];
  await act(() => saved.current.hydrate({ city: "stored" }));
  carried.nextRead = [saved.current.formData, saved.current.isDirty];
  await saved.unmount();
  restoreTab(draftTab);
  saved = await renderHook(usePersistedTab, Stores);
  await act(() => {
    saved.current.setRecordId("AC1002");
    saved.current.hydrate({ city: "of AC1002" });
  });
  carried.anotherRecord = [saved.current.formData, saved.current.isDirty];
  await saved.unmount();
  check(
    "2.2 useCbsPersistence: unsaved work carried in by a reload or a popup survives the first read of its record, never a later read or another record",
    "tab AC1001 with city: typed → read → read · → open AC1002",
    carried,
    same(carried.firstRead, [{ city: "typed" }, true]) &&
      same(carried.nextRead, [{ city: "stored" }, false]) &&
      same(carried.anotherRecord, [{ city: "of AC1002" }, false]),
  );

  const zeroAuth = ({ children }: { children: React.ReactNode }) =>
    React.createElement(screen.CbsAuthLevelProvider, { command: "ACCOUNT,", children });
  const sender = await renderHook(() => screen.useIdempotentSend(), zeroAuth);
  since();
  const hold = (city: string) => cbs.model("ACCOUNT").hold("AC-KEY", { city });
  nextStatus = CoreStatus.FIVEZ3;
  for (const payload of [hold("Dhaka"), hold("Dhaka"), hold("Dhaka"), hold("Khulna")]) {
    await act(() => sender.current.sendMutation(payload));
  }
  await act(() => sender.current.sendMutation(cbs.model("ACCOUNT").get("AC1001")));
  const keys = sent.map((request) => request.context.idempotencyKey);
  const levels = sent.map((request) => request.context.authLevel);
  await sender.unmount();
  since();
  check(
    "2.3 useIdempotentSend: a retry after an outage reuses its key, so the core can't post twice; an answered or changed request gets a new one, and a read has none",
    "Hold (503) · same Hold · same Hold again · changed Hold · GET, on the zero-auth screen `ACCOUNT,`",
    { keys: keys.map((key) => (key ? keys.indexOf(key) : "none")), levels },
    keys[0] === keys[1] &&
      new Set(keys.slice(1, 4)).size === 3 &&
      keys[4] === undefined &&
      same(levels.slice(0, 4), [0, 0, 0, 0]),
  );

  const left: string[] = [];
  let isDirty = false;
  const guard = await renderHook(() => screen.useGuardedAction({ isDirty }));
  await act(() => guard.current.guard(() => void left.push("clean")));
  isDirty = true;
  await guard.rerender();
  await act(() => guard.current.guard(() => void left.push("kept")));
  const asked = guard.current.isConfirmOpen;
  await act(() => guard.current.cancelPending());
  await act(() => guard.current.confirmPending());
  await act(() => guard.current.guard(() => void left.push("discarded")));
  await act(() => guard.current.confirmPending());
  const closed = !guard.current.isConfirmOpen;
  await guard.unmount();
  check(
    "2.4 useGuardedAction asks only with unsaved changes: Keep Editing drops the action, Discard runs it once",
    "leave clean · leave dirty + Keep Editing · leave dirty + Discard",
    { left, asked, closed },
    same(left, ["clean", "discarded"]) && asked && closed,
  );

  // Base UI marks an open dialog with `data-open`; the fake document answers for that element only
  let openDialog: Readonly<Record<string, string>> | null = null;
  const matches = (selector: string) =>
    selector.split(",").some((part) => {
      const wanted = [...part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)];
      return (
        /^\s*\[/.test(part) &&
        wanted.every(
          ([, name, value]) =>
            openDialog?.[name] !== undefined && (value === undefined || openDialog[name] === value),
        )
      );
    });
  Object.assign(document, {
    querySelector: (selector: string) => (matches(selector) ? openDialog : null),
  });
  const pressed: string[] = [];
  const hotkeys = await renderHook(() =>
    useCbsHotkeys({
      handlers: {
        onAuthorize: () => void pressed.push("F8"),
        onReturn: () => void pressed.push("Escape"),
      },
    }),
  );
  const press = (key: string) => browser.fire("keydown", { key, preventDefault: () => {} });
  press("F8");
  openDialog = { role: "dialog", "data-open": "" };
  for (const key of ["F8", "Escape"]) press(key);
  const whileOpen = pressed.length - 1;
  openDialog = null;
  press("Escape");
  await hotkeys.unmount();
  check(
    "2.6 A hotkey never runs behind an open dialog: F8 can't authorize while Reject or Delete is being confirmed",
    "F8 · dialog open: F8, Escape · dialog closed: Escape",
    { pressed, whileOpen },
    same(pressed, ["F8", "Escape"]) && whileOpen === 0,
  );

  // The dashboard keeps every tab mounted: two of them, then the same two with the other one on show
  const ran: string[] = [];
  let shownTab = "A";
  const pressIn = async (name: string, wrapped = true) => {
    const isShown = name === shownTab;
    return renderHook(
      () =>
        useCbsHotkeys({
          handlers: {
            onCommit: () => void ran.push(`${name} F5`),
            onAuthorize: () => void ran.push(`${name} F8`),
          },
        }),
      wrapped
        ? ({ children }: { children: React.ReactNode }) =>
            React.createElement(ScreenShownContext.Provider, { value: isShown }, children)
        : undefined,
    );
  };
  const byShown: AnyRecord = {};
  for (shownTab of ["A", "B"]) {
    const mounted = [await pressIn("A"), await pressIn("B")];
    ran.length = 0;
    for (const key of ["F5", "F8"]) press(key);
    byShown[shownTab] = [...ran];
    for (const tabHook of mounted) await tabHook.unmount();
  }
  const popup = await pressIn("popup", false);
  ran.length = 0;
  press("F5");
  await popup.unmount();
  check(
    "2.7 Only the tab on show answers a hotkey: F5 and F8 never save or authorize a record in a hidden tab; a popup, which has no tabs, answers",
    "tabs A and B open: A on show, then B · F5, F8 · a popup: F5",
    { byShown, popup: ran },
    same(byShown, { A: ["A F5", "A F8"], B: ["B F5", "B F8"] }) && same(ran, ["popup F5"]),
  );

  const lookup = await renderHook(() => screen.useRecordLookup("ACCOUNT,"));
  await act(() => lookup.current.fetchRecordList("AC100"));
  const found = lookup.current.items.map((item) => item.id);
  let newId = "";
  await act(async () => {
    newId = await lookup.current.fetchNewRecordId();
  });
  nextStatus = CoreStatus.FIVEZ3;
  let refusedId = "?";
  await act(async () => {
    refusedId = await lookup.current.fetchNewRecordId("MY-OWN-ID");
  });
  const lookups = since();
  const listed: AnyRecord = {};
  await act(() => lookup.current.fetchRecordList(""));
  listed.answered = lookup.current.failed;
  nextStatus = CoreStatus.FIVEZ3;
  await act(() => lookup.current.fetchRecordList(""));
  listed.down = [lookup.current.failed, lookup.current.items.length];
  await lookup.unmount();
  listed.toasts = since().toasts;
  check(
    "2.5b A list the core doesn't answer is marked failed, so it isn't shown as no records",
    "list · list with the core down",
    listed,
    same(listed, { answered: false, down: [true, 0], toasts: [] }),
  );

  check(
    "2.5 useRecordLookup lists the core's IDs and takes a new ID only from the core: a failure gives none, never the typed one",
    "list AC100 · new ID · new ID MY-OWN-ID with the core down",
    { found, newId, refusedId, ...lookups },
    found.length > 0 &&
      found.every((id) => id.startsWith("AC100")) &&
      newId !== "" &&
      refusedId === "" &&
      lookups.sent[0].startsWith("GET+L ACCOUNT") &&
      lookups.sent[1].startsWith("GET+ID ACCOUNT"),
  );

  // ── 3. useRecordEditor on a form ──
  const useForm = () => {
    const { schema } = useFormSchema("ACCOUNT");
    const form = useFormState({ schema, tabId: TAB });
    return { schema, form, ...useFormActions({ modelCode: "ACCOUNT", schema, form }) };
  };
  type Form = RenderedHook<ReturnType<typeof useForm>>;
  /** Mounts the ACCOUNT form on a restored tab and waits for its layout; the record's own reads stay in `sent`. */
  const mountForm = async (tab: AnyRecord = {}): Promise<Form> => {
    restoreTab(tab);
    since();
    const mounted = await renderHook(useForm, Stores);
    await waitFor(() => mounted.current.schema !== null);
    await act();
    sent = sent.filter((request) => request.context.controlName === "ACCOUNT");
    return mounted;
  };
  const stateOf = ({ current }: Form) => {
    const { recordId, mode, recordOrigin, openFunction, isDirty: dirty } = current.form.persistence;
    return [recordId, mode, recordOrigin, openFunction, dirty];
  };
  const { LOADED, NEW } = CBS_RECORD_ORIGIN;
  const { SEE, INPUT, AUTHORIZE, DELETE, REVERSE } = CbsRecordFunction;

  let form = await mountForm();
  const opens: AnyRecord = {};
  await act(() => form.current.openRecord(" ac1001 ", SEE));
  opens.view = [...stateOf(form), since()];
  await act(() => form.current.openRecord("AC1001", INPUT));
  opens.edit = [...stateOf(form), since()];
  nextStatus = CoreStatus.FIVEZ3;
  await act(() => form.current.openRecord("AC1002", INPUT));
  opens.coreDown = [...stateOf(form), since()];
  const kept = form.current.form.values.accountTitle;
  await act(() => form.current.openRecord("NO-SUCH", SEE));
  opens.missing = [...stateOf(form), since(), form.current.form.values];
  check(
    "3.1 Opening sends one GET + its function: S shows the record in VIEW, I in EDIT; a core outage changes nothing; a missing record goes to IDLE with its ID kept",
    "ac1001 with S · with I · AC1002 with the core down · NO-SUCH",
    opens,
    same(opens.view, [
      "AC1001",
      CBS_VIEW_MODE,
      LOADED,
      SEE,
      false,
      { sent: ["GET+S ACCOUNT AC1001"], toasts: ["Viewing Record"] },
    ]) &&
      same(opens.edit, [
        "AC1001",
        CBS_EDIT_MODE,
        LOADED,
        INPUT,
        false,
        { sent: ["GET+I ACCOUNT AC1001"], toasts: ["Editing Record"] },
      ]) &&
      same(opens.coreDown, [
        "AC1001",
        CBS_EDIT_MODE,
        LOADED,
        INPUT,
        false,
        { sent: ["GET+I ACCOUNT AC1002"], toasts: ["Record Could Not Be Loaded"] },
      ]) &&
      String(kept).includes("KAMRUL") &&
      same(opens.missing, [
        "NO-SUCH",
        CBS_IDLE_MODE,
        null,
        null,
        false,
        { sent: ["GET+S ACCOUNT NO-SUCH"], toasts: ["Record Not Found"] },
        {},
      ]),
  );

  const actions: AnyRecord = {};
  await act(() => form.current.form.clearForm());
  await act(() => form.current.recordActions.hold());
  actions.nothingOpen = since();
  await act(() => form.current.openRecord("AC1001", INPUT));
  since();
  await act(() => form.current.form.setValue("city", "Khulna"));
  await act(() => form.current.recordActions.hold());
  actions.hold = [...stateOf(form), since(), form.current.form.values.city];
  await act(() => form.current.form.setValue("city", "Sylhet"));
  await act(() => form.current.recordActions.commit());
  actions.commit = [...stateOf(form), since(), form.current.form.values];
  await act(() => form.current.openRecord("AC1001", SEE));
  actions.live = form.current.form.values.city;
  since();
  nextStatus = CoreStatus.FIVEZ3;
  await act(() => form.current.recordActions.authorize());
  actions.coreDown = [...stateOf(form), since()];
  check(
    "3.2 Hold sends the draft (PUT + H) and stays in EDIT; Commit sends the whole record (PUT + U) and goes to IDLE with no re-read (the live copy stays until a checker authorizes); a failed action changes nothing",
    "Hold with nothing open · edit, Hold · edit, Commit · open with S · Authorize with the core down",
    actions,
    same(actions.nothingOpen, { sent: [], toasts: ["Record ID Required"] }) &&
      same(actions.hold, [
        "AC1001",
        CBS_EDIT_MODE,
        LOADED,
        INPUT,
        false,
        { sent: ["PUT+H ACCOUNT AC1001", "GET+I ACCOUNT AC1001"], toasts: ["Record Held"] },
        "Khulna",
      ]) &&
      same(actions.commit, [
        "",
        CBS_IDLE_MODE,
        null,
        null,
        false,
        { sent: ["PUT+U ACCOUNT AC1001"], toasts: ["Record Saved"] },
        {},
      ]) &&
      actions.live === "Dhaka" &&
      same(actions.coreDown, [
        "AC1001",
        CBS_VIEW_MODE,
        LOADED,
        SEE,
        false,
        { sent: ["PUT+A ACCOUNT AC1001"], toasts: ["Service Unavailable"] },
      ]),
  );

  const fresh: AnyRecord = {};
  await act(() => form.current.handleCreateNew(newId));
  fresh.started = [...stateOf(form), since(), form.current.form.values];
  await act(() => form.current.recordActions.commit());
  fresh.invalid = [...stateOf(form), since(), Object.keys(form.current.form.errors).length > 0];
  await act(() => form.current.recordActions.hold());
  fresh.held = [...stateOf(form), since()];
  await act(() => form.current.recordActions.delete());
  fresh.deleted = [...stateOf(form), since()];
  check(
    "3.3 A new entry starts empty in EDIT; Commit stops on invalid fields and sends nothing, Hold parks it as it is; once the draft is discarded, the form is IDLE",
    `new ${newId} · Commit · Hold · Delete`,
    fresh,
    same(fresh.started, [
      newId,
      CBS_EDIT_MODE,
      NEW,
      INPUT,
      false,
      { sent: [], toasts: ["New Record Entry"] },
      {},
    ]) &&
      same((fresh.invalid as unknown[]).slice(0, 5), [newId, CBS_EDIT_MODE, NEW, INPUT, false]) &&
      same(((fresh.invalid as unknown[])[5] as { sent: string[] }).sent, []) &&
      (fresh.invalid as unknown[])[6] === true &&
      same(((fresh.held as unknown[])[5] as { sent: string[] }).sent, [
        `PUT+H ACCOUNT ${newId}`,
        `GET+I ACCOUNT ${newId}`,
      ]) &&
      same(fresh.deleted, [
        "",
        CBS_IDLE_MODE,
        null,
        null,
        false,
        { sent: [`DEL+D ACCOUNT ${newId}`, `GET+S ACCOUNT ${newId}`], toasts: ["Draft Discarded"] },
      ]),
  );
  await form.unmount();

  const restored: AnyRecord = {};
  form = await mountForm({
    searchRecordId: "AC1002",
    screenMode: CBS_VIEW_MODE,
    openFunction: AUTHORIZE,
  });
  restored.withFunction = since().sent;
  await form.unmount();
  form = await mountForm({ searchRecordId: "AC1002", screenMode: CBS_IDLE_MODE });
  restored.idle = since().sent;
  await form.unmount();
  form = await mountForm({
    searchRecordId: "AC1003",
    screenMode: CBS_EDIT_MODE,
    openFunction: INPUT,
    recordOrigin: LOADED,
    formData: { city: "typed" },
    baseline: { city: "Dhaka" },
    isDirty: true,
  });
  restored.unsavedEdit = [
    since().sent,
    form.current.form.values.city,
    form.current.form.persistence.isDirty,
  ];
  await form.unmount();
  // A complete account, so the new entry passes the form's own rules
  const complete = {
    ...(await cbs.send<{ record: AnyRecord }>(cbs.model("ACCOUNT").get("AC1002"))).data?.record,
  };
  delete complete.auditData;
  form = await mountForm({
    searchRecordId: "AC7001",
    screenMode: CBS_EDIT_MODE,
    openFunction: INPUT,
    recordOrigin: NEW,
    formData: complete,
    baseline: {},
    isDirty: true,
  });
  restored.newEntry = [since().sent, form.current.form.persistence.recordOrigin];
  await act(() => form.current.recordActions.commit());
  restored.newEntrySaved = [...stateOf(form), since().sent];
  await act(() => form.current.openRecord("AC7001", INPUT));
  restored.savedCopy = Boolean(readAuditStamp(form.current.form.values.auditData));
  since();
  check(
    "3.4 A reopened tab or popup reads its record once with its own function and keeps unsaved edits; a new entry isn't read, and its Commit saves it and goes to IDLE",
    "AC1002 with A · IDLE · AC1003 with unsaved edits · new AC7001, Commit, then open it",
    restored,
    same(restored.withFunction, ["GET+A ACCOUNT AC1002"]) &&
      same(restored.idle, []) &&
      same(restored.unsavedEdit, [["GET+I ACCOUNT AC1003"], "typed", true]) &&
      same(restored.newEntry, [[], NEW]) &&
      same(restored.newEntrySaved, [
        "",
        CBS_IDLE_MODE,
        null,
        null,
        false,
        ["PUT+N ACCOUNT AC7001"],
      ]) &&
      restored.savedCopy === true,
  );

  const told: unknown[] = [];
  bus.addEventListener("message", (event) => {
    const message = event.data as { type: string; payload: unknown };
    if (message.type === CBS_SCREEN_MESSAGE.RECORD_MUTATED) told.push(message.payload);
  });
  await act(() => form.current.recordActions.hold());
  since();
  const elsewhere = (control: string, recordId: string) =>
    act(() =>
      bus.postMessage({
        type: CBS_SCREEN_MESSAGE.RECORD_MUTATED,
        tabId: "global",
        payload: { control, recordId },
      }),
    );
  await elsewhere("CUSTOMER", "AC7001");
  await elsewhere("ACCOUNT", "AC1001");
  const ignored = since().sent;
  await elsewhere("ACCOUNT", "AC7001");
  const reread = since().sent;
  await form.unmount();
  check(
    "3.5 An action tells the other windows, and a change made in another window re-reads this record only",
    "Hold here · elsewhere: CUSTOMER AC7001, ACCOUNT AC1001, ACCOUNT AC7001",
    { told, ignored, reread },
    same(told, [{ control: "ACCOUNT", recordId: "AC7001" }]) &&
      ignored.length === 0 &&
      same(reread, ["GET+I ACCOUNT AC7001"]),
  );

  form = await mountForm();
  const openedFor: AnyRecord = {};
  for (const withFunction of [AUTHORIZE, DELETE, REVERSE]) {
    await act(() => form.current.openRecord("AC1002", withFunction));
    openedFor[withFunction] = [...stateOf(form), since()];
  }
  await form.unmount();
  check(
    "3.6 A record opened with A, D or R is in VIEW, keeps that function, and the message names what it was opened for",
    "AC1002 with A · with D · with R",
    openedFor,
    [
      [AUTHORIZE, "Authorize"],
      [DELETE, "Delete"],
      [REVERSE, "Reject"],
    ].every(([withFunction, purpose]) =>
      same(openedFor[withFunction], [
        "AC1002",
        CBS_VIEW_MODE,
        LOADED,
        withFunction,
        false,
        { sent: [`GET+${withFunction} ACCOUNT AC1002`], toasts: [`Opened for ${purpose}`] },
      ]),
    ),
  );

  // A record with both a live copy and this user's held draft
  const BOTH = "AC7002";
  const setUp = (recordFunction: string, context: AnyRecord) =>
    mockCore(
      CbsCorePath.TRANSACTION,
      {
        context: {
          ...{ requestType: "PUT", recordFunction, controlName: "ACCOUNT", servicePath: "default" },
          ...{ channel: "web-client", userId: USER.userId, branchCode: USER.branchCode },
          ...context,
        },
        data: { recordId: BOTH, record: complete },
      },
      "mock-token-MAKER01",
    );
  setUp("N", { authLevel: 0 });
  setUp("H", {});
  form = await mountForm();
  const associations = () => sent.map(({ context }) => context.association ?? null);
  const removal: AnyRecord = {};
  await act(() => form.current.openRecord(BOTH, INPUT));
  since();
  await act(() => form.current.recordActions.delete());
  removal.draft = [associations(), stateOf(form).slice(0, 2), since()];
  await act(() => form.current.recordActions.delete());
  removal.live = [associations(), stateOf(form).slice(0, 2), since()];
  await form.unmount();
  check(
    "3.7 Delete sends the record ID and never names a copy: on one's own held draft it discards the draft and the live record shows; on that it deletes the record, and the form is IDLE",
    `${BOTH}, live and held, opened with I · Delete · Delete`,
    removal,
    same(removal.draft, [
      [null, null],
      [BOTH, CBS_VIEW_MODE],
      { sent: [`DEL+D ACCOUNT ${BOTH}`, `GET+S ACCOUNT ${BOTH}`], toasts: ["Draft Discarded"] },
    ]) &&
      same(removal.live, [
        [null, null],
        ["", CBS_IDLE_MODE],
        { sent: [`DEL+D ACCOUNT ${BOTH}`, `GET+S ACCOUNT ${BOTH}`], toasts: ["Delete Sent"] },
      ]),
  );

  // ── 4. useRecordEditor on the four designers ──
  const { MODEL_DEFINITION, FORM_CONFIG, INQUIRY_CONFIG, MENU_TREE } = CbsControlTable;
  /** Each designer with a small edit of its own. */
  const designers = [
    {
      name: MENU_TREE,
      id: "MENU.ONE",
      use: () => {
        const hook = useMenuDesigner();
        // The sample menu lists one command twice, which its save rules refuse: keep one branch
        const change = () =>
          hook.setFormData((prev) => ({
            ...prev,
            menuTree: prev.menuTree.map((root) => ({
              ...root,
              children: root.children.slice(1, 2),
            })),
          }));
        return { ...hook, change };
      },
    },
    {
      name: INQUIRY_CONFIG,
      id: "GET.ACCOUNT",
      use: () => {
        const hook = useInquiryConfig();
        const change = () =>
          hook.setFormData((prev) => ({
            ...prev,
            INQInfo: { ...prev.INQInfo, INQDESC: "Edited" },
          }));
        return { ...hook, change };
      },
    },
    {
      name: MODEL_DEFINITION,
      id: "ACCOUNT",
      use: () => {
        const hook = useModelConfig();
        const change = () => hook.setFormData((prev) => ({ ...prev, DESCRIPTION: "Edited" }));
        return { ...hook, change };
      },
    },
    {
      name: FORM_CONFIG,
      id: "ACCOUNT",
      readsFirst: [`GET+S ${MODEL_DEFINITION} ACCOUNT`],
      use: () => {
        const hook = useFormConfig();
        const change = () => hook.setFormData((prev) => ({ ...prev, description: "Edited" }));
        return { ...hook, change };
      },
    },
  ];
  for (const [index, { name, id, use, readsFirst = [] }] of designers.entries()) {
    restoreTab(null);
    const designer = await renderHook(() => {
      const { recordId, mode, recordOrigin, isDirty: dirty, ...hook } = use();
      return { state: [recordId, mode, recordOrigin, dirty], ...hook };
    }, Stores);
    since();
    const seen: AnyRecord = {};
    const run = async (step: string, work: () => unknown) => {
      await act(work);
      await act();
      seen[step] = [designer.current.state, since()];
    };
    await run("edit", () => designer.current.openRecord(id, INPUT));
    await run("change", () => designer.current.change());
    await run("validate", () => designer.current.recordActions.validate());
    await run("hold", () => designer.current.recordActions.hold());
    await run("commit", () => designer.current.recordActions.commit());
    await run("return", () => designer.current.resetToIdle());
    await run("authorize", () => designer.current.recordActions.authorize());
    await designer.unmount();
    const read = (fn: string) => [...readsFirst, `GET+${fn} ${name} ${id}`];
    check(
      `4.${index + 1} ${name}: open to edit, change, Validate (sends nothing), Hold (stays in EDIT, showing the core's copy), Commit (goes to IDLE, no re-read); nothing is sent with no record open`,
      `${id}: open with I · change · Validate · Hold · Commit · Return · Authorize`,
      seen,
      same(seen.edit, [
        [id, CBS_EDIT_MODE, LOADED, false],
        { sent: read("I"), toasts: ["Editing Record"] },
      ]) &&
        same(seen.change, [[id, CBS_EDIT_MODE, LOADED, true], { sent: [], toasts: [] }]) &&
        same(seen.validate, [
          [id, CBS_EDIT_MODE, LOADED, true],
          { sent: [], toasts: ["Form Check Passed"] },
        ]) &&
        same(seen.hold, [
          [id, CBS_EDIT_MODE, LOADED, false],
          { sent: [`PUT+H ${name} ${id}`, ...read("I")], toasts: ["Record Held"] },
        ]) &&
        same(seen.commit, [
          ["", CBS_IDLE_MODE, null, false],
          { sent: [`PUT+U ${name} ${id}`], toasts: ["Record Saved"] },
        ]) &&
        same(seen.authorize, [
          ["", CBS_IDLE_MODE, null, false],
          { sent: [], toasts: ["Record ID Required"] },
        ]),
    );
  }

  // Model Config: a sub-property inside a sub-property. A column typed in this draft can change and
  // go; a saved one keeps its name and stays.
  restoreTab(null);
  const modeler = await renderHook(() => useModelConfig(), Stores);
  await act(() => modeler.current.openRecord("ACCOUNT", INPUT));
  await act();
  const savedSn = modeler.current.formData.PROPERTIES.find((p) => p.PROP?.length)?.PROP?.[0].SN;
  let sns: string[] = [];
  const column = () =>
    modeler.current.formData.PROPERTIES.find((p) => p.SN === sns[0]) as AnyRecord | undefined;
  await act(() => {
    const group = modeler.current.addField();
    const inner = modeler.current.addSubField(group);
    sns = [group, inner, modeler.current.addSubField(inner), modeler.current.addSubField(inner)];
    modeler.current.updateField(group, { NAME: "family", TYPE: "Object" });
    modeler.current.updateField(inner, { NAME: "home", TYPE: "Object", STRUCTURE: "M" });
    modeler.current.updateField(sns[2], { NAME: "city" });
  });
  const nestedErrors = await act(() => modeler.current.recordActions.validate()).then(() =>
    modeler.current.validationErrors.map((e) => [e.sn, e.fieldKey]),
  );
  await act(() => {
    modeler.current.removeField(sns[3]);
    modeler.current.updateField(savedSn ?? "", { NAME: "renamed" });
    modeler.current.removeField(savedSn ?? "");
  });
  const nestedModel = {
    sns: sns.map((sn) => sn.replace(sns[0], "N")),
    errors: nestedErrors.map(([sn, key]) => [sn?.replace(sns[0], "N"), key]),
    column: column() && JSON.stringify(column(), ["NAME", "TYPE", "STRUCTURE", "PROP"]),
    savedKept: Boolean(savedSn && !JSON.stringify(modeler.current.formData).includes("renamed")),
    savedStays: JSON.stringify(modeler.current.formData).includes(`"SN":"${savedSn}"`),
  };
  await modeler.unmount();
  check(
    "4.6 Model Config edits a sub-property at any depth: added under its parent's SN, changed, checked (the error names its SN) and removed; a saved sub-property is never renamed or removed",
    "ACCOUNT: add family { home [{ city, (unnamed) }] } · Validate · remove the unnamed one · rename and remove a saved sub-property",
    nestedModel,
    same(nestedModel, {
      sns: ["N", "N_1", "N_1_1", "N_1_2"],
      // Missing, and not a name
      errors: [
        ["N_1_2", "NAME"],
        ["N_1_2", "NAME"],
      ],
      column:
        '{"NAME":"family","TYPE":"Object","STRUCTURE":"S","PROP":[{"NAME":"home","TYPE":"Object","STRUCTURE":"M","PROP":[{"NAME":"city","TYPE":"String","STRUCTURE":"S"}]}]}',
      savedKept: true,
      savedStays: true,
    }),
  );

  // Form Design's "Copy from form": a new form of USERS starts from its saved version USERS,NEWUSER
  restoreTab(null);
  const copier = await renderHook(() => useFormConfig(), Stores);
  await act(() => copier.current.openRecord("USERS,COPY", INPUT));
  await act();
  await act(() =>
    copier.current.setFormData((prev) => ({ ...prev, title: "Mine", description: "My form" })),
  );
  const readCopy = () => {
    const { recordId, mode, recordOrigin, isDirty: dirty, formData } = copier.current;
    return {
      state: [recordId, mode, recordOrigin, dirty],
      titles: [formData.title, formData.description],
      authNumber: formData.authNumber,
      sections: formData.frmElements.sections.map((section) => section.title),
    };
  };
  since();
  await act(() => copier.current.copyFromForm("USERS,GONE"));
  const copyMissing = { ...readCopy(), ...since() };
  await act(() => copier.current.copyFromForm("USERS,NEWUSER"));
  const copied = { ...readCopy(), ...since() };
  // The core's answer waits until a card is on the canvas
  await act(() => copier.current.openRecord("USERS,LATE", INPUT));
  await act();
  since();
  const answerNow = globalThis.fetch;
  let release = () => {};
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  globalThis.fetch = (async (input: string, init?: RequestInit) => {
    await held;
    return answerNow(input, init);
  }) as typeof fetch;
  let copying: Promise<void> = Promise.resolve();
  await act(() => {
    copying = copier.current.copyFromForm("USERS,NEWUSER");
  });
  await act(() => copier.current.addSection("card", { title: "My Card" }));
  await act(() => {
    release();
    return copying;
  });
  globalThis.fetch = answerNow;
  const copyLate = { ...readCopy(), ...since() };
  await copier.unmount();
  const copyRead = [`GET+S ${FORM_CONFIG} USERS,NEWUSER`];
  check(
    "4.5 Copy from form fills the new draft with the saved form's layout and authorization level, keeps the title and description typed, and saves nothing; a form that can't be read changes nothing; a copy that answers after the canvas changed is dropped",
    "USERS,COPY: copy USERS,GONE · copy USERS,NEWUSER · USERS,LATE: add a card while USERS,NEWUSER is read",
    { copyMissing, copied, copyLate },
    same(copyMissing.sections, []) &&
      same(copyMissing.toasts, ["Form Not Copied"]) &&
      same(copied, {
        state: ["USERS,COPY", CBS_EDIT_MODE, NEW, true],
        titles: ["Mine", "My form"],
        authNumber: 1,
        sections: ["User Identity", "Access & Sign-On", "Security"],
        sent: copyRead,
        toasts: ["Form Copied"],
      }) &&
      same(copyLate.sections, ["My Card"]) &&
      same(copyLate.sent, copyRead) &&
      same(copyLate.toasts, []),
  );

  // Form Design's "Options & Data": the editor is called as a hook, for the `onChange` it gives its form
  const choiceField = {
    ...{ SN: "1", NAME: "menuType", LABEL: "Menu Type", TYPE: "String" as const },
    ...{ STRUCTURE: "S" as const, LENGTH: 65, WIDGET: "select" as const },
  };
  const optionsSaved = async (field: AnyRecord, key: string, value: unknown) => {
    let patch: AnyRecord = {};
    const editor = await renderHook(
      () =>
        InspectorLookupConfig({
          selectedField: { ...choiceField, ...field },
          modelName: String(field.MODELNAME ?? ""),
          onUpdateField: (next) => {
            patch = next;
          },
        }),
      Stores,
    );
    const { children } = editor.current.props as {
      children: React.ReactElement<{ onChange: (key: string, value: unknown) => void }>;
    };
    await act(() => children.props.onChange(key, value));
    await editor.unmount();
    // The patch goes in as the designer holds it: reading it again would fill in a missing `type`
    const record = formConfigRecordSchema.parse({
      title: "Menu",
      frmElements: { elements: [{ ...choiceField, ...field }] },
    });
    Object.assign(record.frmElements.sections[0].fields[0], patch);
    const { elements } = serializeFormConfigRecord(record).frmElements as { elements: AnyRecord[] };
    return elements[0].PARAMETER;
  };
  const choices = [{ code: "FORM", label: "Form" }];
  const list = { type: "A", modelName: "LOOKUP", data: [], recordId: "GENDER" };
  const optionsKept = {
    staticList: await optionsSaved({}, "PARAMETER.data", choices),
    modelColumn: await optionsSaved({ MODELNAME: "BRANCH" }, "PARAMETER.displayField", "name"),
    arrayList: await optionsSaved({ PARAMETER: list }, "PARAMETER.arrayField", "items"),
  };
  check(
    "4.7 Dropdown options typed in Form Design are saved without choosing the source first: a static list as O, a model column's lookup as M; an array list stays A",
    "type one option · BRANCH column: display field · array list: array field",
    optionsKept,
    same(optionsKept, {
      staticList: { type: "O", data: choices },
      modelColumn: { type: "M", modelName: "BRANCH", data: [], displayField: "name" },
      arrayList: { ...list, arrayField: "items" },
    }),
  );

  // ── 5. Each designer's General tab ──
  /** What a designer hands its scaffold, as far as these cases use it. */
  interface DesignerView {
    readonly tabs: readonly { readonly content: React.ReactNode }[];
    readonly onOpen: (id: string, withFunction: string) => unknown;
    readonly recordActions: Readonly<Record<string, () => unknown>>;
    readonly onCreateNew: (id: string) => unknown;
  }
  const PANEL_ROWS = ["Record Status", "Inputter", "Input Time", "Authorizer", "Authorizer Time"];
  /** The texts the operator reads on the drawn General tab (the first one), from `start` on. */
  const readTexts = (view: DesignerView, start: string): string[] => {
    const html = renderToStaticMarkup(React.createElement(Stores, null, view.tabs[0].content));
    return html
      .slice(html.indexOf(start))
      .split(/<[^>]*>/)
      .map((text) => text.trim())
      .filter((text) => text && text !== ":");
  };
  const readPanel = (view: DesignerView): (string | undefined)[] => {
    const texts = readTexts(view, "Audit Trail");
    return PANEL_ROWS.map((label) => texts[texts.indexOf(label) + 1]);
  };
  const NONE = "—";
  /** Each designer with a sample record and its stamp in `mock/db`, in `PANEL_ROWS` order. */
  const screens = [
    {
      name: MENU_TREE,
      Screen: SysMenuDesigner,
      id: "MENU.ONE",
      newId: "MENU.NEW",
      stamp: ["LIVE", "SYSADMIN", "12 Aug 2026 10:36:40", "SYSADMIN", "12 Aug 2026 10:36:51"],
    },
    {
      name: INQUIRY_CONFIG,
      Screen: SysInquiryConfig,
      id: "GET.ACCOUNT",
      newId: "GET.NEW",
      stamp: ["LIVE", "SYSTEM", "18 Oct 2026 10:00:00", "SYSTEM", "18 Oct 2026 10:05:00"],
    },
    {
      name: MODEL_DEFINITION,
      Screen: SysModelConfig,
      id: "ACCOUNT",
      newId: "NEW.MODEL",
      stamp: ["LIVE", "SYSTEM", "22 Nov 2026 10:00:00", "SYSADMIN", "22 Nov 2026 10:05:00"],
    },
    {
      name: FORM_CONFIG,
      Screen: SysFormConfig,
      id: "ACCOUNT",
      newId: "ACCOUNT,NEW",
      stamp: ["LIVE", "SYSADMIN", "22 Nov 2026 10:00:00", "SUPV01", "22 Nov 2026 10:05:00"],
    },
  ];
  for (const [index, { name, Screen, id, newId, stamp }] of screens.entries()) {
    restoreTab(null);
    const designer = await renderHook(
      () => (Screen({ command: name }) as React.ReactElement<DesignerView>).props,
      Stores,
    );
    const panelAfter = async (work: () => unknown) => {
      await act(work);
      await act();
      return readPanel(designer.current);
    };
    const seen = {
      saved: await panelAfter(() => designer.current.onOpen(id, SEE)),
      held: await panelAfter(async () => {
        await designer.current.onOpen(id, INPUT);
        await act();
        await designer.current.recordActions.hold();
      }),
      fresh: await panelAfter(() => designer.current.onCreateNew(newId)),
    };
    await designer.unmount();
    check(
      `5.${index + 1} ${name}: the audit panel shows the open record's status, maker, checker and times, and NEW with nothing else for a new record`,
      `${id}: open with S · open with I and Hold · new ${newId}`,
      seen,
      same(seen.saved, stamp) &&
        // The hold's own time is the clock's, so only its presence is checked
        same(seen.held.toSpliced(2, 1), ["IHLD", USER.userId, NONE, NONE]) &&
        /^\d/.test(seen.held[2] ?? "") &&
        same(seen.fresh, ["NEW", NONE, NONE, NONE, NONE]),
    );
  }

  // Model Config's Other Tables: the copies the open model keeps, read from the core's object shape
  restoreTab(null);
  const modelScreen = await renderHook(
    () => (SysModelConfig({ command: MODEL_DEFINITION }) as React.ReactElement<DesignerView>).props,
    Stores,
  );
  const tablesAfterOpening = async (id: string) => {
    await act(() => modelScreen.current.onOpen(id, SEE));
    await act();
    const texts = readTexts(modelScreen.current, "Other Tables");
    // The heading is the label alone: a single group has no row number
    return [
      texts[0],
      ...["HIS", "UNA", "DEL"].map((copy) => `${copy} ${texts[texts.indexOf(copy) + 1]}`),
    ];
  };
  const tables = {
    account: await tablesAfterOpening("ACCOUNT"),
    passwordReset: await tablesAfterOpening("PASSWORD.RESET"),
  };
  await modelScreen.unmount();
  check(
    "5.5 Model Config's Other Tables shows each copy the open model keeps, as one group",
    "ACCOUNT: [{ UNA, HIS, DEL }] · PASSWORD.RESET: [{ UNA }], both open with S",
    tables,
    same(tables, {
      account: ["Other Tables", "HIS Yes", "UNA Yes", "DEL Yes"],
      passwordReset: ["Other Tables", `HIS ${NONE}`, "UNA Yes", `DEL ${NONE}`],
    }),
  );

  // ── 6. The form header ──
  const draw = (element: React.ReactElement) =>
    renderToStaticMarkup(React.createElement(Stores, null, element));
  /** The header's badges, each as "title: text", in the order drawn. */
  const readBadges = (element: React.ReactElement) =>
    [...draw(element).matchAll(/title="(Record [^"]*)"[^>]*>([^<]*)</g)].map(
      ([, title, text]) => `${title}: ${text}`,
    );
  const header = (view: Partial<React.ComponentProps<typeof screen.CbsScreenScaffold>>) =>
    React.createElement(screen.CbsScreenScaffold, {
      title: "Account",
      commandCode: "ACCOUNT",
      recordId: "AC1001",
      ...view,
    });
  const badges = {
    pending: readBadges(
      header({
        mode: CBS_VIEW_MODE,
        recordOrigin: LOADED,
        openFunction: AUTHORIZE,
        auditContext: { recordStatus: CbsRecordStatus.INAU },
      }),
    ),
    live: readBadges(
      header({
        mode: CBS_EDIT_MODE,
        recordOrigin: LOADED,
        openFunction: INPUT,
        auditContext: { recordStatus: CbsRecordStatus.LIVE },
      }),
    ),
    fresh: readBadges(header({ mode: CBS_EDIT_MODE, recordOrigin: NEW, openFunction: INPUT })),
    idle: readBadges(header({ mode: CBS_IDLE_MODE })),
  };
  check(
    "6.1 The header shows the function the record was opened with and its status as two badges, the core's own values (a blank status is LIVE), never the screen mode; IDLE shows none",
    "INAU opened with A · blank status opened with I · new entry · IDLE",
    badges,
    same(badges, {
      pending: ["Record function: A", "Record status: INAU"],
      live: ["Record function: I", "Record status: LIVE"],
      fresh: ["Record function: I", "Record status: NEW"],
      idle: [],
    }),
  );

  // Model Config reads nothing before its record, so the outage meets the record's own read
  restoreTab({ searchRecordId: "ACCOUNT", screenMode: CBS_VIEW_MODE, openFunction: DELETE });
  since();
  nextStatus = CoreStatus.FIVEZ3;
  const unread = await renderHook(() => {
    const element = SysModelConfig({
      command: MODEL_DEFINITION,
      tabId: TAB,
    }) as React.ReactElement<React.ComponentProps<typeof screen.CbsScreenScaffold>>;
    const { mode, recordOrigin, openFunction } = element.props;
    const access = hooks.useCbsAccess({ mode, recordOrigin, openFunction });
    return { element, mode, recordOrigin, access };
  }, Stores);
  // The query tries once more before it gives up, so the core stays down until the screen says so
  await waitFor(() => {
    nextStatus = CoreStatus.FIVEZ3;
    return toasts.length > 0;
  });
  nextStatus = null;
  const failedRead = {
    ...since(),
    mode: unread.current.mode,
    recordOrigin: unread.current.recordOrigin,
    badges: readBadges(unread.current.element),
    deleteReason: unread.current.access.getDisableReason(CBS_RECORD_ACTION.DELETE),
    canReturn: unread.current.access.can(CBS_RECORD_ACTION.RETURN),
  };
  await unread.unmount();
  check(
    "6.2 A reopened tab whose first read fails has no record loaded: no status badge, Delete disabled with the reason, Return still works",
    "MODEL.DEFINITION ACCOUNT reopened with D, the core down",
    failedRead,
    failedRead.sent.every((line) => line === `GET+D ${MODEL_DEFINITION} ACCOUNT`) &&
      same(failedRead.toasts, ["Record Could Not Be Loaded"]) &&
      failedRead.mode === CBS_VIEW_MODE &&
      failedRead.recordOrigin === null &&
      same(failedRead.badges, ["Record function: D"]) &&
      (failedRead.deleteReason ?? "").includes("No record is loaded") &&
      failedRead.canReturn,
  );

  const button = (enabled: boolean) => {
    const html = draw(
      React.createElement(screen.ActionBtn, {
        enabled,
        defaultTooltip: "Authorize",
        children: "x",
      }),
    );
    const tag = html.match(/<button[^>]*>/)?.[0] ?? "";
    return {
      ariaDisabled: tag.includes('aria-disabled="true"'),
      nativeDisabled: / disabled(=|>|\s)/.test(tag),
    };
  };
  const buttons = { enabled: button(true), disabled: button(false) };
  check(
    "6.3 A disabled toolbar button is only aria-disabled, so it still takes the pointer and focus",
    "ActionBtn enabled · disabled",
    buttons,
    same(buttons, {
      enabled: { ariaDisabled: false, nativeDisabled: false },
      disabled: { ariaDisabled: true, nativeDisabled: false },
    }),
  );

  finish();
}

runSuite().catch((err: unknown) => {
  console.error("Fatal Test Suite Crash:", err);
  process.exit(1);
});
