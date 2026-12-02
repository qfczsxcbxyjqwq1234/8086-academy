use super::*;

fn copy_setup(cx: u16) -> Setup {
    Setup {
        registers: [("cx".into(), cx), ("si".into(), 0x30), ("di".into(), 0x40)].into(),
        memory: vec![(0x10030, 0x11), (0x10031, 0x22), (0x10032, 0x33)],
        ..Default::default()
    }
}

#[test]
fn phase62_rep_at_image_end() {
    for cx in [0, 1, 3] {
        let mut bench = super::tests::sample("REP MOVSB", copy_setup(cx));
        for step in 1..=cx.max(1) {
            let executed = bench.execute(0x10040);
            let entry = executed.entry.unwrap();
            let remaining = cx.saturating_sub(step);
            let copied = cx - remaining;
            assert_eq!(entry.line, Some(1));
            assert_eq!(entry.repeat, remaining != 0);
            assert_eq!(executed.state.next_line, (remaining != 0).then_some(1));
            assert_eq!(executed.state.status, if remaining != 0 { "paused" } else { "complete" });
            for (reg, value) in [("cx", remaining), ("si", 0x30 + copied), ("di", 0x40 + copied)] {
                assert_eq!(executed.state.registers[reg], value);
            }
            assert_eq!(&executed.state.memory[..3], &[0x11, 0x22, 0x33].map(|v| {
                if v / 0x11 <= copied as u8 { v } else { 0 }
            }));
        }
        assert!(bench.execute(0x10040).entry.is_none());
    }
}

#[test]
fn phase62_consecutive_rep_and_following_instruction() {
    let mut bench = super::tests::sample("REP MOVSB\nMOV CX,2\nREP MOVSB\nINC AX\nHLT", copy_setup(3));
    let expected = [(1, 1, 2), (1, 1, 1), (1, 2, 0), (2, 3, 2),
                    (3, 3, 1), (3, 4, 0), (4, 5, 0), (5, 0, 0)];
    for (line, next, cx) in expected {
        let step = bench.execute(0x10040);
        assert_eq!(step.entry.unwrap().line, Some(line));
        assert_eq!(step.state.next_line, (next != 0).then_some(next));
        assert_eq!(step.state.registers["cx"], cx);
        assert_eq!(bench.probe(0x10040).registers, step.state.registers);
    }
    let state = bench.probe(0x10040);
    assert_eq!((state.registers["si"], state.registers["di"], state.registers["ax"]), (0x35, 0x45, 1));
    assert_eq!(&state.memory[..5], &[0x11, 0x22, 0x33, 0, 0]);

    let mut consecutive = super::tests::sample("REP MOVSB\nREP MOVSB\nHLT", copy_setup(1));
    let first = consecutive.execute(0x10040);
    let second = consecutive.execute(0x10040);
    assert_eq!(first.state.next_line, Some(2));
    assert_eq!(second.entry.unwrap().line, Some(2));
    assert_eq!(second.state.next_line, Some(3));
    assert_eq!(second.state.registers["si"], 0x31);
    assert_eq!(second.state.registers["di"], 0x41);
}

#[test]
fn phase62_ptr_and_mixed_listing() {
    let mut bench = super::tests::sample(
        "MOV BYTE PTR [BX],5Ah\nMOV AL,BYTE PTR [BX]\nJMP SHORT storeword\nbytes DB 0A5h, 0B6h\nwords DW 5678h\nstoreword:MOV WORD PTR [BX],1234h\nMOV DX,WORD PTR [BX]\nHLT",
        Setup { registers: [("bx".into(), 0x30)].into(), ..Default::default() });
    let mut entries = Vec::new();
    for expected in [1, 2, 3, 6, 7, 8] {
        let step = bench.execute(0x10030);
        let entry = step.entry.unwrap_or_else(|| panic!("{expected}: {:?}", step.state.note));
        assert_eq!(entry.line, Some(expected));
        entries.push(entry);
    }
    assert_eq!(entries[0].bytes, [0xc6, 0x07, 0x5a]);
    assert_eq!(entries[1].after["ax"], 0x5a);
    assert_eq!(entries[3].bytes, [0xc7, 0x07, 0x34, 0x12]);
    assert_eq!(entries[4].after["dx"], 0x1234);
    assert_eq!(&bench.probe(0x10030).memory[..2], &[0x34, 0x12]);
    for line in [4, 5] {
        assert!(bench.image.symbols.values().any(|p| p.line == line && p.data));
    }
    let mut blocked = super::tests::sample("LEA BX,blob\nJMP BX\nblob DB 0F4h\nHLT", Setup::default());
    assert!(blocked.execute(0).entry.is_some());
    assert!(blocked.execute(0).entry.is_some());
    let blocked = blocked.execute(0);
    assert!(blocked.entry.is_none() && blocked.state.note.unwrap().contains("进入数据定义"));
}

