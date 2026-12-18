#!/usr/bin/env python3
"""f-ck_data_brokers-dashboard: a local web dashboard for f*ck_data_brokers (https://github.com/gary23w/f-ck_data_brokers,
by gary23w and contributors, MIT). Unofficial companion: it runs that tool's own code and changes none of it.
Run from inside a checkout of it: python3 <this folder>/dashboard.py [--port N] [--no-browser] [--check]
Elsewhere: FDB_UPSTREAM=/path/to/f-ck_data_brokers python3 dashboard.py

Every action goes through upstream's own MCP layer (mcp_server.call_tool), so the script does the work exactly as it
would for its CLI or an AI. Three things are ours, because upstream has no such step:
  hold     fetching the inbox only classifies replies and queues them for review; upstream acts on nothing yet
  preview  upstream's real read_reply run on an unsaved copy of the state: exactly what accepting would do
  history  the text of each reply (upstream keeps only "Reply: kind.")
Only reachable from this machine: bound to 127.0.0.1, a per-run token, a Host check and a header on every change.
"""

import contextlib
import copy
import hmac
import json
import os
import re
import secrets
import sys
import time
import uuid
import webbrowser
from pathlib import Path

try:
    from flask import Flask, abort, jsonify, redirect, request, send_from_directory
    from werkzeug.exceptions import HTTPException
except ImportError:
    sys.exit(
        "The dashboard needs Flask:  sudo apt install python3-flask   (or: pip install --user flask)"
    )

REPO = Path(
    os.environ.get("FDB_UPSTREAM") or Path(__file__).resolve().parent.parent
)  # a clone or download of f-ck_data_brokers
if (REPO / "src" / "fuck_data_brokers").is_dir():
    sys.path.insert(0, str(REPO / "src"))
else:  # or installed with "pip install fuck-data-brokers"
    try:
        import fuck_data_brokers  # noqa: F401
    except ImportError:
        sys.exit(
            f"f*ck_data_brokers not found: not in {REPO}, and not installed with pip. Put this folder inside a clone or "
            "download of https://github.com/gary23w/f-ck_data_brokers, set FDB_UPSTREAM to one, or: pip install fuck-data-brokers"
        )
from fuck_data_brokers import (
    addresses,
    clock,
    errors,
    formcheck,
    laws,
    mcp_server,
    outbound,
    records,
    replies,
    storage,
    tracker,
)  # noqa: E402

HOME = storage.home()
PENDING = (
    HOME / "tui-pending.jsonl"
)  # held replies; the only copy once the inbox marked them read (same format as the TUIs)
HISTORY = HOME / "tui-replies.jsonl"  # every reply's text, as read
TOKEN = secrets.token_urlsafe(32)
WEB = Path(__file__).resolve().parent / "dashboard"
app = Flask(__name__, static_folder=None)


# --- our two files ----------------------------------------------------------------------------------------------------


def read_lines(path):
    try:
        return [
            json.loads(line)
            for line in path.read_text(encoding="utf-8").splitlines()
            if line.strip()
        ]
    except FileNotFoundError:
        return []


def append_line(path, entry, sync=False):
    with os.fdopen(
        os.open(path, os.O_WRONLY | os.O_CREAT | os.O_APPEND, 0o600),
        "a",
        encoding="utf-8",
    ) as f:
        f.write(json.dumps(entry) + "\n")
        if sync:  # the inbox marks mail read when upstream saves, after this: the queue must be on disk first
            f.flush()
            os.fsync(f.fileno())


def write_pending(items):
    tmp = PENDING.with_suffix(".tmp")
    with os.fdopen(
        os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600),
        "w",
        encoding="utf-8",
    ) as f:
        f.write("".join(json.dumps(i) + "\n" for i in items))
        f.flush()
        os.fsync(f.fileno())
    os.replace(tmp, PENDING)


def held(item_id):
    item = next((p for p in read_lines(PENDING) if p["id"] == item_id), None)
    if not item:
        raise errors.Oops("That reply is no longer waiting for review.")
    return item


