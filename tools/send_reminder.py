#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""GitHub Actions 用：读 data.json，把今天/明天要交的事发到同学的 QQ 邮箱。

本地试跑（只看内容、不发信）：  python tools/send_reminder.py --dry
"""
from __future__ import annotations

import json
import os
import smtplib
import ssl
import sys
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path

CN_TZ = timezone(timedelta(hours=8))
ROOT = Path(__file__).resolve().parents[1]
DATA_FILE = ROOT / "data.json"


def fmt_range(ev: dict) -> str:
    def short(day: str) -> str:
        return f"{int(day[5:7])}/{int(day[8:10])}"

    start, end = ev.get("start_date"), ev.get("end_date")
    if not start and not end:
        return "时间待定"
    if start and end and start != end:
        tail = f" {ev['end_time']} 截止" if ev.get("end_time") else " 截止"
        return f"{short(start)}–{short(end)}{tail}"
    day = start or end
    if ev.get("end_time"):
        return f"{short(day)} {ev['end_time']} 截止"
    if ev.get("start_time"):
        return f"{short(day)} {ev['start_time']}"
    return f"{short(day)} 当天截止"


def build_mail(events: list[dict], now: datetime) -> tuple[str, str]:
    lines = []
    for label, offset in (("今天", 0), ("明天", 1)):
        day = (now + timedelta(days=offset)).strftime("%Y-%m-%d")
        hits = [
            ev for ev in events
            if (ev.get("start_date") or ev.get("end_date"))
            and (ev.get("start_date") or ev.get("end_date")) <= day <= (ev.get("end_date") or ev.get("start_date"))
        ]
        if not hits:
            continue
        hits.sort(key=lambda e: (e.get("start_date") or "", e.get("start_time") or "99:99"))
        lines.append(f"【{label}】{int(day[5:7])} 月 {int(day[8:10])} 日")
        for ev in hits:
            lines.append(f"· {ev['title']}（{fmt_range(ev)}）")
            if ev.get("detail"):
                lines.append(f"   {ev['detail']}")
            for link in ev.get("links") or []:
                lines.append(f"   {link.get('label', '链接')}：{link.get('url', '')}")
        lines.append("")
    subject = f"班级日历提醒 {now.month} 月 {now.day} 日"
    if not lines:
        return subject, "今天和明天没有要交的东西，安心上课。"
    return subject, "\n".join(lines).strip() + "\n\n详情见班级日历页面。"


def main() -> None:
    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    events = [ev for ev in payload.get("events", []) if ev.get("default_on")]
    subject, body = build_mail(events, datetime.now(CN_TZ))

    users = [u.strip() for u in os.environ.get("QQ_MAIL_USERS", "").split(",") if u.strip()]
    if "--dry" in sys.argv or not users:
        print(f"[试跑] 主题：{subject}\n{body}")
        if not users:
            print("\n[提示] 没配 QQ_MAIL_USERS，只做了试跑，没有发信。")
        return

    host = os.environ.get("SMTP_HOST", "smtp.qq.com")
    port = int(os.environ.get("SMTP_PORT", "465"))
    sender = os.environ["SMTP_USER"]
    password = os.environ["SMTP_PASS"]

    context = ssl.create_default_context()
    sent, failed = 0, []
    with smtplib.SMTP_SSL(host, port, context=context, timeout=20) as server:
        server.login(sender, password)
        for user in users:
            msg = EmailMessage()
            msg["Subject"] = subject
            msg["From"] = f"班级日历 <{sender}>"
            msg["To"] = user
            msg.set_content(body)
            try:
                server.send_message(msg)
                sent += 1
            except Exception as exc:  # noqa: BLE001 单个地址失败不影响其他人
                failed.append(f"{user}: {exc}")
    print(f"发送完成：成功 {sent} 封，失败 {len(failed)} 封")
    for item in failed:
        print(" -", item)
    if failed and sent == 0:
        sys.exit(1)


if __name__ == "__main__":
    main()
