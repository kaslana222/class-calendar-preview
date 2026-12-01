# 班级日历 V4.0 整理后台

当前源码修订：`organizer-audit-20261029`。本轮对应审查报告 A1、A2、A3、A6；保留现有整理 Skill、日期与链接证据、多分类和上传审核流程。

## 构建与本地检查

在项目根目录运行：

```powershell
node notice-organizer/build.mjs
node --test notice-organizer/test.mjs
```

构建只使用 Node 内置功能，把 core、service 与 `docs/skills/class-notice-organizer/SKILL.md` 打包到 `worker.bundle.mjs`。复制部署时使用生成包全文；仅修改源码文件但不重建生成包不会更新线上代码。

## 真实部署需要的配置

维护者在 Cloudflare 私下配置，实际值不写入源码或聊天：

- Secret `DEEPSEEK_API_KEY`：DeepSeek 模型 API Key。
- Secret `ORGANIZER_CODE`：日历管理员填写的整理授权码。
- Text `ALLOWED_ORIGIN`：填写预览网页实际 Origin（仅协议和主机），用于跨域调用；多个受控入口可逗号分隔。
- 兼容性标志 `enable_request_signal`：供运行时向 `request.signal` 传递客户端取消。

`wrangler.jsonc` 已包含该标志。若手动粘贴代码到 Cloudflare 网页，仍须在 Worker 的 Settings → Runtime → Compatibility flags 中单独添加它并保存；粘贴代码不会同步本地 Wrangler 配置。依据：[Cloudflare Request.signal](https://developers.cloudflare.com/workers/configuration/compatibility-flags/#enable-requestsignal-for-incoming-requests)。

现有 Secrets 保留，API Key 不交给其他负责人。网页仍只需要服务地址和整理授权码。

## 触发与取消

- 一批通知首次粘贴后自动整理一次；后续编辑原文、日期上下文或服务设置不自动请求，点击“重新整理”才再次调用。
- 清空原文或成功上传后，下一批粘贴可再次自动整理。
- 每次请求拥有自己的控制器、计时器、编号和取消原因；旧超时不会取消新请求，旧结果不会覆盖当前草稿。
- 网页取消时会尽力联动 Worker 与上游 fetch 的 signal；需启用上述兼容性标志。运行平台的实际断开传播和模型计费仍须真实验证，不能承诺取消就没有已经产生的费用。
- 单次模型调用保持非思考模式 DeepSeek Flash、最多 6000 输出 tokens；上游期限 45 秒、前端期限 55 秒，不做自动重试。

## 数值校验

- 数字按完整 token 比较，避免 800 被 8000 的子串包含误判。
- 金额与比例对照原文以及所属事实引文；明确不一致的金额/比例拒绝生成草稿。
- 支持千分位、无意义小数尾零、人民币符号和元/千元/万元的精确十进制等价形式；遗漏继续提示人工核对。
- 这不构成对全部自然语言语义的证明，数字所属对象、条件、例外及原文准确性仍需人工检查。

## 诊断与日志

请求形如 `POST /organize?request_id=<UUID>`，不增加自定义请求头，仍使用 Authorization、Content-Type 的原跨域预检规则。

成功及应用错误的 JSON 顶层附 `meta`，包括修订号、request_id、阶段、毫秒耗时、固定错误码、HTTP 状态及上游状态、finish_reason、Retry-After。响应也带 `X-Request-ID`；429 的 Retry-After 保留，不自动重试。

应用日志只记录相同的必要元数据，不记录 API Key、授权码、请求正文或模型输出。前端“本次整理诊断”可以提供给维护者；诊断不写入公开通知数据。

常用错误码：`NETWORK_ERROR`（浏览器连接）、`CLIENT_TIMEOUT`（前端55秒）、`UPSTREAM_TIMEOUT`（模型45秒）、`UPSTREAM_NETWORK_ERROR`、`UPSTREAM_HTTP_ERROR`、`UPSTREAM_JSON_INVALID`、`MODEL_OUTPUT_JSON_INVALID`、`MODEL_OUTPUT_INCOMPLETE`、`FACT_NUMBER_MISMATCH`、`RESULT_CATEGORY_INVALID`、`RESULT_DATE_INVALID`、`REQUEST_CANCELLED`、`INTERNAL_ERROR`。

在 Cloudflare 日志中按 request_id 对齐同次请求。平台强制终止或浏览器/TLS/CORS 阻断可能无法得到应用 JSON，需结合平台 invocation outcome 和前端诊断判断；不能仅凭 Failed to fetch 确定密钥、余额、网络或免费套餐是根因。

GET 服务根地址仍返回“接口不存在”，但会附带修订号，用于不调用模型的版本核对。

## 验收边界

本地模拟通过不代表真实模型、Cloudflare 原生运行、断开传播、CPU/Wall time、费用和手机内置浏览器已验收。发布、平台登录、真实模型调用与充值按用户单独授权执行。

原本地 data.json 是历史样本。更新网页时只覆盖仓库根 index.html，不用旧 data.json 覆盖线上新通知。
