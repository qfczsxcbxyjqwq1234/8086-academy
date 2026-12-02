import argparse
import json
from pathlib import Path
import subprocess

parser = argparse.ArgumentParser()
commands = parser.add_subparsers(dest="command", required=True)
prepare = commands.add_parser("prepare")
prepare.add_argument("upstream", type=Path)
prepare.add_argument("destination", type=Path)
run = commands.add_parser("run")
run.add_argument("executable", type=Path)
run.add_argument("bios", type=Path)
run.add_argument("fixtures", type=Path)
run.add_argument("result", type=Path)
args = parser.parse_args()

if args.command == "prepare":
    source = args.upstream.read_text(encoding="utf-8")
    source = "#include <io.h>\n#include <fcntl.h>\n" + source
    hook = Path(__file__).with_suffix(".h").read_text(encoding="utf-8")
    start = "// Emulator entry point\nint main(int argc, char **argv)\n{"
    init = "\t// regs16 and reg8 point to F000:0"
    last = "\t// Poll timer/keyboard every"
    assert source.count(start) == source.count(init) == source.count(last) == 1
    source = source.replace(start, hook + "\n" + start, 1)
    left = source.index(init)
    right = source.index("\t// Instruction execution loop", left)
    source = source[:left] + "\tint status = probe_init(argc, argv);\n\tif (status) return status;\n\n" + source[right:]
    source = source.replace(last, "\t\tif (seg_override_en < 2 && rep_override_en < 2) { probe_report(); return 0; }\n\n" + last, 1)
    args.destination.write_text(source, encoding="utf-8")
else:
    reg_order = ("ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "es", "ss")
    defaults = {"sp": 0x0100, "cs": 0x0100, "ss": 0x3000}
    results = []
    for fixture in json.loads(args.fixtures.read_text(encoding="utf-8")):
        setup, expected = fixture["setup"], fixture["expected"]
        regs = {**defaults, **setup["registers"]}
        command = [str(args.executable.resolve()), str(args.bios.resolve()), f'{setup["flags"]:x}']
        command.extend(f"{regs.get(key, 0):x}" for key in reg_order)
        command.append(bytes(fixture["bytes"]).hex())
        command.extend(f"m{address:x}={byte:x}" for address, byte in setup["memory"])
        command.extend(f"w{address:x}" for address, *_ in expected["memory"])
        for address, width, value in setup["ports"]:
            command.extend(f"p{address + i:x}={(value >> (8 * i)) & 0xff:x}" for i in range(width // 8))
        port_writes = [event for event in expected["events"] if event["type"] == "port" and event["access"] == "write"]
        for event in port_writes:
            command.extend(f'o{event["port"] + i:x}' for i in range(event["width"] // 8))
        errors = []
        process = subprocess.run(command, capture_output=True, text=True, timeout=4, check=False)
        if process.returncode:
            actual = {}
            errors.append(f"Probe exit {process.returncode} {process.stderr}")
        else:
            actual = json.loads(process.stdout)
            for key, value in {**expected["registers"], "ip": expected["ip"]}.items():
                if actual["registers"].get(key) != value:
                    errors.append(f"{key}: expected {value:04x}, saw {actual['registers'][key]:04x}")
            mask, value = expected["flags"]["mask"], expected["flags"]["value"]
            if actual["flags"] & mask != value:
                errors.append(f"FLAGS under mask {mask:04x}: expected {value:04x}, saw {actual['flags'] & mask:04x}")
            for address, value, *masks in expected["memory"]:
                mask = masks[0] if masks else 0xFF
                observed = actual["memory"][str(address)]
                if observed & mask != value & mask:
                    errors.append(f"RAM[{address:05x}]: expected {value:02x}, saw {observed:02x}")
            for event in port_writes:
                observed = sum(actual["ports"][str(event["port"] + i)] << (8 * i) for i in range(event["width"] // 8))
                if observed != event["value"]:
                    errors.append(f"Port write expected {event['value']:04x}, saw {observed:04x}")
        results.append({"id": fixture["id"], "status": "fail" if errors else "pass", "errors": errors, "actual": actual})
    args.result.write_text(json.dumps(results, indent=2), encoding="utf-8")
    for item in results:
        if item["errors"]:
            print(item["id"], item["errors"])
    print(f"8086tiny state-only: {sum(item['status'] == 'pass' for item in results)}/{len(results)}")
