![DSH Channel Hub · WorkBuddy + Trae](docs/hub.png)

[下载安装包](https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub/releases/download/v0.5.2/dsh-channel-hub-0.5.2.tgz) · [AI 自动安装](#ai-自动安装) · [终端安装](#终端安装) · [性能与调度](docs/PERFORMANCE.md)

![流式性能监控与会话调度](docs/stream.png)

# DSH Channel Hub

在 DeepSeek Harness 的「渠道中心」统一管理 WorkBuddy 和 Trae。可以按账号查看登录状态、额度和模型，关闭某个渠道后再启用，仍保留逐个模型的选择。

**0.5.2 · MIT · 非官方社区分支**
本版支持 DSH 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3 和 0.3.0-rc.4。安装后请完全退出并重启 DSH。下方命令已包含安装包的 SHA-256 校验。

### 本版变化

- 新增 DSH 0.3.0-rc.4 支持，保留 rc.1 至 rc.3 的兼容性。
- 会话调度在发送前复核来源和目标渠道。等待凭据时若渠道已替换或模型已禁用，停止本次请求，避免沿用失效的选择。
- 访问已不可用的绑定渠道不再延长会话绑定的 24 小时有效期。

### 近期功能

- Trae 自动同步本地模型。指定分组不可用时，菜单与请求一起切换到默认分组。仅支持手动推理的模型显示档位。
- 修复 Xhigh 映射和长上下文选择。性能页新增首段正文耗时和本地快照，便于区分推理等待和正文生成。
- 调度绑定会校验账号身份。换号后如原会话提示账号变化，请新建会话。

详见[更新日志](CHANGELOG.md)和[运行说明](docs/OPERATIONS.md)。

| 渠道 | 支持范围 | 更新模型时的行为 |
| --- | --- | --- |
| WorkBuddy | 国内、企业、国际账号，独立槽位 | 从服务端刷新目录。企业账号不会尝试每日签到 |
| Trae | CN IDE、SOLO CN，多账号 | 启动和巡检时自动读取对应客户端的本地模型表，点击「更新模型」立即重读。读取失败时沿用已有目录或内置列表 |

本分支沿用现有 DSH 运行时标识 `dsh-connect`，不提供 Qoder、桌面凭据提取或自动解密功能。原项目和授权见 [NOTICE](NOTICE)。

打开「渠道中心 → 性能」可查看首响、生成速度、缓存命中率和失败情况。默认固定账号。[性能说明与离线基准](docs/PERFORMANCE.md) 包含可选调度和超时配置。

## 终端安装

先运行 `dsh --version`，以下 v0.5.2 安装包适配 **0.3.0-rc.1**、**0.3.0-rc.2**、**0.3.0-rc.3** 和 **0.3.0-rc.4**。如果找不到命令，请先安装 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness/releases/tag/dsh-v0.3.0-rc.4) 并重新打开终端。已有旧版 Connect 插件时，先看下方迁移说明，避免重复注册。关闭目标实例后，只选择需要的配置安装。

| 使用场景 | 配置名 | 安装后 |
| --- | --- | --- |
| 桌面应用 | desktop | 完全退出后重开，进入渠道中心 |
| 浏览器 | web | 运行 `dsh web --host 127.0.0.1 --port 0`，打开终端给出的本地链接 |
| 交互式终端 | tui | 运行 `dsh tui`，检查模型列表。图形面板仅在桌面或 Web 中提供 |

各配置独立安装。桌面环境已验证五个账号状态。签到状态按账号及北京时间保存成功记录；Trae 缓存读取量缺失时尝试补查账单。Web 隔离配置已通过安装检查。TUI 完整模型调用和其他系统尚未实测。

### Windows PowerShell

将首行改成需要的配置名。脚本下载固定版本，校验通过后才安装。

```powershell
$target = 'desktop'
$file = 'dsh-channel-hub-0.5.2.tgz'
$dir = Join-Path $HOME 'dsh-packages'
New-Item -ItemType Directory -Force $dir | Out-Null
$pkg = Join-Path $dir $file
Invoke-WebRequest "https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub/releases/download/v0.5.2/$file" -OutFile $pkg -ErrorAction Stop
if ((Get-FileHash $pkg -Algorithm SHA256).Hash -ne ((Invoke-RestMethod "https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub/releases/download/v0.5.2/$file.sha256").Trim().Split(' ')[0])) { throw 'SHA256 mismatch' }
dsh plugin --profile $target add $pkg
dsh plugin --profile $target list dsh-channel-hub
```

### Windows CMD

手动下载页首安装包，保留在固定目录，在该目录打开 CMD。先用第一条命令对照 Release 附件中的 SHA256，一致后再执行后两条。

```bat
certutil -hashfile dsh-channel-hub-0.5.2.tgz SHA256
dsh plugin --profile desktop add "%CD%\dsh-channel-hub-0.5.2.tgz"
dsh plugin --profile desktop list dsh-channel-hub
```

### macOS 与 Linux · Bash / Zsh

