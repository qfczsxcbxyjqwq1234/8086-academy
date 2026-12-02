"""Promote only explicitly configured, exact slide excerpts to one-click experiments."""
import argparse
import json
import re
from collections import Counter, defaultdict
from pathlib import Path


OP_GROUPS = {
    "数据传送": "MOV XCHG LEA LDS LES XLAT XLATB LAHF SAHF",
    "算术": "ADD ADC SUB SBB INC DEC NEG CMP MUL IMUL DIV IDIV AAA AAS AAM AAD DAA DAS CBW CWD",
    "逻辑和移位": "AND OR XOR NOT TEST SAL SHL SHR SAR ROL ROR RCL RCR",
    "控制流": "JMP JA JAE JB JBE JC JCXZ JE JG JGE JL JLE JNA JNAE JNB JNBE JNC JNE JNG JNGE JNL JNLE JNO JNP JNS JNZ JO JP JPE JPO JS JZ LOOP LOOPE LOOPNE LOOPZ LOOPNZ NOP HLT",
    "堆栈和子程序": "PUSH POP PUSHF POPF CALL RET RETF PROC ENDP",
    "中断和标志": "INT INTO IRET CLI STI CLC STC CMC CLD STD WAIT LOCK",
    "字符串": "REP REPE REPNE REPZ REPNZ MOVS MOVSB MOVSW LODS LODSB LODSW STOS STOSB STOSW CMPS CMPSB CMPSW SCAS SCASB SCASW",
    "输入输出": "IN OUT",
    "数据定义和段": "DB DW DD DQ DT EQU ORG SEGMENT ENDS ASSUME END DUP .8086 .MODEL .CODE .DATA .STACK .STARTUP .EXIT MACRO ENDM",
}
OPS = {opcode: group for group, values in OP_GROUPS.items() for opcode in values.split()}
KEYWORDS = "|".join(re.escape(op) for op in sorted(OPS, key=lambda x: (-len(x), x)))
ident = r"[A-Za-z_?$@][\w?$@]*"
PREFIX = re.compile(rf"^[ \t\u3000]*(?:{ident}:\s*|{ident}[ \t]+(?=(?:DB|DW|DD|DQ|DT|EQU|SEGMENT|ENDS|PROC|ENDP|MACRO)\b))?(?P<op>{KEYWORDS})(?=$|[\s,;])(?P<rest>.*)", re.I)
INLINE = re.compile(rf"(?:[：:＝=]\s*|\b(?:例|如)\s*)(?P<code>(?:{KEYWORDS})[ \t]+[A-Z0-9\[][^；。]+)", re.I)
DOS = re.compile(r"\bINT\s+(?:0?20|0?21|0?10|0?16|0?13|0?33)H\b|\.(?:EXIT|STARTUP)\b", re.I)
NO_OPERAND = set("AAA AAS AAM AAD DAA DAS CBW CWD IRET INTO LAHF SAHF PUSHF POPF NOP HLT CLI STI CLC STC CMC CLD STD WAIT XLAT XLATB MOVSB MOVSW CMPSB CMPSW LODSB LODSW STOSB STOSW SCASB SCASW".split())
TWO_OPERANDS = set("MOV XCHG ADD ADC SUB SBB CMP AND OR XOR TEST LEA LDS LES IN OUT SHL SHR SAL SAR RCL RCR ROL ROR".split())
REGISTER_ONLY = set("MOV XCHG ADD ADC SUB SBB INC DEC NEG CMP AND OR XOR NOT TEST SAL SHL SHR SAR ROL ROR RCL RCR CBW CWD CLC STC CMC CLD STD NOP".split())
OPERAND = re.compile(r"(?:[ABCD][XHL]|[BS]P|[SD]I|[+-]?(?:\d[0-9A-F]*H|\d[01]*B|\d+))\Z", re.I)
# Exact source selections reviewed against the corresponding native text boxes.
REVIEWED = {
    ("ch3", 12, "MOV AX, 0102H"): ("立即数送入 AX", {}, [], "AX = 0102h"),
    ("ch3", 14, "MOV AX, BX"): ("从 BX 传送到 AX", {"bx": 0x1234}, [], "AX = BX = 1234h"),
    ("ch3", 21, "MOV AX, [2000H]"): ("直接寻址读取一个字", {"ds": 0x1000}, [(0x12000, 0x34), (0x12001, 0x12)], "AX = 1234h"),
    ("ch3", 26, "MOV AX, [SI+06H]"): ("寄存器相对寻址", {"ds": 0x1000, "si": 0x30}, [(0x10036, 0xCD), (0x10037, 0xAB)], "AX = ABCDh"),
    ("ch3", 28, "MOV AX, [BX]"): ("寄存器间接寻址读取字", {"ds": 0x1000, "bx": 0x30}, [(0x10030, 0x5A), (0x10031, 0xA5)], "AX = A55Ah"),
    ("ch3", 32, "MOV AX, [BX+SI]"): ("基址加变址寻址", {"ds": 0x1000, "bx": 0x30, "si": 2}, [(0x10032, 0x78), (0x10033, 0x56)], "AX = 5678h"),
    ("ch3", 35, "MOV AX, 6[BX+DI]"): ("基址变址加位移", {"ds": 0x1000, "bx": 0x30, "di": 2}, [(0x10038, 0xBC), (0x10039, 0x9A)], "AX = 9ABCh"),
    ("ch4", 21, "MOV  AX, [BX+1]    ; 寄存器相对寻址"): ("位移寻址实验", {"ds": 0x1000, "bx": 0x30}, [(0x10031, 0x45), (0x10032, 0x23)], "AX = 2345h"),
    ("ch3", 129, "mov al,75h\nand al,32h"): ("AND 的结果和 FLAGS", {}, [], "AL = 30h，CF = OF = SF = ZF = 0，PF = 1"),
    ("ch3", 175, "ADD  BX, 0"): ("用 ADD BX,0 更新标志位", {"bx": 0}, [], "BX = 0000h，ZF = 1"),
    ("ch4", 122, "xor  ax,  ax\n         mov  bx,  1\n         mov  cx,  5\nlop:    add  ax,  bx\n   inc  bx\n      loop  lop\nhlt"): (
        "课件练习 · 循环累加 1 到 5", {}, [], "AX = 000Fh，BX = 0006h，CX = 0000h"),
}


