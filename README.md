# f-ck_data_brokers-dashboard

A local web dashboard for **[f\*ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers)** by
**[gary23w](https://github.com/gary23w)** and contributors. One page shows every deletion request, what each broker
answered and what needs you next, with a button for every step. It also lets you see what the tool will do with a
broker's reply *before* it does it.

![The dashboard: requests in colour on the left, a held reply with the preview of what accepting would do on the right](docs/screenshot.png)

> **This is an unofficial companion, not part of the original project.**
> All the real work (the broker list, the letters, the laws, reading replies, sending) is done by f\*ck_data_brokers.
> The dashboard runs that tool's own code and changes none of it. If it helps you,
> **[star the original repository](https://github.com/gary23w/f-ck_data_brokers)**: that is where the work is.
>
> By using it you accept the original project's **[policy](https://github.com/gary23w/f-ck_data_brokers/blob/main/policy.md)**:
> you send the letters and you are responsible for them.

## Contents

- [What it adds](#what-it-adds)
- [What you need](#what-you-need)
- [Install, step by step](#install-step-by-step)
- [First run](#first-run)
- [Everyday use](#everyday-use)
- [Updating](#updating)
- [How it works](#how-it-works)
- [Your data](#your-data)
- [Security](#security)
- [Troubleshooting](#troubleshooting)
- [Limits](#limits)
- [Credits and license](#credits-and-license)

## What it adds

- **Every request in colour.**
  🔴 problem: overdue, refused twice, dead address, a form that demands ID ·
  🟠 needs you: a reply to review, an answer to send, a form to fill ·
  🔵 waiting on them · 🟢 finished · ⚪ written, not sent yet.
- **Replies are held for review, not acted on.** Fetching the inbox only reads and sorts the brokers' replies. For each
  one you see their text, how the tool reads it, and a preview of exactly what accepting would do: the state change and
  the full letter it would write. Then you accept it, teach the tool what it misread, move it to another request, or
  dismiss it.
- **Teach by selecting words** in the reply. Before anything is taught you see whether the rule works, which older rule
  would beat it, and which other held replies it would change.
- **Recategorize** a request the tool got wrong: say what the reply really meant, see the result, apply it.
- **Your rules**: the phrases you taught, with a warning on any that contradict each other or can never win, and the
  lines to share with the original project so every copy of the tool learns them.
- **Everything else as buttons**: setup, the broker list (search, skip, add), letters, sending, forms, reminders, and
  the free official steps for where you live.

## What you need

| | |
|---|---|
| **Python 3.9 or newer** | Check with `python3 --version` (Windows: `py --version`). Free from [python.org](https://www.python.org/downloads/). |
| **f\*ck_data_brokers** | The original tool. Step 1 below installs it. |
| **Flask** | The only package the dashboard needs. Step 3 below installs it. (The original tool itself needs none.) |
| **A web browser** | Any modern one. Nothing is loaded from the internet: no CDN, no fonts, no tracking. |
| **An app password** *(optional)* | Only to send letters and read replies straight from your mailbox. You create it in your email account's security settings, after turning on two-step sign-in. The original README explains it under [Sending the letters](https://github.com/gary23w/f-ck_data_brokers#sending-the-letters-for-free). Without one you send from your own mail program and paste replies in. |

Tested on Linux. macOS and Windows should work the same way but have not been tried yet; reports are welcome.

## Install, step by step

The dashboard sits **on top of** the original tool: it lives in a folder inside the tool's folder and uses the tool
from there. Your copy of the original stays untouched, so you can keep updating it.

### Step 1: get the original tool

The recommended way is with git, which makes updating one command:

```sh
git clone https://github.com/gary23w/f-ck_data_brokers.git
cd f-ck_data_brokers
```

<details>
<summary>Without git: the ZIP download, or pip</summary>

- **ZIP:** on [the original repository](https://github.com/gary23w/f-ck_data_brokers), click the green **Code** button,
  then **Download ZIP**. Unzip it and open a terminal in the unzipped folder. Then continue with step 2.
- **pip:** `pip install fuck-data-brokers`. In this case the dashboard can live in any folder; skip the "inside" part
  of step 2, as it finds the installed tool by itself.

</details>

### Step 2: put the dashboard inside it

Still in the `f-ck_data_brokers` folder:

```sh
git clone https://github.com/IominimoI/f-ck_data_brokers-dashboard.git
```

You now have:

```
f-ck_data_brokers/                       the original tool
├── fuck_data_brokers.py
├── src/
└── f-ck_data_brokers-dashboard/         this dashboard
    ├── dashboard.py
    └── dashboard/
```

If you got the original with git, tell it to ignore the dashboard's folder, so `git pull` stays clean:

```sh
echo f-ck_data_brokers-dashboard/ >> .git/info/exclude
```

(No git? Download this repository's ZIP the same way and unzip it into the tool's folder, so the layout above is the
same.)

### Step 3: install Flask

Pick the line for your system:

| System | Command |
|---|---|
| Debian, Ubuntu, Mint, Parrot, Kali | `sudo apt install python3-flask` |
| Fedora | `sudo dnf install python3-flask` |
| Arch, Manjaro | `sudo pacman -S python-flask` |
| macOS, other Linux | `python3 -m pip install --user flask` |
| Windows | `py -m pip install flask` |

<details>
<summary>Prefer a virtual environment, or pip refuses with "externally-managed-environment"?</summary>

Inside the `f-ck_data_brokers` folder:

```sh
python3 -m venv .venv
. .venv/bin/activate            # Windows: .venv\Scripts\activate
pip install flask
```

Run the `activate` line again in every new terminal before starting the dashboard. If you use git for the original
tool, also ignore this folder: `echo .venv/ >> .git/info/exclude`.

</details>

### Step 4: check that it fits

```sh
python3 f-ck_data_brokers-dashboard/dashboard.py --check
```

Every line should start with `ok`. A `PROBLEM` line means the original tool changed in a way this dashboard does not
know yet: please [open an issue](https://github.com/IominimoI/f-ck_data_brokers-dashboard/issues).

### Step 5: start it

```sh
python3 f-ck_data_brokers-dashboard/dashboard.py
```

Your browser opens the dashboard. The terminal shows the same link; it holds a fresh secret token on each start, so
only you can open it. Keep the terminal open while you use the dashboard; **Ctrl+C** stops it.

Options: `--port 8800` for another port (the default is 8765), `--no-browser` to only print the link.

## First run

1. **⚙ Setup** opens by itself. Enter your full legal name, your email and where you live (that decides which law
   your letters cite). The rest is optional. Letters only ever carry what you enter here.
   *Tip from the original project: a separate email address just for this keeps the brokers' mail out of your real
   inbox.*
2. **⟳ Broker list** downloads the list of data brokers (do it again now and then; new ones register every week).
3. **☰ Brokers** shows who is on it. Skip any you do not want written to.
4. **✉ Write letters** writes the first batch (20 by default). Nothing is sent yet: they show up grey.
5. Send them:
   - **➤ Send** sends through your own mailbox, with your app password, or
   - **Send page ↗** gives one button per letter to send it from your own mail program. Then open each request and
     click **I sent the letter myself**, so its deadline starts.
6. **☐ Forms** lists brokers that only take a web form; **Forms page ↗** has your details ready to copy.

## Everyday use

- **⇣ Fetch inbox** reads new replies from your mailbox and **holds** them under *Replies to review*. Click one:
  - **✔ Accept** if the tool read it right. It then does what the preview showed.
  - **✎ It misread** if not. Select the words in their reply that say what it means, pick the meaning, click
    **Teach & accept**: the first click shows the result, the second does it. Leave the words empty and the button
    becomes **Accept as "…"**: just this reply is read that way and nothing is taught. Use it when one of your
    earlier rules matches the reply first.
  - **↔ Other request** if it is about a different request of yours. **✖ Dismiss** if it is not about your request.
- **✎ Paste reply** for a reply you got some other way: it is held for review the same way.
- Work down the 🟠 and 🔴 requests. Each request shows the buttons that fit it: send what waits, open or check their
  form, carry on without handing over ID, record what you sent yourself.
- **⏰ Chase** after the deadlines: reminders for late brokers, and where to complain about the ones that refused.
- Got a request wrong? Open it, **↺ Recategorize**, say what their reply really meant, preview, apply.
- **↻ Routine** does the whole round at once: refreshes the list, writes the next letters and the reminders, and fetches
  the inbox (held, as above).

Buttons that change something important ask once in place: click, read the question on the button, click again.

> **Replies are only held when you fetch them in the dashboard.** The original tool's own `inbox` command, or a
> scheduled `auto --inbox`, still acts on replies straight away. If you schedule `auto` (see the
> [original README](https://github.com/gary23w/f-ck_data_brokers#put-it-on-a-schedule)), leave out `--inbox` and fetch
> replies here.

## Updating

```sh
cd f-ck_data_brokers
git pull                                       # the original tool
git -C f-ck_data_brokers-dashboard pull        # the dashboard
python3 f-ck_data_brokers-dashboard/dashboard.py --check
```

Restart the dashboard after updating. If the page ever says *"The dashboard server is older than this page"*, stop it
with Ctrl+C and start it again.

## How it works

Every button calls the original tool's own programming interface (`mcp_server.call_tool`, the one its AI integration
uses), under the tool's own lock, so a scheduled `auto` run and the dashboard never save over each other.

Four things are the dashboard's own, because the original has no such step:

| | |
|---|---|
| **Hold** | While the inbox is read, each reply is only classified and queued in `tui-pending.jsonl`. The queue is written to disk before the tool marks the mail as read, so nothing is lost. |
| **Preview** | The tool's real reply reader runs on a copy of your state that is never saved, with draft files and form fetching switched off. What you see is what accepting does. |
| **History** | The text of each reply, in `tui-replies.jsonl`. The tool itself keeps only what kind of reply it was. |
| **Recategorize** | The one place the dashboard writes your state itself, because the tool has no undo. Unsent mail for the request is set aside with the tool's own function, the request goes back to waiting on them, and the tool's reply reader acts on the reply as you say. It saves through the tool's own save, which keeps a `.bak` copy of the state before. |

## Your data

Everything stays on your computer, where the original tool keeps it: the folder `.fuck_data_brokers` in your home
directory (or wherever `FDB_HOME` points). The dashboard adds two files there, readable by you only:

- `tui-pending.jsonl`: replies waiting for your review
- `tui-replies.jsonl`: the text of replies, for the request history

To remove the dashboard, delete its folder. Your letters and state belong to the original tool and stay.

## Security

The dashboard is a small web server on your computer that handles personal data. So:

- It only listens on `127.0.0.1`, this computer, and each start needs a new random token (in the link it opens).
- It refuses requests made out to any other host name, which blocks DNS rebinding, and every change needs a header
  other web pages cannot send. Its cookie is `HttpOnly` and `SameSite=Strict`.
- A strict Content Security Policy: only its own script and style, nothing from elsewhere, no framing.
- Everything a broker wrote is shown as plain text, never as HTML.
- The original tool's send and forms pages are served sandboxed: their scripts run in an origin of their own.
- Your mailbox app password is used for that one action and never saved.
- Only a fixed list of the tool's functions can be called from the page.

Found a security problem? Please open an issue here, without details that could be used against people, and it will be
taken up privately.

## Troubleshooting

| You see | Do this |
|---|---|
| `f*ck_data_brokers not found` | The dashboard folder must be *inside* the original tool's folder (see step 2), or set `FDB_UPSTREAM=/path/to/f-ck_data_brokers`, or install the tool with pip. |
| `The dashboard needs Flask` | Step 3. |
| `Address already in use` | Another program uses the port: start with `--port 8800`. |
| `403 Forbidden` in the browser | Open the full link the terminal printed: it carries the token. After a restart the old link no longer works. |
| *"The dashboard server is older than this page"* | Stop it (Ctrl+C) and start it again. |
| `PROBLEM` from `--check` | The original tool changed. Please [open an issue](https://github.com/IominimoI/f-ck_data_brokers-dashboard/issues) with the output. |
| *"Your mailbox said no"* | Fetching or sending needs an app password, and IMAP switched on in your email settings. |

Problems with the letters, laws, broker list or how replies are read belong to the
[original project](https://github.com/gary23w/f-ck_data_brokers/issues). Problems with the dashboard belong
[here](https://github.com/IominimoI/f-ck_data_brokers-dashboard/issues).

## Limits

- **➤ Send** sends everything that waits; the tool has no per-email send. For one at a time, use the send page.
- Mail from an address that is not the broker's own, or without your request's reference, shows only its subject and
  the tool's note: the tool does not pass the text on.
- Letters asking a platform to delete everything, account included, can only be written with the tool's own command
  line: `python3 fuck_data_brokers.py letters --match NAME --everything`.
- Some setups have not been tried yet: see [What you need](#what-you-need).

## Credits and license

- **[f\*ck_data_brokers](https://github.com/gary23w/f-ck_data_brokers)** by [gary23w](https://github.com/gary23w)
  and the fuck_data_brokers contributors, under the MIT License. Everything this dashboard does, it does through that
  project. None of its code is copied here: you install it yourself (step 1).
- This dashboard: MIT License, see [LICENSE](LICENSE).