```sh
(
  set -eu
  target=web
  file=dsh-channel-hub-0.5.2.tgz
  mkdir -p "$HOME/dsh-packages"
  cd "$HOME/dsh-packages"
  curl -fL "https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub/releases/download/v0.5.2/$file" -o "$file"
  hash=$(curl -fsSL "https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub/releases/download/v0.5.2/$file.sha256" | cut -d " " -f1)
  if command -v sha256sum >/dev/null; then
    echo "$hash  $file" | sha256sum -c -
  else
    echo "$hash  $file" | shasum -a 256 -c -
  fi
  dsh plugin --profile "$target" add "$PWD/$file"
  dsh plugin --profile "$target" list dsh-channel-hub
)
```

## AI 自动安装

把下面整段交给有本地终端权限的 AI 助手，将 desktop 换成 web 或 tui 即可选择其他配置。建议从目标 DSH 实例外运行，避免安装中断当前会话。

```text
请在我的电脑上安装 https://github.com/Sunset-Bound/dsh-workbuddy-trae-hub 的 v0.5.2，目标配置 desktop。
先检查 dsh --version 是否为 0.3.0-rc.1、0.3.0-rc.2、0.3.0-rc.3 或 0.3.0-rc.4，检查目标配置有无旧版 Connect 插件或同名服务。
版本不符、发现冲突或需要关闭未保存会话时先停下说明。不要修改其他配置或绕过兼容性检查。
按 README 下载页首的 tgz 到固定目录并核对 SHA256，使用 dsh plugin --profile desktop add 安装。
用 list 核对版本，报告结果、重启方法和卸载命令。不要读取账号内容、代填密钥、签到或调用收费模型。
```

### 更新与卸载

升级前备份配置和旧包，退出实例，使用新版对应的下载地址和校验值重新执行安装。卸载只需执行 `dsh plugin --profile desktop remove dsh-channel-hub`，按实际配置替换 desktop。重启后若仍看不到面板，请核对配置名、DSH_HOME 和版本。遇到 401 时先在认证页检查账号授权，不要把令牌贴到 Issue。

## 从源码构建与首次使用

1. 下载页首的 `.tgz` 安装包并放在固定位置。只有源码时，在仓库根目录执行下面的构建命令。
2. 建议先用独立 Web 配置试用。下面是 Windows PowerShell 示例，在仓库根目录执行。新目录只用于这次测试。

```powershell
npm ci --ignore-scripts
npm test
npm run check
npm pack
$env:DSH_HOME = Join-Path $env:TEMP ("hub-test-" + [guid]::NewGuid())
dsh web --help
dsh plugin --profile web add (Resolve-Path .\dsh-channel-hub-0.5.2.tgz).Path
dsh web --host 127.0.0.1 --port 0
```

关闭测试终端即可结束本次环境变量设置。测试目录可能包含账号材料，请按私人数据保管。仅安装现成包时跳过前四条命令，在安装包所在目录运行后面的命令。

3. 打开「渠道中心 → 认证」。空槽位只在认证页显示。使用你有权使用的账号 JSON 配置，按账号单独保存。添加或删除槽位后重启。无需把凭据发给任何人。
4. 默认只读刷新。需要打开面板时签到，可在偏好中开启自动签到。原来显式保存的偏好会继续生效。隐藏或禁用的渠道不参与面板批量领取。
5. 模型目录变化后点击「更新模型」查看新增、移除和推理档位变化。显示登录状态不保证实时配额、模型调用或签到成功。

### 迁移现有桌面配置

**不要同时加载旧插件与本分支**，两者会注册相同的服务。先退出 DSH，私下备份个人数据目录和原安装包。检查 `connect-channels.json`，有 Qoder 或其他不认识的条目时请先用独立配置试用。新版对这些文件拒绝覆盖。

在没有设置测试用 `DSH_HOME` 的新终端里，先通过插件管理器移除原包并保留数据，再用下列命令安装。仅在决定迁移后操作。

```powershell
dsh plugin --profile desktop add (Resolve-Path .\dsh-channel-hub-0.5.2.tgz).Path
```

不要手动添加兼容性豁免。若要回退，退出桌面端，移除此分支，重装原包并还原自己的备份。旧版依赖桌面应用自动取号的用户需为相应槽位重新配置。详见[运行与迁移说明](docs/OPERATIONS.md)。

## 开发

开发环境使用 Node.js 22.19+ 的 22.x 或 24+。宿主提供模型和 Web 服务依赖。普通测试仅安装锁文件中的开发依赖，使用临时目录和合成账号，无需登录。

- `npm test` 运行核心和路由测试。
- `npm run check` 检查语法、模块引用、客户端注册、异常文件与敏感字符串。
- `npm pack --dry-run` 检查 npm 发布清单。安装包不携带测试、开发工具或账号文件。

[架构与风险](docs/OPERATIONS.md) · [验证与发布](docs/VERIFICATION.md) · [变更记录](CHANGELOG.md) · [安全反馈](SECURITY.md)

使用前请确认拥有对应服务的授权并遵循各平台条款。项目与 DeepSeek、WorkBuddy 和 Trae 官方无隶属关系。