def drop(item, history_kind=None):
    write_pending([p for p in read_lines(PENDING) if p["id"] != item["id"]])
    if history_kind:
        append_line(
            HISTORY,
            {
                "at": item["at"],
                "ref": item["ref"],
                "broker": item["broker"],
                "kind": history_kind,
                "text": item["text"],
            },
        )


def now_text():
    return time.strftime("%Y-%m-%d %H:%M")


# --- hold and preview -------------------------------------------------------------------------------------------------


@contextlib.contextmanager
def patched(*swaps):
    """(module, name, value) swaps for the length of one call. The server handles one request at a time."""
    old = [(m, n, getattr(m, n)) for m, n, _ in swaps]
    try:
        for m, n, v in swaps:
            setattr(m, n, v)
        yield
    finally:
        for m, n, v in old:
            setattr(m, n, v)


def reads_as(state, ref, text, learned=None):
    request_ = state["requests"][ref]
    return replies.classify(
        replies.without_our_words(text, replies.our_letters(state, request_)),
        state.get("learned", ()) if learned is None else learned,
    )


def hold_reply(state, ref, text):
    """Stands in for read_reply while the inbox runs: classify, queue, change nothing."""
    ref = str(ref or "").strip() or replies.find_ref(state, text)
    request_ = state["requests"].get(ref)
    if not str(text).strip() or not request_ or request_["state"] == "draft":
        return READ_REPLY(
            state, ref, text
        )  # upstream refuses these before acting; let it say why
    name, kind = (
        state["brokers"][request_["broker"]]["name"],
        reads_as(state, ref, text),
    )
    append_line(
        PENDING,
        {
            "id": uuid.uuid4().hex[:12],
            "at": now_text(),
            "ref": ref,
            "broker": name,
            "kind": kind,
            "text": str(text),
        },
        sync=True,
    )
    return {
        "ref": ref,
        "broker": name,
        "kind": "held",
        "answer": None,
        "meaning": 'Held for review (reads as "' + kind + '"). Nothing changed yet.',
    }


READ_REPLY, INBOX = replies.read_reply, mcp_server.inbound.inbox


def inbox_noting_strays(*a, **k):
    """Mail the inbox sets aside (not from the broker's address, or no reference) never reaches read_reply: keep its note."""
    out = INBOX(*a, **k)
    for r in out:
        if isinstance(r, dict) and r.get("kind") in ("stranger", "unconfirmed"):
            append_line(
                HISTORY,
                {
                    "at": now_text(),
                    "ref": r.get("ref"),
                    "broker": r.get("broker"),
                    "kind": r.get("kind"),
                    "text": (
                        "Subject: " + str(r["subject"]) + "\n\n"
                        if r.get("subject")
                        else ""
                    )
                    + str(r.get("meaning", "")),
                },
            )
    return out


def with_rule(learned, rule):
    """Your rules as teach would leave them: the same phrase replaced, the new rule last among yours."""
    return [r for r in learned if r[1] != rule[1]] + [rule]


def rollback(state, ref):
    """Undo what earlier replies did to a request, as far as can be undone: mail not sent yet is set aside (upstream's
    clear_mail, which also drops the unsent answers and the final-notice clock), and the request is back to waiting on
    them. Sent date and deadline stay; answers that went out stay recorded, because they did go out."""
    r = state["requests"][ref]
    if r["state"] == "draft":
        raise errors.Oops(
            "That letter has not been sent yet: there is no reply to recategorize."
        )
    records.clear_mail(state, lambda m: m["ref"] == ref, sent=False)
    r["state"] = (
        "acknowledged"
        if any("Reply: received." in line for line in r.get("log", []))
        else "sent"
    )


def forced(kind):
    """read_reply reads the reply as KIND, whatever the rules say; for this one call."""
    return (
        patched((replies, "classify", lambda *a, **k: kind))
        if kind
        else contextlib.nullcontext()
    )


