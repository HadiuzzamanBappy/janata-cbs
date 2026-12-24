/**
 * Automated Verification Suite for the Client Stores (@/store)
 *
 * Each case shows its Input and Output:
 * 1. Session store: sign-in, sign-out (also when the logout call fails), what other windows hear
 * 2. Workbench store: opening tabs (instance numbers, cap, same ID), closing, duplicating,
 *    per-tab state, reordering, surviving a page reload
 * 3. Alert store: the confirm dialog
 * 4. Providers: session loaded from the server, another operator never sees the last one's tabs,
 *    a docked popup is validated, commands open tabs, reads outside a provider fail
 * 5. Theme accent: read from the page or the cookie, written to both
 *
 * Usage:
 *   pnpm tsx scripts/verify/verify-store.ts
 */

import { act, browser, createReport, openPeerChannel, quietly, renderHook } from "./hook-harness";

async function runSuite() {
  const store = await import("@/store");
  const { cbsCommand } = await import("@/lib/cbs-command");
  const { CBS_SCREEN_MESSAGE, getTabInstanceId, getWorkbenchDraft, setWorkbenchDraft } =
    await import("@/lib/cbs-screen");
  const { CBS_THEME_PRESETS, clientConfig } = await import("@/lib/core-config");
  const { buildCoreReply } = await import("@/lib/data-schemas");
  const { CBS_EDIT_MODE, CBS_IDLE_MODE, CBS_INQUIRY_STEP, CbsRecordFunction, CoreStatus } =
    await import("@/types");
  const { check, finish } = createReport("CLIENT STORE VERIFICATION (@/store)");

  const user = (userId: string) => ({
    userId,
    branchCode: "JB1001",
    branchName: "Dhaka",
    fullName: "Test Operator",
    userRole: [],
    accessibility: Object.values(CbsRecordFunction),
    txnDate: "2026-12-24",
    commandLine: true,
    initLogin: false,
  });

  // The server: `/api/session` answers with `signedOn`; `/api/logout` can fail
  let signedOn: ReturnType<typeof user> | null = null;
  let logoutFails = false;
  const calls: string[] = [];
  globalThis.fetch = (async (url: string) => {
    calls.push(String(url));
    if (String(url) === clientConfig.routes.api.logout && logoutFails) throw new Error("offline");
    const reply = signedOn
      ? buildCoreReply(CoreStatus.TWOZ0, { data: signedOn })
      : buildCoreReply(CoreStatus.TWOZ0);
    return new Response(JSON.stringify(reply), { status: 200 });
  }) as typeof fetch;

  const heard: string[] = [];
  const peer = openPeerChannel(clientConfig.storage.broadcast.workbenchBus);
  peer.addEventListener("message", (event) => {
    heard.push((event.data as { type: string }).type);
  });

  // ── 1. Session store ──
  const session = store.createSessionStore();
  session.getState().setSession(user("MAKER01"));
  await act();
  const signedIn = session.getState();
  const reloaded = store.createSessionStore().getState();
  check(
    "1.1 setSession signs the user on with the branch of their session, tells other windows, and a page reload keeps it",
    "setSession(MAKER01, JB1001)",
    {
      userId: signedIn.user?.userId,
      branch: signedIn.currentBranch,
      heard,
      kept: reloaded.user?.userId,
    },
    signedIn.isAuthenticated &&
      signedIn.currentBranch === "JB1001" &&
      heard.join() === CBS_SCREEN_MESSAGE.SESSION_RESTORED &&
      reloaded.user?.userId === "MAKER01",
  );

  const signOut = async (fails: boolean) => {
    session.getState().setSession(user("MAKER01"));
    await act();
    heard.length = 0;
    logoutFails = fails;
    browser.location.href = "";
    await act(() => session.getState().logout());
    const { user: left, currentBranch, isAuthenticated } = session.getState();
    return {
      left,
      currentBranch,
      isAuthenticated,
      heard: heard.join(),
      page: browser.location.href,
    };
  };
  const signedOut = { ok: await signOut(false), apiDown: await quietly(() => signOut(true)) };
  check(
    "1.2 logout clears the user, tells other windows and goes to the login page, even when the logout call fails",
    "logout() · logout() with /api/logout down",
    signedOut,
    [signedOut.ok, signedOut.apiDown].every(
      (end) =>
        end.left === null &&
        end.currentBranch === null &&
        !end.isAuthenticated &&
        end.heard === CBS_SCREEN_MESSAGE.SESSION_LOGOUT &&
        end.page === clientConfig.routes.login,
    ),
  );

  // ── 2. Workbench store ──
  const newWorkbench = () => {
    browser.sessionStorage.clear();
    return store.createWorkbenchStore();
  };
  const tab = (screenId: string, extra: Record<string, unknown> = {}) => ({
    screenId,
    title: screenId,
    componentName: "DynamicForm",
    ...extra,
  });
  type Workbench = ReturnType<typeof store.createWorkbenchStore>;
  /** Tabs as "SCREEN#instance", the active one starred. */
  const shown = (workbench: Workbench) =>
    workbench
      .getState()
      .tabs.map(
        (t) =>
          `${t.screenId}#${t.instanceNumber}${t.id === workbench.getState().activeTabId ? "*" : ""}`,
      )
      .join(" ");
  const idAt = (workbench: Workbench, index: number) => workbench.getState().tabs[index].id;

  let bench = newWorkbench();
  bench.getState().addTab(tab("ACCOUNT"));
  bench.getState().addTab(tab("ACCOUNT", { title: "ACCOUNT (2)" }));
  bench.getState().addTab(tab("CUSTOMER"));
  const ids = new Set(bench.getState().tabs.map((t) => t.id));
  check(
    "2.1 addTab opens and activates a tab; a second one of the same screen gets its own ID and the next number, with a clean title",
    "ACCOUNT, ACCOUNT (2), CUSTOMER",
    { tabs: shown(bench), titles: bench.getState().tabs.map((t) => t.title) },
    shown(bench) === "ACCOUNT#1 ACCOUNT#2 CUSTOMER#1*" &&
      ids.size === 3 &&
      bench.getState().tabs[1].title === "ACCOUNT",
  );

  bench.getState().addTab({ ...tab("ACCOUNT"), id: idAt(bench, 0), searchRecordId: "AC1001" });
  const sameId = bench.getState();
  check(
    "2.2 addTab with the ID of an open tab updates and activates that tab, and keeps its number",
    "addTab({ id: first tab, searchRecordId: AC1001 })",
    { tabs: shown(bench), record: sameId.tabs[0].searchRecordId },
    shown(bench) === "ACCOUNT#1* ACCOUNT#2 CUSTOMER#1" &&
      sameId.tabs[0].searchRecordId === "AC1001",
  );

  bench = newWorkbench();
  const cap = clientConfig.workbench.maxOpenTabs;
  for (let i = 0; i < cap + 2; i++) bench.getState().addTab(tab(`SCREEN${i}`));
  check(
    "2.3 No more than the maximum number of tabs opens",
    `${cap + 2} × addTab, NEXT_PUBLIC_MAX_OPEN_TABS=${cap}`,
    bench.getState().tabs.length,
    bench.getState().tabs.length === cap,
  );

  const four = () => {
    const workbench = newWorkbench();
    for (const screen of ["A", "B", "C", "D"]) workbench.getState().addTab(tab(screen));
    return workbench;
  };
  const closing: Record<string, string> = {};
  bench = four();
  bench.getState().removeTab(idAt(bench, 3));
  closing.closeActive = shown(bench);
  bench.getState().removeTab(idAt(bench, 0));
  closing.closeOther = shown(bench);
  bench = four();
  bench.getState().closeOthers(idAt(bench, 1));
  closing.closeOthers = shown(bench);
  bench = four();
  bench.getState().closeToRight(idAt(bench, 1));
  closing.closeToRight = shown(bench);
  bench = four();
  bench.getState().closeToRight("not-a-tab");
  closing.closeToRightOfNothing = shown(bench);
  bench.getState().closeAllTabs();
  closing.closeAll = shown(bench);
  check(
    "2.4 Closing: the last tab takes over when the active one closes, else the active tab stays; an unknown tab closes nothing",
    "A B C D*",
    closing,
    closing.closeActive === "A#1 B#1 C#1*" &&
      closing.closeOther === "B#1 C#1*" &&
      closing.closeOthers === "B#1*" &&
      closing.closeToRight === "A#1 B#1*" &&
      closing.closeToRightOfNothing === "A#1 B#1 C#1 D#1*" &&
      closing.closeAll === "",
  );

  bench = newWorkbench();
  bench.getState().addTab(tab("ACCOUNT"));
  bench.getState().addTab(tab("CUSTOMER"));
  const source = idAt(bench, 0);
  bench.getState().updateTabState(source, {
    searchRecordId: "AC1001",
    screenMode: CBS_EDIT_MODE,
    recordOrigin: "loaded",
    openFunction: CbsRecordFunction.INPUT,
    formData: { city: "Dhaka" },
    baseline: {},
    isDirty: true,
  });
  bench.getState().duplicateTab(source);
  const copy = bench.getState().tabs[1];
  check(
    "2.5 duplicateTab opens the same screen next to it with nothing open: no record, draft or mode is copied",
    "duplicate ACCOUNT with AC1001 in EDIT",
    { tabs: shown(bench), copy },
    shown(bench) === "ACCOUNT#1 ACCOUNT#2* CUSTOMER#1" &&
      copy.id !== source &&
      copy.screenMode === CBS_IDLE_MODE &&
      copy.recordOrigin === null &&
      copy.openFunction === null &&
      copy.isDirty === false &&
      !copy.searchRecordId &&
      !copy.formData &&
      !copy.baseline,
  );

  bench.getState().updateFormData(source, { street: "Road 12" });
  bench.getState().setTabDirty(source, false);
  bench.getState().updateInquiryState(source, { step: CBS_INQUIRY_STEP.RESULTS });
  bench.getState().updateInquiryState(source, { currentPage: 2 });
  const [updated, untouched] = bench.getState().tabs;
  check(
    "2.6 A tab's updates merge into that tab alone",
    "updateFormData({ street }), setTabDirty(false), updateInquiryState twice",
    { formData: updated.formData, isDirty: updated.isDirty, inquiryState: updated.inquiryState },
    JSON.stringify(updated.formData) === '{"city":"Dhaka","street":"Road 12"}' &&
      updated.isDirty === false &&
      updated.inquiryState?.step === CBS_INQUIRY_STEP.RESULTS &&
      updated.inquiryState.currentPage === 2 &&
      untouched === copy,
  );

  bench = four();
  bench.getState().reorderTabs(0, 2);
  const moved = shown(bench);
  bench.getState().reorderTabs(0, 9);
  bench.getState().reorderTabs(-1, 0);
  const afterReload = store.createWorkbenchStore();
  check(
    "2.7 reorderTabs moves a tab and ignores a place that doesn't exist; a page reload brings the tabs back",
    "A B C D: move 0 to 2, 0 to 9, -1 to 0, reload",
    { moved, unchanged: shown(bench), afterReload: shown(afterReload) },
    moved === "B#1 C#1 A#1 D#1*" && shown(bench) === moved && shown(afterReload) === moved,
  );

  // ── 3. Alert store ──
  const alerts = store.createAlertStore();
  let confirmed = 0;
  alerts
    .getState()
    .confirm({ title: "Close all?", message: "", onConfirm: () => void confirmed++ });
  const opened = alerts.getState();
  await opened.confirmOptions?.onConfirm();
  alerts.getState().closeConfirm();
  check(
    "3. confirm opens the dialog with its question and action; closeConfirm closes it",
    "confirm({ title: Close all? }) → onConfirm → closeConfirm",
    {
      open: opened.isConfirmOpen,
      title: opened.confirmOptions?.title,
      confirmed,
      after: alerts.getState().isConfirmOpen,
    },
    opened.isConfirmOpen &&
      opened.confirmOptions?.title === "Close all?" &&
      confirmed === 1 &&
      !alerts.getState().isConfirmOpen,
  );

  // ── 4. Providers ──
  const mountStores = () =>
    renderHook(
      () => ({ session: store.useSessionStore(), workbench: store.useWorkbenchStore() }),
      store.CbsAppStoreProvider,
    );
  /** One operator leaves a tab and a staged popup draft behind; then `next` signs on. */
  const signOnAfter = async (last: string, next: string) => {
    browser.sessionStorage.clear();
    store
      .createWorkbenchStore()
      .getState()
      .addTab(tab("ACCOUNT", { formData: { city: "Dhaka" } }));
    setWorkbenchDraft("popup-ACCOUNT", { city: "Dhaka" });
    browser.sessionStorage.setItem(clientConfig.storage.session.lastWorkbenchUser, last);
    signedOn = user(next);
    calls.length = 0;
    const mounted = await mountStores();
    const seen = {
      user: mounted.current.session.user?.userId,
      tabs: mounted.current.workbench.tabs.length,
      draft: getWorkbenchDraft("popup-ACCOUNT") !== null,
      calls: calls.join(),
    };
    await mounted.unmount();
    return seen;
  };
  const same = await signOnAfter("MAKER01", "MAKER01");
  const other = await signOnAfter("MAKER01", "CHECKER01");
  check(
    "4.1 The session is read from the server once; the same operator gets their tabs and drafts back, another operator gets none of them",
    "MAKER01 → MAKER01 · MAKER01 → CHECKER01",
    { same, other },
    same.calls === clientConfig.routes.api.session &&
      same.user === "MAKER01" &&
      same.tabs === 1 &&
      same.draft &&
      other.user === "CHECKER01" &&
      other.tabs === 0 &&
      !other.draft,
  );

  browser.sessionStorage.clear();
  const app = await mountStores();
  const tabsNow = () => app.current.workbench.tabs.map((t) => t.screenId).join(" ");
  const popupTab = tab("CUSTOMER", { searchRecordId: "CUST1001", formData: { name: "Rahim" } });
  const dock = (payload: unknown) =>
    act(() =>
      peer.postMessage({ type: CBS_SCREEN_MESSAGE.DOCK_TAB, tabId: "popup-CUSTOMER", payload }),
    );
  const leader = clientConfig.storage.local.activeTabInstance;
  const docking: Record<string, string | boolean> = {};
  await dock({ title: "CUSTOMER" });
  docking.unreadable = tabsNow();
  browser.localStorage.setItem(leader, "another-browser-tab");
  await dock(popupTab);
  docking.notTheActiveBrowserTab = tabsNow();
  browser.localStorage.setItem(leader, getTabInstanceId());
  await act(() =>
    browser.fire("message", {
      origin: "http://evil.test",
      data: { type: CBS_SCREEN_MESSAGE.DOCK_TAB, payload: popupTab },
    }),
  );
  docking.anotherSite = tabsNow();
  setWorkbenchDraft("popup-CUSTOMER", { name: "Rahim" });
  await dock(popupTab);
  docking.valid = tabsNow();
  docking.draftLeft = getWorkbenchDraft("popup-CUSTOMER") !== null;
  check(
    "4.2 A popup docks as a tab only with a readable payload, from this site, into the active browser tab; its staged draft is then removed",
    "dock without a screenId · into an inactive browser tab · from another site · valid",
    docking,
    docking.unreadable === "" &&
      docking.notTheActiveBrowserTab === "" &&
      docking.anotherSite === "" &&
      docking.valid === "CUSTOMER" &&
      docking.draftLeft === false &&
      app.current.workbench.tabs[0].searchRecordId === "CUST1001",
  );

  await act(() => void cbsCommand.execute("ACCOUNT I AC1001"));
  const typed = app.current.workbench.tabs[1];
  await act(() => app.current.session.clearSession());
  const refused = cbsCommand.execute("ACCOUNT I AC1002", { silent: true });
  await act();
  const tabsLeft = tabsNow();
  await app.unmount();
  check(
    "4.3 A typed command opens its tab with the signed-on user's rights; with nobody signed on it opens nothing",
    "ACCOUNT I AC1001 · signed out: ACCOUNT I AC1002",
    {
      opened: [typed?.screenId, typed?.searchRecordId, typed?.openFunction, typed?.screenMode],
      refused: refused.error,
      tabsLeft,
    },
    typed?.searchRecordId === "AC1001" &&
      typed.openFunction === CbsRecordFunction.INPUT &&
      typed.screenMode === CBS_EDIT_MODE &&
      !refused.isValid &&
      tabsLeft === "CUSTOMER ACCOUNT",
  );

  browser.sessionStorage.clear();
  const reader = await renderHook(
    () => ({
      api: store.useWorkbenchStoreApi(),
      active: store.useAlertStore((s) => s.isConfirmOpen),
    }),
    store.CbsAppStoreProvider,
  );
  const before = reader.renders;
  await act(() => reader.current.api.getState().addTab(tab("ACCOUNT")));
  const rerendered = reader.renders - before;
  const tabsRead = reader.current.api.getState().tabs.length;
  await reader.unmount();
  const outside = await quietly(() =>
    renderHook(() => store.useWorkbenchStore()).then(
      () => "no error",
      (err: Error) => err.message,
    ),
  );
  check(
    "4.4 useWorkbenchStoreApi reads the store without re-rendering its component; a store read outside its provider says which provider is missing",
    "addTab beside a useWorkbenchStoreApi() reader · useWorkbenchStore() with no provider",
    { rerendered, tabsRead, outside },
    rerendered === 0 && tabsRead === 1 && outside.includes("WorkbenchStoreProvider"),
  );

  // ── 5. Theme accent ──
  const [first, second] = CBS_THEME_PRESETS.map((preset) => preset.id);
  const page = document.documentElement;
  const cookie = clientConfig.storage.cookies.themeAccent;
  page.setAttribute("data-theme", second);
  const fromPage = await renderHook(() => store.useThemeAccent());
  const readFromPage = fromPage.current.accent;
  await act(() => fromPage.current.setAccent(first));
  const written = {
    accent: fromPage.current.accent,
    page: page.getAttribute("data-theme"),
    cookie: document.cookie,
  };
  page.setAttribute("data-theme", "");
  // biome-ignore lint/suspicious/noDocumentCookie: the fake document's cookie, as the page wrote it
  document.cookie = `${cookie}=${second}`;
  const fromCookie = (await renderHook(() => store.useThemeAccent())).current.accent;
  check(
    "5. The accent comes from the page, else the cookie; choosing one writes both",
    `page=${second} → setAccent(${first}) · cookie=${second}`,
    { readFromPage, written, fromCookie },
    readFromPage === second &&
      written.accent === first &&
      written.page === first &&
      written.cookie.startsWith(`${cookie}=${first};`) &&
      fromCookie === second,
  );

  finish();
}

runSuite().catch((err: unknown) => {
  console.error("Fatal Test Suite Crash:", err);
  process.exit(1);
});
