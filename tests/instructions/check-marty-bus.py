"""Compare observed MartyPC 8086 bus transactions with course expectations."""
import json
from pathlib import Path
import sys

fixtures = {item["id"]: item for item in json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))}
results = json.loads(Path(sys.argv[2]).read_text(encoding="utf-8"))
types = {"MEMR": ("memory", "read"), "MEMW": ("memory", "write"),
         "IOR": ("port", "read"), "IOW": ("port", "write")}
signal = {"MEMR": "mrdc", "MEMW": "mwtc", "IOR": "iorc", "IOW": "iowc"}


def observed(cycles):
    transfers = []
    transaction = None
    for cycle in cycles:
        if cycle["phase"] == "T1":
            transaction = cycle if cycle["state"] in types else None
        if transaction is None or cycle["phase"] != "T3":
            continue
        state = transaction["state"]
        assert not cycle[signal[state]], (transaction, cycle)
        address = transaction["address"]
        odd = address & 1
        width = 16 if not odd and transaction["bhe"] else 8
        value = cycle["data"] if width == 16 else (cycle["data"] >> (8 if odd else 0)) & 0xff
        transfers.append((*types[state], address, width, value))
        transaction = None
    return transfers


def expected(test, open_bus):
    result = []
    for event in test["expected"]["events"]:
        kind, access = event["type"], event.get("access")
        if kind not in ("memory", "port"):
            continue
        address = event.get("address", event.get("port"))
        width = event["width"]
        value = event.get("value")
        if open_bus and kind == "port":
            value = 0xFF if width == 8 else 0xFFFF
        if width == 16 and address & 1:
            result.append((kind, access, address, 8, None if value is None else value & 0xff))
            result.append((kind, access, address + 1, 8, None if value is None else value >> 8))
        else:
            result.append((kind, access, address, width, value))
    return result


def check(item):
    test = fixtures[item["id"]]
    want = expected(test, item["status"] == "open-bus")
    got = observed(item.get("cycles", []))
    if item["status"] == "fail":
        return {"id": item["id"], "status": "state-failed"}
    ok = len(got) == len(want) and all(
        a[:4] == b[:4] and (a[4] is None or a[4] == b[4]) for a, b in zip(want, got)
    )
    return {"id": item["id"], "status": "pass" if ok else "fail", "expected": want, "observed": got}


report = [check(row) for row in results]
for row in report:
    if row["status"] != "pass":
        print(row)
if len(sys.argv) > 3:
    Path(sys.argv[3]).write_text(json.dumps(report, indent=2), encoding="utf-8")
print(f"Bus event checks: {sum(row['status'] == 'pass' for row in report)}/{len(report)}")
if any(row["status"] != "pass" for row in report):
    sys.exit(1)