def preview(item, rule=None, force=None, redo=False):
    """What accepting would do, from upstream's own read_reply on a copy that is never saved, drafts and form fetching off.
    force: read it as that kind. redo: roll the request back first, as recategorizing does."""
    state = storage.load()
    if item["ref"] not in state["requests"]:
        return {"error": "No request " + item["ref"] + "."}
    if rule:
        state["learned"] = with_rule(state.get("learned", []), rule)
    ref, words = item["ref"], tracker.STATE_WORDS
    before = copy.deepcopy(state["requests"][ref])
    broker = state["brokers"][before["broker"]]
    email, waiting = (
        broker.get("email"),
        [m["label"] for m in state.get("mail", []) if m["ref"] == ref],
    )

    def no_save(*a, **k):
        raise RuntimeError("the preview tried to save")

    try:
        with patched(
            (storage, "save", no_save),
            (outbound, "write_draft", lambda *a, **k: ""),
            (formcheck, "request_form", lambda *a, **k: None),
            (formcheck, "form_link", lambda *a, **k: ""),
        ), forced(force):
            if redo:
                rollback(state, ref)
            result = READ_REPLY(state, ref, item["text"])
    except errors.Oops as e:
        return {"error": str(e)}
    after, left, answer = (
        state["requests"][ref],
        [m["label"] for m in state.get("mail", []) if m["ref"] == ref],
        result.get("answer"),
    )
    return {
        "kind": result["kind"],
        "meaning": result["meaning"],
        "before": words.get(before["state"], before["state"]),
        "after": words.get(after["state"], after["state"]),
        "answer": answer
        and {k: answer.get(k) for k in ("to", "subject", "body", "kind")},
        "set_aside": [l for l in waiting if l not in left],
        "new_email": broker.get("email") if broker.get("email") != email else None,
    }


def rule_check(item, rule):
    """Before teaching: does the rule make this reply read as meant, what beats it if not, which other held replies it changes."""
    state = storage.load()
    learned = state.get("learned", [])
    got = reads_as(state, item["ref"], item["text"], with_rule(learned, rule))
    seen = re.sub(
        replies.NOT_NEEDED,
        " ",
        " ".join(
            str(
                replies.without_our_words(
                    item["text"],
                    replies.our_letters(state, state["requests"][item["ref"]]),
                )
            )
            .lower()
            .split()
        ),
    )
    winner = (
        next((r for r in learned if r[1] != rule[1] and r[1] in seen), None)
        if got != rule[0]
        else None
    )
    others = []
    for p in read_lines(PENDING):
        if p["id"] != item["id"] and p["ref"] in state["requests"]:
            old, new = (
                reads_as(state, p["ref"], p["text"]),
                reads_as(state, p["ref"], p["text"], with_rule(learned, rule)),
            )
            if old != new:
                others.append(
                    {"broker": p["broker"], "ref": p["ref"], "old": old, "new": new}
                )
    return {
        "reads_as": got,
        "works": got == rule[0],
        "beaten_by": winner,
        "phrase_found": rule[1] in seen,
        "others": others,
    }


# --- what each request needs ------------------------------------------------------------------------------------------

LIVE = ("sent", "acknowledged", "answered")


def last_reply(r):
    kinds = [
        line.split("Reply: ", 1)[1].rstrip(".")
        for line in r.get("log", [])
        if "Reply: " in line
    ]
    return kinds[-1] if kinds else ""


