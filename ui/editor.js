import { parseAccount, MAX_ACCOUNT_BYTES } from "../lib/shared/account.js";

export const messages = {
  zh: {
    "region-mismatch": "配置区域不匹配，请选择对应槽位或改用浏览器授权。",
    "expired-token": "Token 已过期，请重新授权。",
    retryAccounts: "未能读取账号，点击重试",
    startLogin: "浏览器授权",
    openLogin: "打开授权页 ↗",
    loginHelp: "在新页面完成授权，返回这里即可。",
    loginBusy: "正在申请授权…",
    loginError: "授权失败或已过期，请重试。新增槽位需先重启 DSH。",
    loginDone: "已登录，正在刷新账号。",
    chooseFile: "选择 JSON 文件",
    dragFile: "或拖入一个 JSON 文件",
    pasteJson: "粘贴 JSON",
    clearInput: "清空",
    replaceAccount: "确认替换此账号",
    validAccount: "配置格式正确，保存后生效",
    "bad-json": "请选择有效的 JSON 对象",
    "too-large": "配置不能超过 64 KiB",
    "no-access-token": "缺少 auth.accessToken 或 accessToken",
    "invalid-trae-config": "缺少 Trae token",
    manualTrae: "填写账号信息",
    importConfig: "导入配置",
    userField: "用户 ID",
    tokenField: "已授权的 Token",
    productField: "产品",
    fileError: "文件读取失败，请重新选择",
  },
  en: {
    "region-mismatch": "Wrong region. Choose the matching slot or use browser sign-in.",
    "expired-token": "Token expired. Renew authorization.",
    retryAccounts: "Could not load accounts. Retry",
    startLogin: "Sign in with browser",
    openLogin: "Open sign-in page ↗",
    loginHelp: "Authorize in the new tab and return here.",
    loginBusy: "Starting sign-in…",
    loginError: "Sign-in failed or expired. Restart DSH for new slots, then retry.",
    loginDone: "Signed in. Refreshing account.",
    chooseFile: "Choose JSON file",
    dragFile: "or drop one JSON file",
    pasteJson: "Paste JSON",
    clearInput: "Clear",
    replaceAccount: "Confirm account replacement",
    validAccount: "Valid format. Save to apply.",
    "bad-json": "Expected a JSON object",
    "too-large": "Maximum size is 64 KiB",
    "no-access-token": "Missing auth.accessToken or accessToken",
    "invalid-trae-config": "Missing Trae token",
    manualTrae: "Enter account details",
    importConfig: "Import configuration",
    userField: "User ID",
    tokenField: "Authorized token",
    productField: "Product",
    fileError: "File read failed. Choose another file.",
  },
};