def code_line(line):
    match = PREFIX.match(line)
    if not match:
        return None
    op = match["op"].upper()
    operand = re.split(r";", match["rest"], 1)[0].strip()
    if op in TWO_OPERANDS and not ("," in operand or "，" in operand or "、" in operand):
        return None
    if not operand and op not in NO_OPERAND and op not in {"LOCK", "END", ".8086", ".CODE", ".DATA", ".STACK", ".EXIT", ".STARTUP", "ENDM", "RET", "RETF"}:
        return None
    return op


def blocks(raw):
    lines = raw.splitlines()
    current = []
    for line in lines + [""]:
        # PowerPoint often uses tabs to lay out the original instruction and annotation.
        candidate = line.rstrip()
        annotation = re.search(r"\t+[ \t]*[；\u3400-\u9fff（）→←①-⑳]", candidate.lstrip(" \t"))
        if annotation:
            leading = len(candidate) - len(candidate.lstrip(" \t"))
            candidate = candidate[:leading + annotation.start()].rstrip()
        op = code_line(candidate)
        label = re.fullmatch(rf"\s*{ident}:\s*(?:;.*)?", candidate)
        if op or (label and current) or (candidate.lstrip().startswith(";") and current):
            current.append(candidate)
            continue
        if current:
            yield "\n".join(current)
            current = []
        inline = INLINE.search(line)
        if inline and code_line(inline["code"].strip()):
            yield inline["code"].strip()