def needs(r, held_refs, waiting_refs, now):
    """(colour, what to do): red = problem, amber = needs you, blue = waiting on them, green = finished, grey = not sent."""
    s = r["state"]
    if r["ref"] in held_refs:
        return "amber", "Reply to review"
    if s == "draft":
        return (
            ("amber", "Their reply re-addressed the letter: send it")
            if last_reply(r)
            else ("grey", "Written, not sent")
        )
    if r["ref"] in waiting_refs:
        return "amber", "Send what waits (answer, notice or reminder)"
    if s == "id_wall":
        return "red", "Their only form demands ID"
    if s == "refused":
        return "red", "Refused twice: complain to the regulator"
    if s == "bounced":
        return "red", "Address is dead: find a privacy email or form"
    if s == "form":
        return "amber", "Fill in their web form"
    if s == "form_blocked":
        return "red", "On hold: find another way to reach them"
    if s == "form_followup":
        return "amber", "Send the form follow-up"
    if last_reply(r) == "unclear":
        return "amber", "Unclear reply: teach it"
    live = tracker.waiting_for_reply(r)  # also a letter's "suppressed"; a form's counts as settled
    if live and r.get("due_at") and r["due_at"] < now:
        return "red", "Past the deadline: chase"
    if live:
        return "blue", tracker.STATE_WORDS.get(s, s)
    if s in ("done", "no_record", "suppressed"):
        return "green", tracker.STATE_WORDS.get(s, s)
    return "grey", tracker.STATE_WORDS.get(s, s)


def day(ts):
    return time.strftime("%Y-%m-%d", time.localtime(ts)) if ts else ""


def safe_url(url):
    return url if re.match(r"https?://", str(url or ""), re.I) else ""


# --- web --------------------------------------------------------------------------------------------------------------


@app.before_request
def guard():
    port = app.config["PORT"]
    if request.host not in (
        f"127.0.0.1:{port}",
        f"localhost:{port}",
    ):  # DNS rebinding: a page on another name pointing here
        abort(403)
    if request.path == "/" and hmac.compare_digest(request.args.get("t", ""), TOKEN):
        r = redirect("/")
        r.set_cookie("fdb", TOKEN, httponly=True, samesite="Strict")
        return r
    if not hmac.compare_digest(request.cookies.get("fdb", ""), TOKEN):
        abort(403)
    if request.method == "POST" and not hmac.compare_digest(
        request.headers.get("X-FDB", ""), TOKEN[:16]
    ):
        abort(403)


@app.after_request
def headers(r):
    r.headers.setdefault(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; "
        "frame-ancestors 'none'; form-action 'none'; base-uri 'none'",
    )
    r.headers["X-Content-Type-Options"] = "nosniff"
    r.headers["Referrer-Policy"] = "no-referrer"
    r.headers["Cache-Control"] = "no-store"
    return r


@app.errorhandler(errors.Oops)
def oops(e):
    return jsonify(error=str(e)), 400


@app.errorhandler(Exception)
def crash(e):
    if isinstance(e, HTTPException):
        return e
    return jsonify(
        error=f"{type(e).__name__}: {e} (run: python3 local/dashboard.py --check)"
    ), 500


@app.route("/")
def index():
    return (
        (WEB / "index.html").read_text(encoding="utf-8").replace("{{csrf}}", TOKEN[:16])
    )


@app.route("/static/<name>")
def static_file(name):
    return send_from_directory(WEB, name)


@app.route("/page/<name>")
def upstream_page(name):
    """Upstream's send / forms page. Sandboxed: its inline script runs in an origin of its own, never with our cookie."""
    if name not in ("send", "forms"):
        abort(404)
    page = HOME / "outbox" / (name + ".html")
    if not page.exists():
        return "Not written yet: " + (
            "write letters" if name == "send" else "open the forms"
        ) + " first.", 404
    r = app.response_class(page.read_text(encoding="utf-8"), mimetype="text/html")
    r.headers["Content-Security-Policy"] = (
        "sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'"
    )
    return r