#[test]
fn phase62_io_values_match_real_cpu_and_device() {
    for (source, port, expected_value, expected_ax, latch) in [
        ("IN AL,DX", 0x321, 0xff, 0x55ff, 0),
        ("IN AL,DX", 0x302, 0x3c, 0x553c, 0),
        ("OUT DX,AL", 0x321, 0x12, 0x5512, 0),
        ("OUT DX,AL", 0x300, 0x12, 0x5512, 0x12),
        ("OUT DX,AX", 0x300, 0x5512, 0x5512, 0x12),
        ("IN AX,DX", 0x302, 0xff3c, 0xff3c, 0),
    ] {
        let mut bench = super::tests::sample(&format!("{source}\nHLT"), Setup {
            registers: [("dx".into(), port), ("ax".into(), 0x5512)].into(),
            ppi: Some(PpiConfig { base: 0x300, switches: 0x3c }), ..Default::default()
        });
        let step = bench.execute(0);
        let entry = step.entry.unwrap();
        let access = entry.access.iter().find(|a| a.kind.starts_with("io-")).unwrap();
        assert_eq!(step.state.registers["ax"], expected_ax, "{source} {port:x}");
        assert_eq!(step.state.registers["ip"], 0x101);
        assert_eq!(access.value, expected_value, "{source} {port:x}");
        assert_eq!(step.state.ppi.unwrap().latch[0], latch);
        assert_eq!(access.io_lanes[0].lane, if port % 2 == 0 { "low" } else { "high" });
        assert_eq!(access.io_lanes[0].port, port);
        assert_eq!(access.io_lanes[0].value, expected_value as u8);
        if port % 2 == 0 {
            assert_eq!(access.device, Some(ppi::DEVICE));
            assert_eq!(access.io_lanes[0].outcome, "handled");
        } else {
            assert_eq!(access.io_lanes[0].outcome, "unmapped");
        }
        if source.ends_with("AX") || source == "IN AX,DX" {
            assert_eq!(access.io_lanes.len(), 2);
            assert_eq!(access.io_lanes[1].lane, "high");
            assert_eq!(access.io_lanes[1].outcome, "unmapped");
            assert!(step.state.note.unwrap().contains("部分提交"));
        } else {
            assert_eq!(access.io_lanes.len(), 1);
            assert_eq!(step.state.status, if port % 2 == 0 { "paused" } else { "unsupported" });
        }
    }
}


#[test]
fn phase62_ram_trace_uses_real_write_order_and_resets_between_steps() {
    let mut bench = super::tests::sample("XCHG AX,[BX]\nPUSH AX\nPOP DX\nHLT", Setup {
        registers: [("ax".into(), 0x1234), ("bx".into(), 0x31)].into(),
        memory: vec![(0x10031, 0x56), (0x10032, 0x78)], ..Default::default()
    });
    let swap = bench.execute(0x10030).entry.unwrap();
    assert_eq!(swap.after["ax"], 0x7856);
    let writes = |items: &[ByteAccess]| items.iter().map(|w| (w.address, w.before, w.after)).collect::<Vec<_>>();
    assert_eq!(writes(&swap.ram_writes), [(0x10031, 0x56, 0x34), (0x10032, 0x78, 0x12)]);
    assert_eq!(swap.access.iter().filter(|a| a.kind == "write").flat_map(|a| writes(&a.memory)).collect::<Vec<_>>(),
        writes(&swap.ram_writes));
    assert_eq!(bench.execute(0).entry.unwrap().ram_writes.len(), 2);
    let pop = bench.execute(0).entry.unwrap();
    assert_eq!(pop.after["dx"], 0x7856);
    assert!(pop.ram_writes.is_empty());

    let bus = bench.cpu.bus_mut();
    bus.begin_ram_write_trace();
    bus.write_u8(0x10031, 0xaa, 0).unwrap();
    bus.write_u8(0x10031, 0xbb, 0).unwrap();
    let same = bus.take_ram_write_trace();
    assert_eq!((same[0].before, same[0].after, same[1].before, same[1].after), (0x34, 0xaa, 0xaa, 0xbb));
}

#[test]
fn phase62_rejected_and_split_io_preserve_committed_cpu_state() {
    let mut bench = super::tests::sample("OUT DX,AX\nHLT", Setup {
        registers: [("dx".into(), 0x02ff), ("ax".into(), 0x5512)].into(),
        ppi: Some(PpiConfig { base: 0x300, switches: 0x3c }), ..Default::default()
    });
    let step = bench.execute(0);
    let entry = step.entry.unwrap();
    let lanes = entry.access.iter().flat_map(|a| &a.io_lanes)
        .map(|l| (l.port, l.lane, l.value, l.outcome)).collect::<Vec<_>>();
    assert_eq!(lanes, [(0x2ff, "high", 0x12, "unmapped"), (0x300, "low", 0x55, "handled")]);
    assert_eq!(step.state.ppi.unwrap().latch[0], 0x55);
    assert!(step.state.note.unwrap().contains("部分提交"));

    let mut bench = super::tests::sample("OUT DX,AL\nHLT", Setup {
        registers: [("dx".into(), 0x0306), ("ax".into(), 0xa0)].into(),
        ppi: Some(PpiConfig { base: 0x300, switches: 0x3c }), ..Default::default()
    });
    let step = bench.execute(0);
    assert_eq!(step.state.status, "unsupported");
    assert_eq!(step.state.registers["ip"], 0x101);
    assert_eq!(step.state.ppi.unwrap().control, 0x9b);
    assert_eq!(step.entry.unwrap().access.iter().flat_map(|a| &a.io_lanes).next().unwrap().outcome, "rejected");
}
