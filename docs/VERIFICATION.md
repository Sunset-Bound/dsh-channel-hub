# 验证与发布

## 本次验证范围

| 项目 | 结果 |
| --- | --- |
| Windows，Node 24.22.3 和 26.8.1 | 两个版本均通过 41 项离线测试 |
| DSH 0.3.0-rc.1 运行时 | 从宿主加载插件，模拟账号读取、只读状态、领取、企业账号和未登录分支通过 |
| 全新隔离 Web 配置 | 从本地 tgz 安装并启动，status、auth、models、settings、performance 五个 GET 请求均返回 200。认证页和模型页各 5 个未登录槽位 |
| 依赖与静态检查 | 锁定的开发依赖执行 npm audit 未报告已知漏洞。ESLint 未发现未定义名称或重复键。发布检查未命中已配置的敏感信息规则 |
| 真实账号与第三方服务 | 发行包未使用真实账号请求模型、充值、续期或签到。先前本机补丁的成功结果不代替本版本端到端验证 |
| 平台 | 未在 Linux、macOS、远端 GitHub Actions 或本机日常桌面配置中验证此候选包 |

### 可复现步骤

按 README 在隔离配置中安装。首次打开认证页，检查空槽位和自动签到开关。只使用个人授权的测试账号。不要把 DSH 输出的带认证参数的本地网址写进报告。

Windows 默认安装目录下，可从仓库根目录在单独的 PowerShell 终端执行宿主模块测试。它只在临时目录创建合成文件，不会发起模型请求。

```powershell
$exe = Join-Path $env:LOCALAPPDATA 'Programs\DeepSeek Harness\DeepSeek Harness.exe'
$env:ELECTRON_RUN_AS_NODE = '1'
try {
  & $exe --expose-internals (Resolve-Path .\tools\host-smoke.mjs).Path | Out-Host
} finally {
  Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
}
```

## 发布候选版

1. 从本地仓库创建自己的 GitHub 项目，保留 LICENSE 和 NOTICE。不要把整个 DSH 目录拖进仓库。若更换 npm 包名，同步修改 package.json、锁文件、cordis.patch.yml 和客户端注册 ID。
2. 在干净检出中执行 `npm ci --ignore-scripts`、`npm run check`、`npm test`、`npm pack --dry-run`，逐项检查文件清单。将 GitHub Actions 的 Linux 和 Windows 结果作为跨平台补充。
3. 创建候选标签 `v0.5.0-rc.1`，在 GitHub Release 中勾选预发行，附上 tgz 和对应 SHA-256。上传 GitHub 源码本身不会发布到 npm。若将来需要 npm 发布，另行核对包名所有权。
4. 正式版之前应使用授权的独立测试账号复核真实登录、额度、取消生成、分段流式输出、账号切换、续期和偏好持久化。在退出 DSH 后验证回退流程。

## 需要继续观察的边界

平台私有接口和模型格式可能随服务更新变化。跨进程写入没有全局事务；极端情况下需从个人备份恢复。超时并不取消已经送出的远端请求。敏感字符串检查采用规则匹配，未经第三方安全审计。