@app.get("/api/overview")
def overview():
    state, pending = storage.load(), read_lines(PENDING)
    held_refs = {p["ref"] for p in pending}
    waiting_refs = {m["ref"] for m in state.get("mail", [])}
    now, rows = clock.now(), []
    for r in state["requests"].values():
        colour, todo = needs(r, held_refs, waiting_refs, now)
        rows.append(
            {
                "ref": r["ref"],
                "broker": state["brokers"]
                .get(r["broker"], {})
                .get("name", r["broker"]),
                "colour": colour,
                "todo": todo,
                "state": tracker.STATE_WORDS.get(r["state"], r["state"]),
                "sent": day(r.get("sent_at")),
                "due": day(r.get("due_at")),
                "last": last_reply(r),
            }
        )
    order = {"red": 1, "amber": 0, "blue": 2, "grey": 3, "green": 4}
    rows.sort(key=lambda x: (order[x["colour"]], x["broker"].lower()))
    for p in pending:
        if p["ref"] in state["requests"]:
            p["kind"] = reads_as(
                state, p["ref"], p["text"]
            )  # live: rules taught since count
    return jsonify(
        you=(state.get("profile") or {}).get("name", ""),
        brokers=len(state["brokers"]),
        requests=rows,
        pending=[
            {k: p[k] for k in ("id", "at", "ref", "broker", "kind")}
            | {"start": " ".join(p["text"].split())[:90]}
            for p in pending
        ],
        kinds={k: v for k, v in replies.MEANING.items() if k != "unclear"},
        inbox_password=not os.environ.get("FDB_SMTP_PASS"),
    )


@app.get("/api/request/<ref>")
def detail(ref):
    state = storage.load()
    r = state["requests"].get(ref) or abort(404)
    b = state["brokers"].get(r["broker"], {})
    pending = [p for p in read_lines(PENDING) if p["ref"] == ref]
    colour, todo = needs(
        r,
        {p["ref"] for p in pending},
        {m["ref"] for m in state.get("mail", [])},
        clock.now(),
    )
    return jsonify(
        ref=ref,
        broker=b.get("name", r["broker"]),
        email=b.get("email", ""),
        website=safe_url(
            b.get("website", "")
            if "://" in b.get("website", "")
            else "https://" + b["website"]
            if b.get("website")
            else ""
        ),
        form=safe_url(r.get("form_url") or addresses.form_url(b)),
        state=tracker.STATE_WORDS.get(r["state"], r["state"]),
        raw_state=r["state"],
        colour=colour,
        todo=todo,
        law=r.get("law", ""),
        via=r.get("via") or ("email" if b.get("email") else "form"),
        sent=day(r.get("sent_at")),
        due=day(r.get("due_at")),
        answers=r.get("answers", []),
        log=r.get("log", []),
        mail=[
            {k: m.get(k, "") for k in ("label", "subject", "body")}
            for m in state.get("mail", [])
            if m["ref"] == ref
        ],
        kept=[e for e in read_lines(HISTORY) if e.get("ref") == ref][::-1],
        held=[p["id"] for p in pending],
        letter={"subject": r.get("subject", ""), "body": r.get("body", "")},
    )


@app.get("/api/held/<item_id>")
def held_item(item_id):
    item = held(item_id)
    return jsonify(item=item, preview=preview(item))


def held_rule():
    """[kind, phrase] from the teach dialog. An empty phrase means: read it as kind this once, teach nothing
    (the way out when an earlier rule of yours matches first)."""
    body = request.get_json(force=True)
    rule = [
        str(body.get("kind", "")),
        " ".join(str(body.get("phrase", "")).lower().split()),
    ]
    if rule[0] not in replies.MEANING or rule[0] == "unclear":
        raise errors.Oops("Pick what the reply means.")
    if rule[1] and (not 2 <= len(rule[1].split()) <= 12 or re.search(r"[\d@/]", rule[1])):
        raise errors.Oops("Give 2 to 12 words, without numbers, @ or /. Or leave them empty.")
    return rule


@app.post("/api/held/<item_id>/check")
def held_check(item_id):
    """The teach dialog: before anything is taught, how the rule reads this reply and what accepting would then do."""
    item, rule = held(item_id), held_rule()
    if not rule[1]:
        return jsonify(check=None, preview=preview(item, force=rule[0]))
    check = rule_check(item, rule)
    return jsonify(check=check, preview=preview(item, rule) if check["works"] else None)


def accept(item, force=None):
    with forced(force):
        out = mcp_server.call_tool(
            "fdb_read_reply", {"ref": item["ref"], "text": item["text"]}
        )
    drop(item)
    append_line(
        HISTORY,
        {
            "at": item["at"],
            "ref": item["ref"],
            "broker": item["broker"],
            "kind": out.get("kind"),
            "text": item["text"],
        },
    )
    return out