export function createAccountEditor(React, S) {
  const h = React.createElement;
  return function AccountEditor({ row, t, busy, onSave, onUpdated }) {
    const [mode, setMode] = React.useState("file");
    const [input, setInput] = React.useState({});
    const [grant, setGrant] = React.useState(null);
    const [notice, setNotice] = React.useState("");
    const [confirmed, confirm] = React.useState(false);
    const picker = React.useRef(null);
    const revision = React.useRef(0);
    const controller = React.useRef(null);
    const reset = () => {
      revision.current++;
      controller.current?.abort();
      setGrant(null);
      setInput({});
      setNotice("");
      confirm(false);
    };
    React.useEffect(
      () => () => {
        revision.current++;
        controller.current?.abort();
      },
      [],
    );

    async function start() {
      reset();
      const abort = new AbortController();
      controller.current = abort;
      setNotice("loginBusy");
      try {
        const res = await fetch(row.loginPath + "/start", {
          method: "POST",
          signal: abort.signal,
          cache: "no-store",
        });
        const data = await res.json();
        if (!res.ok || !data.ok || !data.state || new URL(data.authUrl).protocol !== "https:") throw Error();
        if (abort.signal.aborted) return;
        abort.signal.addEventListener(
          "abort",
          () => {
            void fetch(row.loginPath + "/cancel?state=" + encodeURIComponent(data.state), {
              method: "POST",
              keepalive: true,
              cache: "no-store",
            }).catch(() => {});
          },
          { once: true },
        );
        setGrant({ ...data, deadline: Date.now() + data.expiresInMs });
        setNotice("loginHelp");
      } catch {
        if (!abort.signal.aborted) setNotice("loginError");
      }
    }
    React.useEffect(() => {
      if (!grant) return;
      let timer,
        failures = 0;
      const { signal } = controller.current;
      async function poll() {
        if (signal.aborted) return;
        if (Date.now() >= grant.deadline) return finish("loginError");
        let data;
        try {
          const res = await fetch(row.loginPath + "/poll?state=" + encodeURIComponent(grant.state), {
            cache: "no-store",
            signal,
          });
          data = await res.json();
          if (res.status >= 500) throw Error();
          failures = 0;
        } catch {
          if (!signal.aborted && ++failures < 3) timer = setTimeout(poll, 3000 * failures);
          else if (!signal.aborted) finish("loginError");
          return;
        }
        if (signal.aborted) return;
        if (data?.status === "waiting") timer = setTimeout(poll, 2500);
        else if (data?.ok && data.status === "signed-in") {
          finish("loginDone");
          onUpdated();
        } else finish("loginError");
      }
      function finish(message) {
        controller.current = null;
        setGrant(null);
        setNotice(message);
      }
      timer = setTimeout(poll, 2500);
      return () => clearTimeout(timer);
    }, [grant]);

    async function pick(files) {
      const version = ++revision.current;
      setInput({});
      setNotice("");
      if (files.length !== 1) return setNotice("fileError");
      if (files[0].size > MAX_ACCOUNT_BYTES) return setNotice("too-large");
      try {
        const raw = await files[0].text();
        if (version === revision.current) setInput({ raw });
      } catch {
        if (version === revision.current) setNotice("fileError");
      }
    }
    const ready = !row.configured || confirmed;
    const button = (key, onClick, disabled = false) =>
      h("button", { type: "button", style: S.chip, disabled: busy || disabled, onClick }, t(key));
    const flow = { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 };
    const field = (key, label, type) =>
      h("input", {
        type,
        placeholder: t(label),
        "aria-label": t(label),
        autoComplete: "off",
        spellCheck: false,
        disabled: busy,
        style: { ...S.chip, minWidth: 100, flex: "1 1 130px" },
        value: input[key] ?? "",
        onChange: (e) => {
          revision.current++;
          setNotice("");
          setInput({ ...input, [key]: e.target.value });
        },
      });
    const raw =
      mode === "manual"
        ? input.token?.trim() &&
          input.userId?.trim() &&
          JSON.stringify({
            product: input.product || "cn",
            userId: input.userId.trim(),
            token: input.token.trim(),
          })
        : input.raw;
    const parsed = raw && parseAccount(row.kind, raw, row.region);
    const active = grant || notice === "loginBusy";
    return h(
      "div",
      { style: { display: "grid", gap: 10, padding: "8px 0" } },
      row.configured &&
        !active &&
        h(
          "label",
          { style: flow },
          h("input", { type: "checkbox", checked: confirmed, onChange: (e) => confirm(e.target.checked) }),
          t("replaceAccount"),
        ),
      row.loginPath &&
        h(
          "div",
          { style: flow },
          grant
            ? h(
                "a",
                { href: grant.authUrl, target: "_blank", rel: "noopener noreferrer", style: S.chip },
                t("openLogin"),
              )
            : button("startLogin", start, !ready || !!active),
          active && button("authCancel", reset),
        ),
      !active &&
        h(
          "div",
          { style: flow },
          mode === "file" &&
            h(
              "div",
              {
                style: { ...flow, border: "1px dashed currentColor", borderRadius: 8, padding: 8 },
                onDragOver: (e) => e.preventDefault(),
                onDrop: (e) => {
                  e.preventDefault();
                  if (!busy) void pick(e.dataTransfer.files);
                },
              },
              h("input", {
                ref: picker,
                hidden: true,
                type: "file",
                accept: ".json,application/json",
                onChange: (e) => {
                  if (e.target.files.length) void pick(e.target.files);
                  e.target.value = "";
                },
              }),
              button("chooseFile", () => picker.current.click()),
              h("span", { style: S.muted }, t("dragFile")),
            ),
          mode !== "file" &&
            button("importConfig", () => {
              reset();
              setMode("file");
            }),
          mode !== "paste" &&
            button("pasteJson", () => {
              reset();
              setMode("paste");
            }),
          row.kind === "trae" &&
            mode !== "manual" &&
            button("manualTrae", () => {
              reset();
              setMode("manual");
            }),
        ),
      !active &&
        mode === "manual" &&
        h(
          "div",
          { style: flow },
          h(
            "select",
            {
              style: S.chip,
              "aria-label": t("productField"),
              value: input.product || "cn",
              disabled: busy,
              onChange: (e) => setInput({ ...input, product: e.target.value }),
            },
            h("option", { value: "cn" }, "Trae CN IDE"),
            h("option", { value: "solo" }, "SOLO CN"),
          ),
          field("userId", "userField", "text"),
          field("token", "tokenField", "password"),
        ),
      !active && mode === "paste" && field("raw", "pasteJson", "password"),
      h(
        "div",
        { role: "status", style: S.muted },
        notice ? t(notice) : parsed ? t(parsed.error || "validAccount") : "",
      ),
      !active &&
        (raw || mode === "manual") &&
        h(
          "div",
          { style: flow },
          button(
            busy ? "authSaving" : "authSave",
            async () => {
              if (await onSave(raw)) reset();
            },
            !ready || !parsed?.data,
          ),
          button("clearInput", reset),
        ),
    );
  };
}
