"""Check specific course expectations against four SingleStepTests/8086 files."""
import json
import gzip
import sys
from pathlib import Path

directory = Path(sys.argv[1])


def rows(key):
    with gzip.open(directory / f"{key}.json.gz", "rt", encoding="utf-8") as stream:
        return json.load(stream)


def final(row, key):
    return row["final"]["regs"].get(key, row["initial"]["regs"][key])


summary = {}
for key, modrm in (("D0.1", 0xC8), ("D0.5", 0xE8)):
    examples = [row for row in rows(key) if row["bytes"] == [0xd0, modrm]]
    assert examples
    found = 0
    for row in examples:
        initial = row["initial"]["regs"]["ax"] & 0xff
        result = final(row, "ax") & 0xff
        if modrm == 0xC8:
            assert result == ((initial >> 1) | ((initial & 1) << 7))
            overflow = ((result >> 7) ^ (result >> 6)) & 1
        else:
            assert result == initial >> 1
            overflow = initial >> 7
        assert (final(row, "flags") >> 11) & 1 == overflow, row["test_num"]
        found += overflow
    summary[key] = {"al_rows": len(examples), "of_1": found, "all_match": True}

ints = rows("CD")
for row in ints:
    vector_base = row["bytes"][-1] * 4
    transfers = [(cycle[7], cycle[1]) for cycle in row["cycles"] if cycle[8] == "T1" and cycle[7] in ("MEMR", "MEMW")]
    assert transfers[:2] == [("MEMR", vector_base), ("MEMR", vector_base + 2)], row["test_num"]
    assert transfers[2][0] == "MEMW", row["test_num"]
summary["CD"] = {"rows": len(ints), "ivt_reads_before_stack_writes": True}

faults = [row for row in rows("F6.6") if final(row, "ip") == 0x400 and final(row, "sp") == (row["initial"]["regs"]["sp"] - 6) & 0xffff]
for row in faults:
    regs = row["initial"]["regs"]
    ram = dict(row["final"]["ram"])
    low = ((regs["ss"] << 4) + final(row, "sp")) & 0xfffff
    observed = ram[low] | (ram[(low + 1) & 0xfffff] << 8)
    assert observed == (regs["ip"] + len(row["bytes"])) & 0xffff, row["test_num"]
summary["F6.6"] = {"selected_type0_rows": len(faults), "next_ip_saved": True}
assert faults
print(json.dumps(summary, indent=2))
