# DSH Channel Hub

在 DeepSeek Harness 的「渠道中心」统一管理 WorkBuddy 和 Trae。可以按账号查看登录状态、额度和模型，关闭某个渠道后再启用，仍保留逐个模型的选择。

**0.5.0-rc.1 · MIT · 非官方社区分支**
面向 DSH `0.3.0-rc.1`。在 Windows 的隔离 Web 配置中完成安装和接口验证。真实平台请求、跨平台桌面环境仍需验证，详见[测试记录](docs/VERIFICATION.md)。

| 渠道 | 支持范围 | 更新模型时的行为 |
| --- | --- | --- |
| WorkBuddy | 国内、企业、国际账号，独立槽位 | 从服务端刷新目录。企业账号不会尝试每日签到 |
| Trae | CN IDE、SOLO CN，多账号 | 重读当前产品的本地目录和配置。缺少目录时可能使用内置列表 |

本分支沿用现有 DSH 运行时标识 `dsh-connect`，不提供 Qoder、桌面凭据提取或自动解密功能。原项目和授权见 [NOTICE](NOTICE)。

打开「渠道中心 → 性能」可查看首响、生成速度、缓存命中率和失败情况。默认固定账号。[性能说明与离线基准](docs/PERFORMANCE.md) 包含可选调度和超时配置。

## 安装与首次使用

1. 下载 Release 的 `.tgz` 安装包并放在固定位置。只有源码时，在仓库根目录执行下面的构建命令。
2. 建议先用独立 Web 配置试用。下面是 Windows PowerShell 示例，在仓库根目录执行。新目录只用于这次测试。

```powershell
npm ci --ignore-scripts
npm test
npm run check
npm pack
$env:DSH_HOME = Join-Path $env:TEMP ("hub-test-" + [guid]::NewGuid())
dsh web --help
dsh plugin --profile web add (Resolve-Path .\dsh-channel-hub-0.5.0-rc.1.tgz).Path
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
dsh plugin --profile desktop add (Resolve-Path .\dsh-channel-hub-0.5.0-rc.1.tgz).Path
```

不要手动添加兼容性豁免。若要回退，退出桌面端，移除此分支，重装原包并还原自己的备份。旧版依赖桌面应用自动取号的用户需为相应槽位重新配置。详见[运行与迁移说明](docs/OPERATIONS.md)。

## 开发

开发环境使用 Node.js 22.19+ 的 22.x 或 24+。宿主提供模型和 Web 服务依赖。普通测试仅安装锁文件中的开发依赖，使用临时目录和合成账号，无需登录。

- `npm test` 运行核心和路由测试。
- `npm run check` 检查语法、模块引用、客户端注册、异常文件与敏感字符串。
- `npm pack --dry-run` 检查 npm 发布清单。安装包不携带测试、开发工具或账号文件。

[架构与风险](docs/OPERATIONS.md) · [验证与发布](docs/VERIFICATION.md) · [变更记录](CHANGELOG.md) · [安全反馈](SECURITY.md)

使用前请确认拥有对应服务的授权并遵循各平台条款。项目与 DeepSeek、WorkBuddy 和 Trae 官方无隶属关系。
