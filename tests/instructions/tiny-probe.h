/* Test-only hooks inserted into a temporary copy of 8086tiny 1.25. */
#include <stdio.h>
#include <stdlib.h>

static unsigned probe_watched[128];
static unsigned probe_n;
static unsigned probe_ports[16];
static unsigned probe_port_n;
static const int probe_reg_order[] = {
    REG_AX, REG_BX, REG_CX, REG_DX, REG_SI, REG_DI, REG_BP,
    REG_SP, REG_CS, REG_DS, REG_ES, REG_SS
};
static const char *probe_reg_names[] = {
    "ax", "bx", "cx", "dx", "si", "di", "bp", "sp", "cs", "ds", "es", "ss"
};

static int probe_init(int argc, char **argv)
{
    if (argc < 16) return 2;
    regs16 = (unsigned short *)(regs8 = mem + REGS_BASE);
    FILE *bios = fopen(argv[1], "rb");
    if (!bios) return 3;
    if (!fread(regs8 + 0x100, 1, 0xff00, bios)) { fclose(bios); return 4; }
    fclose(bios);
    for (int i = 0; i < 20; i++)
        for (int j = 0; j < 256; j++)
            bios_table_lookup[i][j] = regs8[regs16[0x81 + i] + j];

    set_flags((unsigned short)strtoul(argv[2], NULL, 16));
    for (int i = 0; i < 12; i++)
        regs16[probe_reg_order[i]] = (unsigned short)strtoul(argv[3 + i], NULL, 16);
    reg_ip = 0x100;

    for (const char *p = argv[15]; p[0] && p[1]; p += 2) {
        char encoded[] = { p[0], p[1], 0 };
        mem[16 * regs16[REG_CS] + reg_ip + (p - argv[15]) / 2] = (unsigned char)strtoul(encoded, NULL, 16);
    }
    for (int i = 16; i < argc; i++) {
        const char *spec = argv[i];
        char *end = NULL;
        unsigned addr = (unsigned)strtoul(spec + 1, &end, 16);
        if (*spec == 'w') probe_watched[probe_n++] = addr;
        if (*spec == 'm' && *end == '=') mem[addr] = (unsigned char)strtoul(end + 1, NULL, 16);
        if (*spec == 'p' && *end == '=') io_ports[addr] = (unsigned char)strtoul(end + 1, NULL, 16);
        if (*spec == 'o') probe_ports[probe_port_n++] = addr;
    }
    return 0;
}

static void probe_report(void)
{
    make_flags();
    printf("{\"flags\":%u,\"registers\":{\"ip\":%u", (unsigned)scratch_uint, reg_ip);
    for (int i = 0; i < 12; i++) printf(",\"%s\":%u", probe_reg_names[i], regs16[probe_reg_order[i]]);
    printf("},\"memory\":{");
    for (unsigned i = 0; i < probe_n; i++)
        printf("%s\"%u\":%u", i ? "," : "", probe_watched[i], mem[probe_watched[i]]);
    printf("},\"ports\":{");
    for (unsigned i = 0; i < probe_port_n; i++)
        printf("%s\"%u\":%u", i ? "," : "", probe_ports[i], io_ports[probe_ports[i]]);
    puts("}}");
}
