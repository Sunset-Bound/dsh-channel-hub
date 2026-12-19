export function trae() {
  //#region 文案
  const zh = {
    channelLine: "渠道 {channel} · 剩余积分 {credits}",
    creditsPair: "{remain} / {total}",
    creditsSolo: "{remain}",
    creditsUnavailable: "查询失败",
    loading: "读取中…",
    checkinAction: "签到",
    checkinActionWith: "签到 +{credits}",
    checkinBusy: "签到中…",
    checkinDone: "已签到",
    checkinRetry: "重试签到",
    checkinHint: "领取今日签到积分",
    checkinRewardHint: "领取今日签到积分（+{credits}）",
    checkinDisabled: "Trae 当前未开放签到",
    checkinFailed: "签到失败：{message}",
  };
  const en = {
    channelLine: "Channel {channel} · Credit {credits}",
    creditsPair: "{remain} / {total}",
    creditsSolo: "{remain}",
    creditsUnavailable: "unavailable",
    loading: "loading…",
    checkinAction: "Check in",
    checkinActionWith: "Check in +{credits}",
    checkinBusy: "Checking in…",
    checkinDone: "Checked in",
    checkinRetry: "Retry check-in",
    checkinHint: "Claim today’s check-in credit",
    checkinRewardHint: "Claim today’s check-in credit (+{credits})",
    checkinDisabled: "Trae check-in is not open right now",
    checkinFailed: "Check-in failed: {message}",
  };
  //#endregion

  //#region 插件入口
  /** 稳定浏览器插件名。 */
  const name = "dsh-trae-connect-client";
  const inject = ["slots", "locale"];

  /** 某个贡献抛错时降级成 console.error，不要毒死整个客户端加载器。 */
  const CONTRIBUTION_FAILED =
    "[dsh-trae-connect] client contribution failed to load (host provider unaffected):";
  function guard(label, fn) {
    try {
      return fn();
    } catch (error) {
      console.error(CONTRIBUTION_FAILED + " " + label, error);
      return undefined;
    }
  }

  function apply(ctx, options) {
    const namespace = "settings.trae";
    guard("copy", () => {
      ctx.effect(() => ctx.locale.register(namespace, { zh, en }), "dsh-trae-connect: copy");
    });
  }
  return apply;
}