@app.post("/api/held/<item_id>/accept")
def held_accept(item_id):
    return jsonify(result=accept(held(item_id)))


@app.post("/api/held/<item_id>/teach")
def held_teach(item_id):
    item, rule = held(item_id), held_rule()
    if not rule[1]:
        return jsonify(taught=None, result=accept(item, force=rule[0]))
    if not rule_check(item, rule)["works"]:
        raise errors.Oops(
            'With that rule the reply still does not read as "'
            + rule[0]
            + '". Nothing was taught.'
        )
    taught = mcp_server.call_tool("fdb_teach", {"kind": rule[0], "phrase": rule[1]})
    return jsonify(taught=taught, result=accept(item))


@app.post("/api/held/<item_id>/dismiss")
def held_dismiss(item_id):
    drop(held(item_id), "dismissed")
    return jsonify(ok=True)


@app.post("/api/held/<item_id>/move")
def held_move(item_id):
    item, ref = (
        held(item_id),
        str(request.get_json(force=True).get("ref", "")).strip().lower(),
    )
    state = storage.load()
    if state["requests"].get(ref, {}).get("state", "draft") == "draft":
        raise errors.Oops("No sent request " + ref + ".")
    item.update(
        ref=ref, broker=state["brokers"][state["requests"][ref]["broker"]]["name"]
    )
    write_pending([item if p["id"] == item["id"] else p for p in read_lines(PENDING)])
    return jsonify(ok=True)


NO_TEXT = "(No reply text given: category set by hand in the dashboard.)"


def recategorize_job(ref):
    body = request.get_json(force=True)
    kind, text = str(body.get("kind", "")), str(body.get("text", "")).strip() or NO_TEXT
    if kind not in replies.MEANING or kind == "unclear":
        raise errors.Oops("Pick what the reply really means.")
    phrase = " ".join(str(body.get("phrase", "")).lower().split())
    if phrase and (not 2 <= len(phrase.split()) <= 12 or re.search(r"[\d@/]", phrase)):
        raise errors.Oops(
            "Words to teach: 2 to 12, without numbers, @ or /. Or leave them empty."
        )
    return kind, text, phrase, {"id": None, "ref": ref, "text": text}


@app.post("/api/request/<ref>/recategorize/preview")
def recategorize_preview(ref):
    kind, text, phrase, item = recategorize_job(ref)
    return jsonify(
        preview=preview(item, force=kind, redo=True),
        check=rule_check(item, [kind, phrase]) if phrase and text != NO_TEXT else None,
    )


@app.post("/api/request/<ref>/recategorize")
def recategorize(ref):
    """Roll the request back and let upstream's read_reply act on the reply as the kind you say. Writes the state
    itself (upstream has no undo), under upstream's lock and through its save, which keeps the .bak copy."""
    kind, text, phrase, item = recategorize_job(ref)
    if phrase and not rule_check(item, [kind, phrase])["works"]:
        raise errors.Oops(
            'With those words the reply would still not read as "'
            + kind
            + '". Nothing was changed.'
        )
    with storage.one_at_a_time():
        state = storage.load()
        r = state["requests"].get(ref) or abort(404)
        was = r["state"]
        rollback(state, ref)
        with forced(kind):
            result = READ_REPLY(state, ref, text)
        records.log(
            r,
            "Recategorized by you: "
            + kind
            + " (was "
            + tracker.STATE_WORDS.get(was, was)
            + ").",
        )
        storage.save(state)
    append_line(
        HISTORY,
        {
            "at": now_text(),
            "ref": ref,
            "broker": result["broker"],
            "kind": kind,
            "text": text,
        },
    )
    taught = (
        mcp_server.call_tool("fdb_teach", {"kind": kind, "phrase": phrase})
        if phrase
        else None
    )
    return jsonify(result=result, taught=taught)