def chapter_name(key):
    return "补充实验 · 人机交互接口" if key == "supplement" else f"第 {key[2:]} 章"


def entry(key, deck, slide, shape, original, mode, ordinal, confidence=None):
    operations = list(dict.fromkeys(op for line in original.splitlines() if (op := code_line(line))))
    categories = list(dict.fromkeys(OPS[op] for op in operations))
    text = original.strip()
    reviewed = REVIEWED.get((key, slide["page"], text)) if mode != "ocr" else None
    dos = bool(DOS.search(text))
    complete = bool(re.search(r"(?mi)\bHLT\b|^\s*END\s+[A-Za-z_]", text))
    title = f"{' / '.join(operations[:3])} · 第 {slide['page']} 页" if operations else f"代码候选 · 第 {slide['page']} 页"
    requires_device = "IN" in operations or "OUT" in operations
    reason = ("图像识别候选，需按课件原图人工核验" if mode == "ocr" else
              "需要 DOS / BIOS 或中断服务环境" if dos else
              "包含 IN / OUT。端口地址及对应外设尚待配置验证。" if requires_device else
              "原文已提取，装载条件及执行结果待核验")
    result = {
        "id": f"{key}-{slide['page']}-{ordinal}", "chapter": chapter_name(key), "file": deck,
        "page": slide["page"], "slideTitle": slide["title"].strip(), "name": title,
        "original": original, "context": shape.get("text", "").strip()[:2400],
        "sourceType": mode, "shape": shape["shape"], "confidence": confidence,
        "keywords": operations, "topics": categories, "difficulty": "基础" if len(operations) <= 3 else "综合",
        "complete": complete, "readiness": "dos" if dos and mode != "ocr" else "review",
        "requiresDevice": requires_device, "verification": "待核验",
        "reason": reason, "initialization": None, "expected": None,
    }
    if reviewed:
        title, regs, mem, expected = reviewed
        result.update(name=title, readiness="run", verification="已核对原生文本",
                      reason="载入原文，适配器补入默认装载段。到达映像末尾自动停止。",
                      initialization={"registers": regs, "memory": mem}, expected=expected,
                      difficulty="基础")
    return result


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("work", type=Path)
    ap.add_argument("output", type=Path)
    ap.add_argument("--verify-input", type=Path)
    ap.add_argument("--verify-results", type=Path)
    args = ap.parse_args()
    ocr = {}
    for line in (args.work/"ocr.jsonl").read_text(encoding="utf-8").splitlines():
        row = json.loads(line)
        ocr[row["image"]] = row
    keys = [f"ch{i}" for i in (1,2,3,4,5,6,7,8,10)] + ["supplement"]
    entries = []
    chapters = []
    stats = Counter()
    failures = []
    for key in keys:
        deck = json.loads((args.work/f"{key}.json").read_text(encoding="utf-8-sig"))
        chapter = {"key": key, "name": chapter_name(key), "file": deck["file"], "pages": len(deck["slides"])}
        chapters.append(chapter)
        for slide in deck["slides"]:
            stats["pages"] += 1
            seen = set()
            items = []
            row_cells = defaultdict(list)
            for shape in slide["shapes"]:
                kind = shape["kind"]
                stats[kind] += 1
                if kind == "image":
                    name = shape.get("image")
                    if not name:
                        if not any(s.get("image", "").endswith("-slide.png") for s in slide["shapes"]):
                            failures.append({"file": deck["file"], "page": slide["page"], "shape": shape["shape"]})
                        continue
                    response = ocr.get(name, {})
                    if "lines" not in response:
                        failures.append({"file": deck["file"], "page": slide["page"], "shape": shape["shape"]})
                        continue
                    rows = response["lines"]
                    raw = "\n".join(row["text"] for row in rows)
                    scores = {row["text"]: row["confidence"] for row in rows}
                    for original in blocks(raw):
                        confidence = min((scores[line] for line in original.splitlines() if line in scores), default=None)
                        items.append((dict(shape, text=raw), original, "ocr", confidence))
                else:
                    items.extend((shape, candidate, kind, None) for candidate in blocks(shape["text"]))
                    if kind == "table":
                        row_cells[(shape["shape"], shape["row"])].append(shape)
            for (shape_name, row), cells in row_cells.items():
                if len(cells) < 2:
                    continue
                combined = "\t".join(cell["text"].strip() for cell in sorted(cells, key=lambda c: c["column"]))
                items.extend(({"shape": f"{shape_name} 行 {row}", "text": combined}, candidate, "table", None)
                             for candidate in blocks(combined))
            for shape, original, mode, confidence in sorted(items, key=lambda item: item[2] == "ocr"):
                normalized = re.sub(r"\s+", " ", original.strip()).upper()
                if normalized in seen:
                    continue
                seen.add(normalized)
                item = entry(key, deck["file"], slide, shape, original, mode, len(seen), confidence)
                entries.append(item)
                stats[f"entries_{mode}"] += 1
                stats[f"readiness_{item['readiness']}"] += 1
    stats["ocr_files"] = len(ocr)
    stats["ocr_errors"] = len(failures)
    candidates = []
    for item in entries:
        if item["readiness"] == "run":
            candidates.append({"id": item["id"], "original": item["original"], "setup": item["initialization"], "curated": True})
        elif verification_candidate(item):
            candidates.append({"id": item["id"], "original": item["original"],
                               "setup": {"registers": {"ax": 0x0123, "bx": 3, "cx": 3, "dx": 0}, "memory": []},
                               "curated": False})
    if args.verify_input:
        args.verify_input.write_text(json.dumps(candidates, ensure_ascii=False), encoding="utf-8")
    if args.verify_results:
        apply_verification(entries, candidates, args.verify_results)
        for readiness in ("review", "dos", "run"):
            stats[f"readiness_{readiness}"] = sum(item["readiness"] == readiness for item in entries)
    data = {"chapters": chapters, "entries": entries, "stats": dict(stats), "coverageExceptions": failures}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(json.dumps(data["stats"], ensure_ascii=False))
    for item in entries:
        if item["readiness"] == "run": print(item["id"], item["name"], repr(item["original"]))


