import os, re, sys, zipfile

if len(sys.argv) != 3:
    sys.exit("python3 restore.py <folder with the backup zips> <empty folder to restore to>")
backups, to = sys.argv[1], os.path.abspath(sys.argv[2])
if os.path.isdir(to) and os.listdir(to):
    sys.exit("Not empty: " + to)
plain = lambda s: re.sub(r"\\(.)", lambda m: {"t": "\t", "n": "\n", "r": "\r"}.get(m[1], m[1]), s)
need, when, want, folders = {}, {}, {}, []
with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "files.tsv"), encoding="utf-8", newline="\n") as f:
    for line in f:
        c = line.rstrip("\n").split("\t")
        if c[0] == "need":
            need[c[1]], when[c[1]], want[c[1]] = c[2], c[3], {}
        elif c[0] == "D":
            folders.append(plain(c[1]))
        elif c[0] == "F":
            want[c[1]][plain(c[6])] = c
zips = {}
for name in sorted(os.listdir(backups)):
    if name.endswith(".zip"):
        with open(os.path.join(backups, name), "rb") as f:
            f.seek(0, 2)
            f.seek(max(0, f.tell() - 33))
            tail = f.read()
        if tail.startswith(b"backup-dashboard:"):
            zips.setdefault(tail[17:].decode(), os.path.join(backups, name))
for n in need:
    if need[n] not in zips:
        sys.exit("Missing backup: %s (%s)" % (when[n], need[n]))

def target(name):
    at = os.path.normpath(os.path.join(to, *name.split("/")))
    if not at.startswith(to.rstrip(os.sep) + os.sep):
        sys.exit("Bad name: " + name)
    return at

os.makedirs(to, exist_ok=True)
for name in folders:
    os.makedirs(target(name), exist_ok=True)
done = 0
for n in need:
    with zipfile.ZipFile(zips[need[n]]) as z:
        for name, c in want[n].items():
            at = target(name)
            os.makedirs(os.path.dirname(at), exist_ok=True)
            with z.open(name) as a, open(at, "wb") as b:  # compares the checksum
                while True:
                    part = a.read(1 << 20)
                    if not part:
                        break
                    b.write(part)
            if os.path.getsize(at) != int(c[2]):
                sys.exit("Broken: " + name)
            if float(c[3]) > 0:
                os.utime(at, (float(c[3]) / 1000,) * 2)
            done += 1
print("Done: %d files, %s" % (done, to))