def rule_problems(learned):
    """Your rules are checked in order and the first match wins: flag the ones that can never win, or fight each other."""

    def norm(p):
        return p.strip(" .,;:!?")

    out = []
    for i, (kind, phrase) in enumerate(learned):
        notes = []
        for j, (k2, p2) in enumerate(learned):
            if i == j or k2 == kind:
                continue
            if norm(p2) == norm(phrase):
                notes.append(
                    f"same words as your {k2} rule"
                    + (", which wins" if j < i else "; this one wins")
                )
            elif j < i and p2 in phrase:
                notes.append(f'never wins: your earlier {k2} rule "{p2}" matches first')
        out.append({"kind": kind, "phrase": phrase, "problems": notes})
    return out


@app.get("/api/rules")
def rules():
    state = storage.load()
    return jsonify(
        rules=rule_problems(state.get("learned", [])),
        bundled=len(replies.LEARNED),
        share=replies.share(state),
    )


@app.get("/api/profile")
def profile():
    """Your details as setup saved them (shown back to you on this machine only), and the places the tool knows."""
    return jsonify(
        profile=storage.load().get("profile") or {},
        places={k: v[0] for k, v in laws.PLACES.items()},
    )


@app.post("/api/rules/reteach")
def reteach():
    """Upstream replaces a rule with the same words, so teaching them again with another kind corrects it."""
    body = request.get_json(force=True)
    return jsonify(
        result=mcp_server.call_tool(
            "fdb_teach",
            {"kind": str(body.get("kind", "")), "phrase": str(body.get("phrase", ""))},
        )
    )


@app.post("/api/paste")
def paste():
    """A reply you got some other way: held like an inbox one, then reviewed."""
    body = request.get_json(force=True)
    text, state = str(body.get("text", "")), storage.load()
    if not text.strip():
        raise errors.Oops("Paste what the broker wrote.")
    ref = str(body.get("ref", "")).strip().lower() or replies.find_ref(state, text)
    r = state["requests"].get(ref)
    if not r or r["state"] == "draft":
        raise errors.Oops(
            "Which request is it about? Give its req-… reference."
            if not ref
            else "No sent request " + ref + "."
        )
    item = {
        "id": uuid.uuid4().hex[:12],
        "at": now_text(),
        "ref": ref,
        "broker": state["brokers"][r["broker"]]["name"],
        "kind": reads_as(state, ref, text),
        "text": text,
    }
    append_line(PENDING, item, sync=True)
    return jsonify(id=item["id"])


# Upstream tools the buttons may call, and the arguments each may pass. Inbox and routine go through /api/inbox (held).
TOOLS = {
    "fdb_write_letters": ("limit", "match"),
    "fdb_send": ("limit",),
    "fdb_mark_sent": ("refs",),
    "fdb_chase": (),
    "fdb_import_brokers": (),
    "fdb_forms": ("limit", "match"),
    "fdb_check_form": ("ref", "url"),
    "fdb_form_demands_id": ("ref",),
    "fdb_skip_brokers": ("text", "undo"),
    "fdb_more": (),
    "fdb_setup": ("name", "email", "email2", "city", "region", "country", "place"),
    "fdb_add_broker": ("name", "email", "website"),
    "fdb_find_brokers": ("text",),
    "fdb_apps": ("text",),
}


@contextlib.contextmanager
def app_password(password):
    """FDB_SMTP_PASS for this one call only, as upstream reads it; never saved, put back as it was after."""
    before = os.environ.get("FDB_SMTP_PASS")
    if password:
        os.environ["FDB_SMTP_PASS"] = password
    try:
        yield
    finally:
        if password:
            os.environ.pop("FDB_SMTP_PASS") if before is None else os.environ.update(
                FDB_SMTP_PASS=before
            )


@app.post("/api/tool/<name>")
def tool(name):
    if name not in TOOLS:
        abort(404)
    body = request.get_json(force=True)
    args = {k: str(body[k]) for k in TOOLS[name] if str(body.get(k, "")).strip()}
    with app_password(str(body.get("password", ""))):
        return jsonify(result=mcp_server.call_tool(name, args))


