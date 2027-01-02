# A phone over the IP way

The app in the same network talks to the dashboard itself, without Firebase. Code: `src/lib/relay-ip.ts`, `relay-local.ts`, `phone-box.ts`, `sealed-stream.ts`, `pairIp` in `notify-phone.ts`. A phone that does all of this: `scripts/phone-ip.test.mjs`.

Commands, answers and the state are the same documents as in Firestore, with the same paths and boxes. Only the road is another one.

## Boxes

`seal(key, name, value)`: AES-256-GCM, a random nonce of 12 bytes, the name as additional data. The box is base64url without padding of nonce, encrypted JSON and the tag of 16 bytes. Keys are 32 bytes in base64url.

## Connecting

The QR is JSON, the typed code is `bd1.` and the same in base64url:

`{ "v": 3, "way": "ip", "far"?: true, "url": "http://192.168.0.10:3000", "code", "key", "pc" }`

`way` is `ip`, with `url` `http://IPv4:port`, or `domain`, with `https://name` or `https://name:port`. `far`: it may be reached from outside of the network. `url` has no path: keep it as it is. The code is good for two hours and once.

1. Make a P-256 key pair. `pub` is its public half as SubjectPublicKeyInfo (`PublicKey.getEncoded()`) in base64url.
2. `POST {url}/api/phone-ip/pair` with `{ code, box }`, box = `seal(qr.key, "ip-pair-request:" + code, { v: 1, name, pub, was? })`. `was`: the `uid` from before, when this phone was connected to this PC already.
3. The answer `{ box }` opens with `qr.key` and `"ip-pair:" + code`: `{ v, pcId, uid, pub, pc }`.
4. The key of the phone is HKDF-SHA256 of the ECDH secret, salt = the bytes of `qr.key`, info = `"backup-dashboard ip " + code + " " + uid`, 32 bytes. It is never sent. Keep it in the Keystore and forget `qr.key`.

## Opening a session

`POST /api/phone-ip/open` with `{ uid, box }`, box = `seal(key, "ip-open:" + uid, { v: 1, n })`, `n` = 16 random bytes or more in base64url. The answer opens with `"ip-opened:" + uid + ":" + n`: `{ v, s, run, at, pc, urls, far? }`.

- `s`: the session, for 30 minutes after the last question. Four at most for a phone.
- `run`: another one after every start of the dashboard. Numbers counted before are of no use then.
- `at`: the time of the PC in ms. Use this clock, not that of the phone, for every `at` below.
- `urls`: all addresses of the PC: those at home (while the IP way is on), then one that somebody wrote down, then the domain. Keep them, and try them when the first one does not answer. When none does, the PC may have got another one: ask `open` at the addresses of the own network. Only the real PC can make an answer that opens.

## Asking

`POST /api/phone-ip/ask` with `{ s, n, box }`, box = `seal(key, "ip-ask:" + s + ":" + n, what)`. `n` counts up from 1 and is taken once. The answer opens with `"ip-reply:" + s + ":" + n`.

- `{ do: "command", id, at, box }`: `id` is a UUID of the phone, `box` is sealed with the name `pcs/{pcId}/commands/{id}`, exactly as for Firestore. Answer `{ state }`: `ok`, `known` (was here before: do not send another one, look for its answer) or `late` (older than the allowed minutes). When the line broke, send the same `id` again.
- `{ do: "wait", run, after, got, most, only? }`: what is new. `after`: the last `rev`, 0 at first. `got`: the ids of the notices that the phone has. `most`: how many ms to wait for something new, 25000 at most. `only: "notices"`: nothing but those, for the look every 15 minutes, with `most: 0`.

The answer to `wait`: `{ run, rev, at, docs, notices, sum }`.

- `docs`: `{ doc, ...fields }`, `doc` is the path as in Firestore: `pcs/{pcId}/answers/{id}` with `at` and `box`, and `pcs/{pcId}/phones/{uid}/state/{n}` with `at`, `run`, `count`, `n` and `part`. Here `at` is a number. Nothing is said of documents that are gone; of the state only the parts below `count` count.
- `notices`: `{ id, at, data }`, `data` is what Firebase Cloud Messaging would have brought. Each stays until it is in `got`, at most 50 and for 7 days.
- `sum`: `{ ok, failed, last }` for the widget.

## Files

Passes come as before, in the answers to `download` and `send`, now with `sealed: true`. The plain bytes are cut into pieces of 1 MiB, the last one shorter, at least one. Each is nonce, encrypted bytes and tag, one behind the other; the name ends with the number of the piece from 0 and `1` for the last one, `0` for the others.

- `GET /api/jobs/download/{pass}`: names `ip-file:{pass}:{i}:{last}`.
- `PUT /api/phone-send/{pass}/{n}?from={from}&over=1`: names `ip-send:{pass}:{n}:{from}:{over 1 or 0}:{i}:{last}`. The plain bytes are the rest of the file and the 32 bytes of its SHA-256. `content-length` is that of the sealed bytes.
- A part, where a proxy does not take the whole rest at once: `PUT ...?from={from}&over=1&part=1`, the plain bytes are some of the file, without the SHA-256, names `ip-send:{pass}:{n}:{from}:{over 1 or 0}:part:{i}:{last}`. The answer is that of `GET`, go on from its `has`. The last one comes without `part`, with what is left (none is fine) and the SHA-256. Without `content-length` is fine too.
- All of a phone (`act: "mirror"`, answered as `send` is, with `path`): `POST /api/phone-send/{pass}/list` with `{ files: [[path below the folder of the phone with "/", bytes, ms of the last change], …] }`, at most 1000 and 512 KiB, as often as needed. Names `ip-send:{pass}:list:{i}:{last}`, the answer `{ need: [[i, n], …], no: [[i, why], …] }` has the name `ip-sent:{pass}:list`. Each `n` is then sent as above; `over` says nothing here.
- `addresses` in the answers has the same order as `urls`. Take the one that the session uses first.
- Answers of `/api/phone-send` are `{ box }` with the name `ip-sent:{pass}:{n}`, without `n`: `ip-sent:{pass}:`.

## From outside

Phones from outside come to a port of their own, `src/lib/phone-door.ts`: forwarded by the router for a custom IP that is not one at home, or behind a tunnel or proxy that adds https. Only `/api/phone-ip/…`, `/api/jobs/download/{pass}` and `/api/phone-send/…` of phones that seal are there, all else is 404. The port of the dashboard takes phones of the same network only.

## Status

401: session not known, or the phone was taken off. Open a new session; 401 there too: it has to be connected again. 403: switched off, or not in the same network. For `pair`: the code is used up, too old or wrong. 409: this `n` was there before. 429: too many wrong tries, wait a minute.