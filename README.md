# f-ck_data_brokers-dashboard

A local web dashboard for **[f\*ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers)** by
**[gary23w](https://github.com/gary23w)** and contributors: one page where you see every deletion request, what each
broker answered, and what needs you next, with a button for every step.

> **This is an unofficial companion, not part of the original project.** All the real work (the broker list, the
> letters, the laws, reading replies, sending) is done by f\*ck_data_brokers itself. This dashboard runs that tool's own
> code and changes none of it. If it helps you, **[star the original repository](https://github.com/gary23w/f-ck_data_brokers)**:
> that is where the work is.
>
> By using it you accept the original project's **[policy](https://github.com/gary23w/f-ck_data_brokers/blob/main/policy.md)**:
> you send the letters and you are responsible for them.

## What it adds

- **Every request in colour**: 🔴 problem (overdue, refused twice, dead address, form wants ID) · 🟠 needs you
  (reply to review, answer to send, form to fill) · 🔵 waiting on them · 🟢 finished · ⚪ not sent yet.
- **Replies are held for review, not acted on.** Fetching the inbox only reads and sorts the brokers' replies. For each
  one you see their text, how the tool reads it, and a preview of exactly what accepting would do (the state change and
  the letter it would write), before anything happens. Then accept it, teach the tool when it misread, move it to another
  request, or dismiss it.
- **Teach by selecting words** in the reply. You see whether the rule works, which older rule beats it if not, and
  which other held replies it would change, before it is taught.
- **Recategorize** a request the tool got wrong: say what the reply really meant, see the result, apply.
- **Your rules** page: the phrases you taught, flags the ones that contradict or can never win, and lets you share them
  upstream so every copy of the tool learns them.
- Setup, the broker list (search, skip, add), letters, sending, forms, reminders and the official extra steps for
  where you live, all as buttons.

## Requirements

- A checkout of [f\*ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers) (Python 3).
- [Flask](https://flask.palletsprojects.com/) 2 or newer: `sudo apt install python3-flask` or `pip install --user flask`.
  (The original tool needs no packages at all; only this dashboard does.)
- A browser. Nothing is loaded from the internet: no CDN, no fonts, no tracking.

## Install

```sh
git clone https://github.com/gary23w/f-ck_data_brokers.git
cd f-ck_data_brokers
git clone <this repository's URL> f-ck_data_brokers-dashboard
echo f-ck_data_brokers-dashboard/ >> .git/info/exclude   # keeps "git pull" of the original clean
```

The dashboard looks for f\*ck_data_brokers in the folder above its own. To keep it somewhere else, point to the
checkout: `FDB_UPSTREAM=/path/to/f-ck_data_brokers python3 dashboard.py`.

## Use

```sh
python3 f-ck_data_brokers-dashboard/dashboard.py            # opens your browser
python3 f-ck_data_brokers-dashboard/dashboard.py --no-browser --port 8765
```

First run: **⚙ Setup** (who you are) → **⟳ Broker list** → **✉ Write letters** → **➤ Send** or the send page →
**⇣ Fetch inbox** as replies come in → review them → **⏰ Chase** after the deadlines.

After pulling a new version of the original tool, check that the dashboard still fits it:

```sh
python3 f-ck_data_brokers-dashboard/dashboard.py --check
```

## How it works

Every button calls the original tool's own programming interface (`mcp_server.call_tool`, the same one its AI
integration uses), under its own lock, so a scheduled `auto` run and the dashboard never save over each other.
Your details and state stay where the tool keeps them (`~/.fuck_data_brokers`, or `FDB_HOME`).

Four things are the dashboard's own, because the original has no such step:

| | |
|---|---|
| **Hold** | While the inbox is read, replies are only classified and queued in `tui-pending.jsonl`. The queue is on disk before the tool marks the mail as read. |
| **Preview** | The tool's real `read_reply` runs on a copy of your state that is never saved, with draft files and form fetching switched off. |
| **History** | The text of each reply, in `tui-replies.jsonl` (the tool itself keeps only what kind it was). |
| **Recategorize** | The one place the dashboard writes the state itself, as the tool has no undo: unsent mail is set aside with the tool's own function, the request goes back to waiting, and the tool's `read_reply` acts on the reply as you say. It saves through the tool's own save, which keeps a `.bak` copy. |

Both files are created readable by you only (0600), next to the tool's state.

## Security

The dashboard is a small web server on your computer, holding personal data, so:

- It listens on `127.0.0.1` only and needs a fresh random token each start (in the link it opens).
- It refuses requests for any other host name (DNS rebinding), and every change needs a header that other web pages
  cannot send. The cookie is `HttpOnly` and `SameSite=Strict`.
- A strict Content Security Policy: only its own script and styles, nothing from elsewhere, no framing.
- Everything a broker wrote is shown as plain text, never as HTML.
- The original tool's send and forms pages are served sandboxed: their scripts run in an origin of their own.
- An app password for your mailbox is used for that one run and never saved.
- Only a fixed list of the tool's functions can be called.

Found a problem? Please open an issue here. Problems with the letters, laws or broker list belong to the
[original project](https://github.com/gary23w/f-ck_data_brokers/issues).

## Limits

- **Send** sends everything waiting (the tool has no per-email send); for one at a time, use the send page.
- Mail from an address that is not the broker's own, or without your reference, shows only its subject and the tool's
  note: the tool does not pass the text on.
- Letters asking a platform to delete everything, account included (`letters --everything`), are only in the tool's
  own command line.

## Credits and license

- **[f\*ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers)**, by [gary23w](https://github.com/gary23w)
  and the fuck_data_brokers contributors, MIT License. Everything this dashboard does, it does through that project.
  Its code is not copied here; you install it yourself (see Install).
- This dashboard: MIT License, see [LICENSE](LICENSE).