def verification_candidate(item):
    if item["readiness"] != "review" or item["sourceType"] == "ocr" or item["requiresDevice"]:
        return False
    lines = [code for raw in item["original"].splitlines() if (code := raw.split(";", 1)[0].strip())]
    if not lines or len(lines) > 8:
        return False
    for code in lines:
        match = PREFIX.match(code)
        if not match or match["op"].upper() not in REGISTER_ONLY or not code.isascii():
            return False
        operands = [operand.strip() for operand in match["rest"].split(",") if operand.strip()]
        if not all(OPERAND.fullmatch(operand) for operand in operands):
            return False
    return True


def apply_verification(entries, candidates, path):
    results = {result["id"]: result for result in json.loads(path.read_text(encoding="utf-8-sig"))}
    by_id = {item["id"]: item for item in entries}
    for candidate in candidates:
        item = by_id[candidate["id"]]
        row = results.get(candidate["id"])
        if not row or row.get("source") != candidate["original"] or not row["passed"]:
            if candidate["curated"]:
                item.update(readiness="review", verification="待核验", reason="装载或执行校验未通过")
            continue
        if candidate["curated"]:
            item["verification"] = "已核对原生文本，MartyPC 实跑"
            continue
        regs = row["registers"]
        details = [f"{name.upper()}={regs[name]:04X}h" for name in ("ax", "bx", "cx", "dx")]
        item.update(readiness="run", verification="原生文本，MartyPC 实跑",
                    initialization=candidate["setup"], expected="本工作台实测 " + " · ".join(details) +
                    f" · FLAGS={regs['flags']:04X}h",
                    reason="保留课件指令。工作台提供通用初始化与到达映像末尾的停止条件。")


if __name__ == "__main__":
    main()
