#!/usr/bin/env python3
"""Replays the iPhone Shortcut's regular expressions with ICU.

Apple's Shortcuts runs regular expressions with ICU (through NSRegularExpression),
while the simulator runs them with JavaScript. This checks that every pattern the
Shortcut can use loads in ICU, and that ICU gives the same answer as JavaScript
for every match and replace the tests ran.

Usage:
  node tests/shortcut-test.js --log /tmp/regex-log.json
  python3 tests/icu-check.py /tmp/regex-log.json

Needs only the ICU library that Linux and macOS already have; no installs.
"""
import ctypes
import ctypes.util
import json
import sys

CASE_INSENSITIVE = 2
BUFFER_OVERFLOW = 15


def load_icu():
    # macOS: Apple's own ICU (the one Shortcuts uses). Linux: the system ICU.
    names = ["icucore", "icui18n"]
    for name in names:
        path = ctypes.util.find_library(name)
        if not path:
            continue
        lib = ctypes.CDLL(path)
        for suffix in [""] + ["_%d" % v for v in range(90, 49, -1)]:
            if hasattr(lib, "uregex_open" + suffix):
                return lib, suffix
    sys.exit("Couldn't find the ICU library.")


LIB, SUFFIX = load_icu()


def fn(name, restype, *argtypes):
    f = getattr(LIB, name + SUFFIX)
    f.restype = restype
    f.argtypes = argtypes
    return f


P = ctypes.c_void_p
I32 = ctypes.c_int32
ERR = ctypes.POINTER(ctypes.c_int)
U16 = ctypes.POINTER(ctypes.c_uint16)
uregex_open = fn("uregex_open", P, U16, I32, ctypes.c_uint32, P, ERR)
uregex_close = fn("uregex_close", None, P)
uregex_setText = fn("uregex_setText", None, P, U16, I32, ERR)
uregex_findNext = fn("uregex_findNext", ctypes.c_int8, P, ERR)
uregex_start = fn("uregex_start", I32, P, I32, ERR)
uregex_end = fn("uregex_end", I32, P, I32, ERR)
uregex_groupCount = fn("uregex_groupCount", I32, P, ERR)
uregex_replaceAll = fn("uregex_replaceAll", I32, P, U16, I32, U16, I32, ERR)


def utf16(text):
    data = text.encode("utf-16-le")
    n = len(data) // 2
    return (ctypes.c_uint16 * max(n, 1)).from_buffer_copy(data or b"\0\0"), n


def from16(buf, start, end):
    return bytes(buf)[start * 2:end * 2].decode("utf-16-le")


class Regex:
    def __init__(self, pattern, case_sensitive):
        self.pat, n = utf16(pattern)
        status = ctypes.c_int(0)
        self.handle = uregex_open(self.pat, n, 0 if case_sensitive else CASE_INSENSITIVE, None, ctypes.byref(status))
        if status.value > 0:
            raise ValueError("ICU can't read this pattern (error %d)" % status.value)

    def close(self):
        uregex_close(self.handle)

    def matches(self, text):
        buf, n = utf16(text)
        status = ctypes.c_int(0)
        uregex_setText(self.handle, buf, n, ctypes.byref(status))
        groups = uregex_groupCount(self.handle, ctypes.byref(status))
        found = []
        while uregex_findNext(self.handle, ctypes.byref(status)):
            item = {"match": from16(buf, uregex_start(self.handle, 0, ctypes.byref(status)), uregex_end(self.handle, 0, ctypes.byref(status))), "groups": []}
            for g in range(1, groups + 1):
                s = uregex_start(self.handle, g, ctypes.byref(status))
                item["groups"].append(None if s < 0 else from16(buf, s, uregex_end(self.handle, g, ctypes.byref(status))))
            found.append(item)
        if status.value > 0:
            raise ValueError("ICU error %d while matching" % status.value)
        return found

    def replace(self, text, replacement):
        buf, n = utf16(text)
        rep, rn = utf16(replacement)
        status = ctypes.c_int(0)
        uregex_setText(self.handle, buf, n, ctypes.byref(status))
        size = n * 2 + 64
        while True:
            out = (ctypes.c_uint16 * size)()
            status = ctypes.c_int(0)
            length = uregex_replaceAll(self.handle, rep, rn, out, size, ctypes.byref(status))
            if status.value == BUFFER_OVERFLOW:
                size = length + 1
                uregex_setText(self.handle, buf, n, ctypes.byref(ctypes.c_int(0)))
                continue
            if status.value > 0:
                raise ValueError("ICU error %d while replacing" % status.value)
            return from16(out, 0, length)


def main():
    log = json.load(open(sys.argv[1], encoding="utf-8"))
    failures = 0
    for pattern in sorted(set(log["patterns"])):
        try:
            Regex(pattern, False).close()
        except ValueError as e:
            failures += 1
            print("FAIL  %s\n  %s" % (pattern, e))
    print("%d patterns load in ICU." % len(set(log["patterns"])))

    cache = {}
    checked = set()
    for run in log["runs"]:
        key = (run["op"], run["pattern"], run["caseSensitive"], run["text"], run.get("replacement"))
        if key in checked:
            continue
        checked.add(key)
        rk = (run["pattern"], run["caseSensitive"])
        if rk not in cache:
            try:
                cache[rk] = Regex(run["pattern"], run["caseSensitive"])
            except ValueError as e:
                failures += 1
                print("FAIL  %s\n  %s" % (run["pattern"], e))
                cache[rk] = None
        regex = cache[rk]
        if regex is None:
            continue
        if run["op"] == "match":
            got = regex.matches(run["text"])
            same = got == run["result"]
            # Lists with an empty match are only ever tested for "any value".
            if not same and any(m["match"] == "" for m in run["result"] + got):
                same = bool(got) == bool(run["result"])
        else:
            got = regex.replace(run["text"], run["replacement"])
            same = got == run["result"]
        if not same:
            failures += 1
            print("DIFFERENT  %s %r on %r\n  JavaScript: %r\n  ICU:        %r" % (run["op"], run["pattern"], run["text"], run["result"], got))
    print("Replayed %d different regex runs in ICU." % len(checked))
    print("%s" % ("ICU agrees with JavaScript." if not failures else "%d problems" % failures))
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
