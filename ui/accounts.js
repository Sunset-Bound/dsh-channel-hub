import { createAccountEditor } from "./editor.js";
export function createAccounts(react, { S, TONE, DOT, ON, RefreshModelsButton }) {
  const AUTH_PATH = "/plugins/dsh-connect/auth";
  const AccountEditor = createAccountEditor(react, S);
  function AuthRow(props) {
    const {
      row,
      t,
      note,
      busy,
      onSave,
      onAction,
      onUpdated,
      renameDraft,
      onRenameChange,
      renaming,
      onRenameToggle,
      onRenameCommit,
    } = props;
    const [open, setOpen] = react.useState(false);
    /**
     * 删除分两步：先变"确认删除"，再点才真删。
     * 不用 `window.confirm` —— 在 DSH 的 webview 里它未必弹出，而"点两次"在哪都可靠。
     */
    const [confirming, setConfirming] = react.useState(false);
    const signedIn = row.state === "signed-in";
    const configured = row.configured === true;
    const disabled = row.disabled === true;
    const canWrite = row.writable === true;
    const path = row.targetPath === null || row.targetPath === undefined ? (row.source ?? "") : row.targetPath;
    return react.createElement(
      "div",
      { style: S.row },
      react.createElement(
        "div",
        { style: S.rowHead },
        react.createElement("span", {
          style: {
            width: "8px",
            height: "8px",
            borderRadius: "50%",
            background: signedIn ? DOT.signed : DOT.off,
            flex: "none",
          },
        }),
        react.createElement("span", { style: S.name }, renaming === true ? "" : row.displayName),
        // 改名：点「改名」就地展开输入框，确认提交（op=update）。
        renaming === true
          ? react.createElement(
              "span",
              { style: { display: "inline-flex", gap: "4px", flex: "1 1 auto", minWidth: "0" } },
              react.createElement("input", {
                value: renameDraft,
                style: { ...S.chip, flex: "1 1 auto", minWidth: "0" },
                autoFocus: true,
                onChange: (event) => onRenameChange(event.target.value),
                onKeyDown: (event) => {
                  if (event.key === "Enter") onRenameCommit();
                  if (event.key === "Escape") onRenameToggle();
                },
              }),
              react.createElement(
                "button",
                {
                  type: "button",
                  style: { ...S.chip, ...(renameDraft.trim() === "" ? S.disabledBtn : {}) },
                  disabled: renameDraft.trim() === "" || busy === true,
                  onClick: onRenameCommit,
                },
                t("authRenameOk"),
              ),
              react.createElement(
                "button",
                { type: "button", style: S.chip, onClick: onRenameToggle },
                t("authCancel"),
              ),
            )
          : react.createElement("span", { style: S.spacer }),
        // 更新模型放最前；结果向左浮出（见组件内的绝对定位），不占这一行宽度。
        configured && signedIn === true ? react.createElement(RefreshModelsButton, { row, t, onUpdated }) : null,
        renaming === true
          ? null
          : react.createElement(
              "button",
              { type: "button", style: S.chip, onClick: onRenameToggle, title: t("authRename") },
              t("authRename"),
            ),
        react.createElement(
          "span",
          { style: { ...S.muted, color: disabled ? TONE.muted : signedIn ? TONE.ok : TONE.muted } },
          configured
            ? disabled
              ? t("channelDisabled")
              : signedIn
                ? t("authSignedIn")
                : t("authSignedOut")
            : t("authIdle"),
        ),
        canWrite
          ? react.createElement(
              "button",
              {
                type: "button",
                style: { ...S.chip, ...(open ? ON : {}) },
                onClick: () => {
                  if (busy) return;
                  setOpen(!open);
                },
              },
              open ? t("authCollapse") : configured ? t("authPaste") : t("authAdd"),
            )
          : null,

        // 禁用 / 启用：只对已配置的槽位有意义
        configured
          ? react.createElement(
              "button",
              { type: "button", style: S.chip, onClick: () => onAction(disabled ? "enable" : "disable", row) },
              disabled ? t("channelEnable") : t("channelDisable"),
            )
          : null,
        // 空槽位同样支持删除注册表条目。
        react.createElement(
          "button",
          {
            type: "button",
            style: { ...S.chip, ...(confirming ? { color: TONE.error, borderColor: TONE.error } : {}) },
            title: t("authDeleteWarn"),
            onClick: () => {
              if (!confirming) {
                setConfirming(true);
                return;
              }
              setConfirming(false);
              onAction("delete", row);
            },
          },
          confirming ? t("authConfirmDelete") : t("authDelete"),
        ),
      ),
      react.createElement(
        "div",
        { style: { ...S.muted, ...S.ellipsis }, title: path },
        configured ? path : t("authSlotHint"),
      ),
      canWrite ? null : react.createElement("div", { style: { ...S.muted, color: TONE.warn } }, t("authNoTarget")),
      open && canWrite ? react.createElement(AccountEditor, { row, t, busy, onSave, onUpdated }) : null,
      note === undefined ? null : react.createElement("div", { style: S.muted }, note),
    );
  }

  /** 认证区主体：拉 /auth，逐渠道一行。 */
  function AuthSection(props) {
    const { t } = props;
    const [rows, setRows] = react.useState(undefined);
    const [notes, setNotes] = react.useState({});
    const [busy, setBusy] = react.useState(undefined);
    /** 添加渠道表单（受控）：kind / id / displayName。 */
    const [adding, setAdding] = react.useState(false);
    const [nextSlot, setNextSlot] = react.useState(undefined);
    /** 下一个空闲 trae 槽位号（1 = `trae`，≥2 = `trae<N>`）。 */
    const [nextTrae, setNextTrae] = react.useState(undefined);
    const [newKind, setNewKind] = react.useState("workbuddy");
    /**
     * 新渠道的区域：`cn`（国区版）/ `global`（WorkBuddy AI 国际版）。
     * 两个客户端是独立安装、协议相同，只差上游 host 与凭据 basename —— 所以这是
     * 用户在**添加渠道时**要选的一件事，而不是靠槽位号猜（见 channel-registry.js）。
     */
    const [newRegion, setNewRegion] = react.useState("cn");

    const [newId, setNewId] = react.useState("");
    const [newName, setNewName] = react.useState("");
    const [formNote, setFormNote] = react.useState(undefined);
    /** 行内改名的草稿：channelId → 输入值。 */
    const [renames, setRenames] = react.useState({});
    const [renaming, setRenaming] = react.useState(undefined);

    const generation = react.useRef(0);
    const [loadFailed, setLoadFailed] = react.useState(false);
    const load = react.useCallback(async () => {
      const request = ++generation.current;
      try {
        const response = await fetch(AUTH_PATH, {
          credentials: "same-origin",
          headers: { accept: "application/json" },
        });
        const body = await response.json().catch(() => undefined);
        if (generation.current !== request) return;
        if (!response.ok || !Array.isArray(body?.channels)) throw Error();
        setLoadFailed(false);
        setRows(body.channels);
        setNextSlot(body.nextWorkbuddySlot);
        setNextTrae(body.nextTraeSlot);
      } catch {
        if (request === generation.current) setLoadFailed(true);
      }
    }, []);
    react.useEffect(() => {
      void load();
      return () => {
        generation.current++;
      };
    }, [load, props.refreshId]);

    // 「+ 添加渠道」展开时把表单滚进视野：scrollIntoView 沿真实 DOM 找
    // 实际可滚的祖先逐层滚动,弹窗 / 设置页 tab / 页面窗口都适用。
    const addRef = react.useRef(null);
    react.useEffect(() => {
      if (adding) addRef.current?.scrollIntoView({ block: "nearest" });
    }, [adding]);

    const save = async (row, secret) => {
      setBusy(row.id);
      try {
        const response = await fetch(AUTH_PATH, {
          method: "POST",
          credentials: "same-origin",
          headers: { accept: "application/json", "content-type": "application/json" },
          body: JSON.stringify({ channel: row.id, secret }),
        });
        const body = await response.json().catch(() => undefined);
        const message =
          response.ok && body?.ok
            ? (body?.note ?? t("authSaved"))
            : (body?.message ?? body?.error ?? `HTTP ${response.status}`);
        setNotes((prev) => ({ ...prev, [row.id]: message }));
        if (response.ok && body?.ok) {
          void load();
          return true;
        }
      } catch (error) {
        setNotes((prev) => ({ ...prev, [row.id]: String(error) }));
      } finally {
        setBusy(undefined);
      }
    };

    /**
     * 渠道管理动作：create / update / disable / enable / delete。
     *
     * 统一形状：`{ op, ...payload }`。disable / enable / delete 的 payload 是
     * `{ channel: 渠道 id }`；create 是 `{ kind, id, displayName }`；
     * update 是 `{ channel, displayName }`。
     */
    const act = async (action, payload) => {
      const key =
        action === "create" ? "__form" : action === "update" ? `__rename:${payload.channel}` : payload.channel;
      setBusy(key);
      try {
        const response = await fetch(AUTH_PATH, {
          method: "POST",
          credentials: "same-origin",
          headers: { accept: "application/json", "content-type": "application/json" },
          // 字段名是 `op` 不是 `action`：`action` 被 DSH 当保留字段吃掉（详见宿主 panel.js 的说明）。
          body: JSON.stringify({ op: action, ...payload }),
        });
        const body = await response.json().catch(() => undefined);
        const message = response.ok ? body?.note : (body?.message ?? body?.error ?? `HTTP ${response.status}`);
        if (action === "create") {
          setFormNote(message);
          if (response.ok) {
            setAdding(false);
            setNewId("");
            setNewName("");
          }
        } else if (action === "update") {
          setNotes((prev) => ({ ...prev, [payload.channel]: message }));
          if (response.ok) setRenaming(undefined);
        } else {
          setNotes((prev) => ({ ...prev, [key]: response.ok ? undefined : message }));
        }
        void load();
      } catch (error) {
        if (action === "create") setFormNote(String(error));
        else setNotes((prev) => ({ ...prev, [key]: String(error) }));
      } finally {
        setBusy(undefined);
      }
    };

    if (loadFailed) return react.createElement("button", { style: S.chip, onClick: load }, t("retryAccounts"));
    if (rows === undefined) return react.createElement("div", { style: S.muted }, t("loading"));
    /**
     * 分成两组：已配置的（能登录/粘贴/禁用/删除/改名）与空闲槽位（同样一套操作）。
     *
     * 分组是为了让"加渠道"这件事**看得见** —— 以前失败的地方不是缺功能，而是
     * 空闲槽位根本不出现在界面上，用户不知道还能再加。
     */
    const group = (title, list) =>
      list.length === 0
        ? []
        : [
            react.createElement("div", { key: `h:${title}`, style: { ...S.muted, paddingTop: "6px" } }, title),
            ...list.map((row) =>
              react.createElement(AuthRow, {
                key: row.id,
                row,
                t,
                note: notes[row.id],
                busy: busy === row.id || busy === `__rename:${row.id}`,
                onSave: (secret) => save(row, secret),
                onAction: (action, target) => void act(action, { channel: target.id }),
                onUpdated: () => void load(),
                // 改名（update）：行内展开一个小输入框，确认后提交。
                renameDraft: renames[row.id] ?? row.displayName,
                onRenameChange: (value) => setRenames((prev) => ({ ...prev, [row.id]: value })),
                renaming: renaming === row.id,
                onRenameToggle: () => {
                  if (renaming === row.id) {
                    setRenaming(undefined);
                    return;
                  }
                  setRenames((prev) => ({ ...prev, [row.id]: row.displayName }));
                  setRenaming(row.id);
                },
                onRenameCommit: () => {
                  const value = (renames[row.id] ?? "").trim();
                  if (value === "" || value === row.displayName) {
                    setRenaming(undefined);
                    return;
                  }
                  void act("update", { channel: row.id, displayName: value });
                },
              }),
            ),
          ];

    /** 添加渠道表单：kind 下拉 + id 预填 + 显示名。 */
    const addForm =
      adding === false
        ? react.createElement(
            "button",
            {
              type: "button",
              style: { ...S.chip, alignSelf: "flex-start", marginTop: "4px" },
              onClick: () => {
                setNewKind("workbuddy");
                setNewId(nextSlot === undefined ? "" : `workbuddy${nextSlot}`);
                setNewName("");
                setNewRegion("cn");

                setFormNote(undefined);
                setAdding(true);
              },
            },
            t("authAddChannel"),
          )
        : react.createElement(
            "div",
            {
              ref: addRef,
              style: {
                display: "flex",
                flexDirection: "column",
                gap: "6px",
                padding: "8px 10px",
                border: "1px solid var(--dsw-alias-border-l2)",
                borderRadius: "8px",
              },
            },
            react.createElement(
              "label",
              { style: { display: "flex", alignItems: "center", gap: "8px" } },
              react.createElement("span", { style: S.muted }, t("authFormKind")),
              react.createElement(
                "select",
                {
                  value: newKind,
                  style: S.chip,
                  onChange: (event) => {
                    const kind = event.target.value;
                    setNewKind(kind);

                    if (kind === "workbuddy") setNewId(nextSlot === undefined ? "" : `workbuddy${nextSlot}`);
                    else if (kind === "trae")
                      setNewId(nextTrae === undefined ? "" : nextTrae === 1 ? "trae" : `trae${nextTrae}`);
                    else setNewId(kind);
                  },
                },
                react.createElement("option", { value: "workbuddy" }, "WorkBuddy"),
                react.createElement("option", { value: "trae" }, "Trae"),
              ),
            ),
            newKind === "workbuddy"
              ? react.createElement(
                  "label",
                  { style: { display: "flex", alignItems: "center", gap: "8px" } },
                  react.createElement("span", { style: S.muted }, t("authFormRegion")),
                  react.createElement(
                    "select",
                    {
                      value: newRegion,
                      style: S.chip,
                      onChange: (event) => setNewRegion(event.target.value),
                    },
                    react.createElement("option", { value: "cn" }, t("authRegionCn")),
                    react.createElement("option", { value: "global" }, t("authRegionGlobal")),
                  ),
                )
              : null,
            newKind === "workbuddy" || newKind === "trae"
              ? react.createElement(
                  "label",
                  { style: { display: "flex", alignItems: "center", gap: "8px" } },
                  react.createElement("span", { style: S.muted }, t("authFormId")),
                  react.createElement("input", {
                    value: newId,
                    style: { ...S.chip, flex: "1 1 auto" },
                    placeholder: newKind === "trae" ? "trae2" : "workbuddy4",
                    onChange: (event) => setNewId(event.target.value.trim()),
                  }),
                )
              : null,

            react.createElement(
              "label",
              { style: { display: "flex", alignItems: "center", gap: "8px" } },
              react.createElement("span", { style: S.muted }, t("authFormName")),
              react.createElement("input", {
                value: newName,
                style: { ...S.chip, flex: "1 1 auto" },
                placeholder: newKind === "workbuddy" ? "WorkBuddy 账号 4" : "Trae",
                onChange: (event) => setNewName(event.target.value),
              }),
            ),
            react.createElement(
              "div",
              { style: { display: "flex", gap: "6px" } },
              react.createElement(
                "button",
                {
                  type: "button",
                  style: { ...S.linkBtn, ...(newId === "" || busy === "__form" ? S.disabledBtn : {}) },
                  disabled: newId === "" || busy === "__form",
                  onClick: () =>
                    void act("create", {
                      kind: newKind,
                      id: newId,
                      displayName: newName,
                      ...(newKind === "workbuddy" ? { region: newRegion } : {}),
                    }),
                },
                busy === "__form" ? t("authSaving") : t("authCreate"),
              ),
              react.createElement(
                "button",
                { type: "button", style: S.chip, onClick: () => setAdding(false) },
                t("authCancel"),
              ),
            ),
            formNote === undefined
              ? null
              : react.createElement("div", { style: { ...S.muted, whiteSpace: "pre-wrap" } }, formNote),
          );

    return react.createElement(
      "div",
      { style: { display: "flex", flexDirection: "column", gap: "6px" } },
      react.createElement(
        "div",
        { style: S.hint },
        react.createElement("div", null, t("authIntro")),
        react.createElement("div", { style: { marginTop: "4px" } }, t("authMigrate")),
      ),
      ...group(
        t("authSectionActive"),
        rows.filter((row) => row.configured === true),
      ),
      ...group(
        t("authSectionIdle"),
        rows.filter((row) => row.configured !== true),
      ),
      addForm,
    );
  }

  return AuthSection;
}