@app.post("/api/inbox")
def inbox():
    """Read new replies (optionally after the routine) and hold every one of them for review."""
    body = request.get_json(force=True)
    with app_password(str(body.get("password", ""))), patched(
        (replies, "read_reply", hold_reply),
        (mcp_server.inbound, "inbox", inbox_noting_strays),
    ):
        if body.get("routine"):
            return jsonify(
                result=mcp_server.call_tool(
                    "fdb_routine",
                    {"limit": str(body.get("limit") or 20), "read_inbox": "yes"},
                )
            )
        return jsonify(result=mcp_server.call_tool("fdb_check_inbox", {}))


def self_check():
    """The upstream pieces this relies on. Run after pulling upstream: python3 local/dashboard.py --check"""
    need = {
        mcp_server: ("call_tool", "inbound"),
        replies: (
            "read_reply",
            "classify",
            "LEARNED",
            "share",
            "without_our_words",
            "our_letters",
            "find_ref",
            "NOT_NEEDED",
            "MEANING",
        ),
        storage: ("load", "save", "home", "one_at_a_time"),
        laws: ("PLACES",),
        records: ("clear_mail", "log"),
        outbound: ("write_draft",),
        formcheck: ("request_form", "form_link"),
        tracker: ("STATE_WORDS", "waiting_for_reply"),
        addresses: ("form_url",),
        clock: ("now",),
    }
    missing = [
        f"{m.__name__.rsplit('.', 1)[-1]}.{a}"
        for m, attrs in need.items()
        for a in attrs
        if not hasattr(m, a)
    ]
    tools = {t[0] for t in mcp_server.TOOLS}
    gone = sorted(set(TOOLS) - tools) + [
        t
        for t in ("fdb_read_reply", "fdb_teach", "fdb_check_inbox", "fdb_routine")
        if t not in tools
    ]
    states = {
        "draft",
        "form",
        "id_wall",
        "refused",
        "bounced",
        "done",
        "no_record",
        "form_blocked",
        "form_followup",
        "suppressed",
        *LIVE,
    } ^ (set(tracker.STATE_WORDS) - {"answer_waiting"})
    for what, bad in (
        ("upstream internals gone", missing),
        ("MCP tools gone", gone),
        ("request states changed (colours need updating)", sorted(states)),
    ):
        print(
            ("PROBLEM  " if bad else "ok       ")
            + what
            + (": " + ", ".join(bad) if bad else "")
        )
    assert needs(
        {"ref": "x", "state": "sent", "due_at": 1, "log": []}, set(), set(), 2
    ) == ("red", "Past the deadline: chase")
    assert (
        needs(
            {"ref": "x", "state": "sent", "due_at": 9, "log": ["d  Reply: unclear."]},
            set(),
            set(),
            2,
        )[0]
        == "amber"
    )
    assert (
        needs({"ref": "x", "state": "refused", "log": []}, set(), {"x"}, 2)[0]
        == "amber"
    )  # final notice still to send
    probs = rule_problems(
        [
            ["done", "no record of you"],
            ["no_record", "no record of you."],
            ["received", "thanks"],
            ["done", "thanks for waiting"],
        ]
    )
    assert probs[1]["problems"] and probs[3]["problems"] and not probs[2]["problems"], (
        probs
    )
    return not (missing or gone or states)


def main():
    if "--check" in sys.argv:
        sys.exit(0 if self_check() else 1)
    port = int(sys.argv[sys.argv.index("--port") + 1]) if "--port" in sys.argv else 8765
    app.config["PORT"] = port
    url = f"http://127.0.0.1:{port}/?t={TOKEN}"
    print(
        f"Dashboard: {url}\n(only this machine can reach it; the link works until you stop this with Ctrl+C)"
    )
    if "--no-browser" not in sys.argv:
        webbrowser.open(url)
    app.run(host="127.0.0.1", port=port, threaded=False, debug=False)


if __name__ == "__main__":
    main()
