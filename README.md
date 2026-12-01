# 班级日历 · 参赛预览

班级通知可以按日期和分类浏览。每位使用者可订阅所需分类、标记完成或导出到手机日历。管理页可编辑通知、生成更新链接，也能把原始通知整理成可审核的草稿。

本仓库的通知与资料均为虚构演示内容。打开 `index.html` 或 GitHub Pages 查看预览。管理页演示口令为 `preview-2026`。这个口令用于切换本机界面，GitHub 发布另需对当前预览仓库具有写入权限的 Token。

- 录制时可先打开“创意周作品提交”展示双分类、截止时间和两条资料链接，再演示月历、订阅和 `.ics` 提醒。
- 管理页支持导入导出、自动清理与恢复、增量更新链接及 GitHub 发布。在本机编辑时，内容保存在当前浏览器。
- AI 整理需配置服务地址和整理授权码。服务源码及配置步骤见 [通知整理服务](notice-organizer/README.md)；模型密钥通过服务端 Secret 设置。
- QQ 邮件提醒可在 Actions 中配置 `SMTP_USER`、`SMTP_PASS`、`QQ_MAIL_USERS`。本地运行 `python tools/send_reminder.py --dry` 可预览邮件正文。

用 GitHub Pages 托管时，将发布源设为 `main` 分支的 `/ (root)`。`班级日历-单文件版.html` 内含演示日历种子，`demo-materials.html` 提供对应演示资料。
