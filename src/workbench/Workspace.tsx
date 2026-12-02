import { memo, useEffect, useMemo, useRef, useState, type ChangeEvent, type CSSProperties } from 'react';
import { AssemblyEditor } from '../AssemblyEditor.tsx';
import { App as FixedReadLab } from '../App.tsx';
import { hex, hexh, phases, type Phase } from '../circuit/experiment.ts';
import { BoardPanel, BusPanel, EventChooser, Waveform } from './BoardPanel.tsx';
import { bridge } from './bridge.ts';
import { CourseLibrary, type Lesson } from './CourseLibrary.tsx';
import type { Launch, RunRecord } from '../learning/content/index.ts';
import { CpuFlow, CpuPanel, MemoryPanel, instructionKind } from './StatePanels.tsx';
import { accessNames, defaultSetup, defaultSource, locationOf, parseHex, portSource,
  type Access, type Build, type Entry, type Probe, type Setup } from './types.ts';
import { accessFrame, nextCursor, prepareReplay, replayProbe, type Replay } from './timeline.ts';
import { clamp, presetNames, presets, Splitter, type Preset, type Sizes } from './IdeLayout.tsx';
import { InternalPath, SignalLegend } from './SignalControls.tsx';
import { activeCircuit, type HardwareSelection } from '../circuit/profiles.ts';
import { HardwareLab, loadHardware, persistHardware, ppiDemo, PpiMonitor } from './HardwareLab.tsx';
import { isParticipating, type Motion } from '../circuit/propagation.ts';
import { Icon } from '../ui/Icon.tsx';
import './workspace.css';
import './joint.css';

const views = [
  ['editor', '汇编编辑器'], ['course', '课程代码库'], ['cpu', 'CPU 结构'], ['bus', '总线时序'],
  ['board', '完整电路'], ['package', '真实引脚'], ['log', '执行日志'],
] as const;
type View = typeof views[number][0];
type Project = { name: string; source: string };
const layoutKey = 'academy8086.joint-layout.v1';
type JointLayout = {
  preset: Preset; sizes: Record<Preset, Sizes>; editor: boolean; cpu: boolean; board: boolean; memory: boolean; beginner: boolean;
};
function readJointLayout(): JointLayout {
  const defaults = { preset: 'study' as Preset, sizes: presets, editor: true, cpu: true, board: true, memory: true, beginner: false };
  try {
    const saved = JSON.parse(localStorage.getItem(layoutKey) ?? '{}');
    const preset: Preset = Object.hasOwn(presets, saved.preset) ? saved.preset : 'study';
    const sizes = {...presets};
    for (const key of Object.keys(presets) as Preset[]) {
      const item = saved.sizes?.[key];
      if (item && Object.keys(presets[key]).every(field => Number.isFinite(item[field]) && item[field] >= 24 && item[field] <= 190)) {
        sizes[key] = item;
      }
    }
    if (!saved.sizes && Number.isFinite(saved.width)) sizes.study = {...presets.study, width:clamp(saved.width,30,62)};
    const flags = Object.fromEntries(Object.entries(saved).filter(([name, value]) =>
      ['editor','cpu','board','memory','beginner'].includes(name) && typeof value === 'boolean'));
    return { ...defaults, ...flags, preset, sizes };
  } catch { return defaults; }
}
const storeKey = 'academy8086.workbench.projects.v1';
const memoryDefault = 0x10030;
const empty: Setup = { registers: {}, memory: [] };
const historyLimit = 600;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const message = (reason: unknown) => reason instanceof Error ? reason.message : String(reason);

function loadProjects(): Project[] {
  try {
    const value = JSON.parse(localStorage.getItem(storeKey) ?? '[]');
    return Array.isArray(value) ? value.filter(p => typeof p?.name === 'string' && typeof p?.source === 'string') : [];
  } catch { return []; }
}
function memoryText(setup: Setup) {
  return setup.memory.map(([address, byte]) => hex(address, 5) + '=' + hex(byte)).join('\n');
}
function registerText(setup: Setup) {
  return Object.entries(setup.registers).map(([name, value]) => name.toUpperCase() + '=' + hex(value, 4)).join('\n');
}
function parseAssignments(text: string, callback: (key: string, value: string) => void) {
  for (const line of text.split(/[\n,]+/).map(line => line.trim()).filter(Boolean)) {
    const [key, value, extra] = line.split('=');
    if (!key || !value || extra !== undefined) throw new Error('初始条件应写成 名称=十六进制值');
    callback(key.trim(), value.trim());
  }
}
function addressLine(entry: Entry) {
  return hex(entry.instructionCs, 4) + ':' + hex(entry.instructionIp, 4);
}

function repeatLabel(entry: Entry) {
  if (entry.repeatIteration === null) return '';
  if (!entry.repeatIteration) return ' · REP 零次 · 完成';
  return ' · REP 第 ' + entry.repeatIteration + ' 次 · ' + (entry.repeat ? '待继续' : '完成');
}
const LogEvents = memo(function LogEvents({ item }: { item: Entry }) {
  const counts = new Map<Access['kind'], number>();
  for (const { kind } of item.access) counts.set(kind, (counts.get(kind) ?? 0) + 1);
  const failed = item.access.some(access => access.ioLanes?.some(lane => lane.outcome === 'rejected' || lane.outcome === 'unmapped'));
  return <small className="log-events">{failed && <span data-kind="error">I/O 异常</span>}
    {[...counts].map(([kind, count]) => <span key={kind} data-kind={kind}>{accessNames[kind]}{count > 1 && ' ×' + count}</span>)}
    {!failed && <span data-kind={item.repeat ? 'pending' : 'complete'}>{item.repeat ? '迭代中' : '指令完成'}</span>}</small>;
});

function runningState(state: Probe | undefined) {
  return !!state && ['ready', 'paused'].includes(state.status);
}
const phaseLabels: Record<string, string> = {
  ready: '已装载', paused: '已暂停', halted: 'HLT 停机', complete: '到达程序末尾',
  error: '执行错误', unsupported: '未接入的端口',
};

interface WorkspaceProps {
  request?: Launch;
  onActivity?: (entry: RunRecord) => void;
  returnToLesson?: () => void;
}

export function Workspace({ request, onActivity, returnToLesson }: WorkspaceProps = {}) {
  const [view, setView] = useState<View>('editor');
  const [legacy, setLegacy] = useState(false);
  const [joint, setJoint] = useState(false);
  const [jointLayout, setJointLayout] = useState(readJointLayout);
  const [hardwareData, setHardwareData] = useState(loadHardware);
  const profile = hardwareData.active;
  const circuit = useMemo(() => activeCircuit(profile), [profile]);
  const [hardwareLab, setHardwareLab] = useState(false);
  const [animation, setAnimation] = useState(true);
  const [animationSpeed, setAnimationSpeed] = useState(1);
  const [effects, setEffects] = useState<Motion['effects']>('full');
  const [motionCommand, setMotionCommand] = useState<Motion['command']>({ revision: 0, action: 'replay' });
  const [maxPane, setMaxPane] = useState<'editor' | 'board' | 'cpu' | 'memory' | 'log'>();
  const [jointPackage, setJointPackage] = useState(false);
  const [jointFull, setJointFull] = useState(false);
  const [showFetch, setShowFetch] = useState(false);
  const [replay, setReplay] = useState<Replay>();
  const [playing, setPlaying] = useState(false);
  const [playingBus, setPlayingBus] = useState(false);
  const timingOnly = useRef(false);
  const replayRef = useRef<Replay | undefined>(undefined);
  const [layout, setLayout] = useState<'split' | 'wide'>('split');
  const [name, setName] = useState('memory-read-write.asm');
  const [source, setSource] = useState(defaultSource);
  const [seed, setSeed] = useState(memoryText(defaultSetup));
  const [initialRegs, setInitialRegs] = useState(registerText(defaultSetup));
  const [parallel, setParallel] = useState(false);
  const [projects, setProjects] = useState(loadProjects);
  const [lesson, setLesson] = useState<Lesson>();
  const [loadedLesson, setLoadedLesson] = useState<Lesson>();
  const [breakpoints, setBreakpoints] = useState<ReadonlySet<number>>(new Set());
  const breakRef = useRef(breakpoints);
  breakRef.current = breakpoints;
  const [build, setBuild] = useState<Build>();
  const [probe, setProbe] = useState<Probe>();
  const [history, setHistory] = useState<Entry[]>([]);
  const [picked, setPicked] = useState<number>();
  const [eventIndex, setEventIndex] = useState(-1);
  const [phase, setPhase] = useState<Phase>('T3');
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [notice, setNotice] = useState('');
  const [memError, setMemError] = useState('');
  const [followMemory, setFollowMemory] = useState(true);
  const [speed, setSpeed] = useState(135);
  const memoryAddress = useRef(memoryDefault);
  const following = useRef(true);
  const runId = useRef(0);
  const busyRef = useRef(false);
  const breakpointStop = useRef<number | null>(null);
  const fileControl = useRef<HTMLInputElement>(null);
  const handled = useRef<Launch | undefined>(undefined);
  const activeLaunch = useRef<Launch | undefined>(undefined);
  const lastExternal = useRef<Entry | undefined>(undefined);
  const latestEntry = history.at(-1);
  const recordedEntry = picked === undefined ? latestEntry : history.find(item => item.sequence === picked);
  const entry = replay?.entry ?? recordedEntry;
  const stage = replay?.events[replay.cursor];
  const event = replay ? stage?.access : entry?.access[eventIndex];
  const framePhase = stage?.phase ?? phase;
  const committedFrame = useMemo(() => !replay && event && entry
    ? accessFrame(entry, eventIndex, framePhase, circuit) : undefined,
    [replay, event, entry, eventIndex, framePhase, circuit]);
  const visibleFrame = stage ?? committedFrame;
  const boardFrame = visibleFrame?.frame;
  const participants = visibleFrame?.activeChips.filter(ref => isParticipating(ref,event)) ?? [];
  const liveChips = new Set(participants);
  const displayProbe = replay ? replayProbe(replay) : probe;
  const canStep = !!replay || runningState(probe);
  const motion = useMemo<Motion>(() => ({
    key: [profile.id, profile.kind, profile.base, entry?.sequence, replay?.cursor, eventIndex, framePhase].join(':'),
    speed: animationSpeed, playing: animation, command: motionCommand, effects,
  }), [profile,entry?.sequence,replay?.cursor,eventIndex,framePhase,animationSpeed,animation,motionCommand,effects]);
  const sizes = jointLayout.sizes[jointLayout.preset];
  const observed = useMemo(() => history.flatMap(item => item.access.filter(access => access.kind.startsWith('io'))), [history]);
  const showPackage = joint ? jointPackage : view === 'package';
  const diagnostics = build?.diagnostics ?? [];
  const isHistorical = picked !== undefined && picked !== latestEntry?.sequence;
  const snapshotLabel = replay ? '教学回放 · 本步执行前'
    : isHistorical ? '实时状态 · 第 ' + (latestEntry?.sequence ?? 0) + ' 步' : undefined;

  useEffect(() => { try { localStorage.setItem(storeKey, JSON.stringify(projects)); } catch { /* storage quota */ } }, [projects]);
  useEffect(() => () => { runId.current++; }, []);

  useEffect(() => persistHardware(profile, hardwareData.saved), [profile, hardwareData.saved]);
  useEffect(() => { try { localStorage.setItem(layoutKey, JSON.stringify(jointLayout)); } catch { /* storage quota */ } }, [jointLayout]);
  useEffect(() => {
    if (!jointFull) return;
    function leave(event: KeyboardEvent) { if (event.key === 'Escape') setJointFull(false); }
    window.addEventListener('keydown', leave);
    return () => window.removeEventListener('keydown', leave);
  }, [jointFull]);

  function changeReplay(value?: Replay) {
    replayRef.current = value;
    setReplay(value);
  }
  function resizeJoint(field: keyof Sizes, value: number) {
    setJointLayout(layout => ({ ...layout, sizes: {...layout.sizes,
      [layout.preset]: {...layout.sizes[layout.preset], [field]: value} } }));
  }
  function motionAction(action: Motion['command']['action']) {
    if (action === 'frame') setAnimation(false);
    else setAnimation(true);
    setMotionCommand(previous => ({revision: previous.revision + 1, action}));
  }
  function available() {
    return !busyRef.current && !running && !playing && !playingBus;
  }
  function pause(label = '已暂停') {
    runId.current++;
    setRunning(false);
    setPlaying(false);
    setPlayingBus(false);
    setAnimation(false);
    setNotice(label);
  }
  function markBusy(on: boolean) { busyRef.current = on; setBusy(on); }
  function invalidate() {
    changeReplay(); setPlaying(false); setPlayingBus(false); setPhase('T3'); setAnimation(true);
    setBuild(undefined); setProbe(undefined); setHistory([]); setPicked(undefined); setEventIndex(-1);
    breakpointStop.current = null;
    lastExternal.current = undefined;
    setNotice('请编译并装载当前程序。');
  }
  function showEntry(item: Entry, recorded = false) {
    setPicked(recorded ? item.sequence : undefined);
    const primary = item.access.findIndex(candidate => candidate.kind === 'write' || candidate.kind.startsWith('io-'));
    const read = item.access.findIndex(candidate => candidate.kind === 'read');
    setEventIndex(primary >= 0 ? primary : read >= 0 ? read : showFetch ? item.access.findIndex(candidate => candidate.kind === 'fetch') : -1);
    setPhase('T3');
  }
  function setFollow(value: boolean) { following.current = value; setFollowMemory(value); }
  function toggleBreakpoint(line: number) {
    if (line < 1) return;
    setBreakpoints(previous => {
      const next = new Set(previous);
      if (next.has(line)) next.delete(line);
      else next.add(line);
      return next;
    });
  }
  function readSetup() {
    const config: Setup = { registers: {}, memory: [], parallelPort: parallel };
    parseAssignments(initialRegs, (key, value) => {
      const register = key.toLowerCase() as keyof Setup['registers'];
      const word = parseHex(value, 0xffff);
      if (register === 'flags') config.flags = word;
      else config.registers[register] = word;
    });
    parseAssignments(seed, (key, value) => config.memory.push([locationOf(key), parseHex(value, 255)]));
    return config;
  }
  function installSource(value: string, filename: string, config: Setup, from?: Lesson) {
    activeLaunch.current = undefined;
    setSource(value); setName(filename); setSeed(memoryText(config)); setInitialRegs(registerText(config));
    setParallel(!!config.parallelPort); setLoadedLesson(from); setBreakpoints(new Set());
    setFollow(true); memoryAddress.current = config.memory[0]?.[0] ?? memoryDefault;
    invalidate(); setView('editor');
  }

  async function openFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || !available()) return;
    markBusy(true);
    try {
      if (file.size > 384_000) throw new Error('文件超过 384 KB');
      const buffer = await file.arrayBuffer();
      let text: string;
      try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); }
      catch { text = new TextDecoder('gb18030').decode(buffer); }
      installSource(text, file.name, empty);
    } catch (reason) { setNotice(message(reason)); }
    finally { markBusy(false); }
  }
  async function save() {
    if (!available()) return;
    markBusy(true);
    try {
      const path = await bridge.save(source, name);
      if (!path) return;
      const fileName = path.split(/[\\/]/).at(-1) ?? name;
      setName(fileName);
      setProjects(items => [...items.filter(p => p.name !== fileName), { name: fileName, source }]);
      setNotice('已保存 ' + path);
    } catch (reason) { setNotice(message(reason)); }
    finally { markBusy(false); }
  }

  async function compile(value: string, config: Setup, address = memoryAddress.current, board = profile) {
    if (!available()) return undefined;
    markBusy(true); invalidate();
    try {
      const result = await bridge.compile(value, {...config, ppi: board.kind === 'ppi' ? {base:board.base,switches:board.switches} : undefined}, address);
      setBuild(result);
      setProbe(result.state ?? undefined);
      setNotice(result.state ? '已装载 ' + result.imageLength + ' 字节 · ' + result.format : '汇编失败，查看汇编诊断。');
      return result.state ?? undefined;
    } catch (reason) { setNotice(message(reason)); return undefined; }
    finally { markBusy(false); }
  }

  function completeInstruction(item: Entry | null, after: Probe, pausedInFlight = false) {
    if (item) {
      setHistory(items => [...items.slice(-(historyLimit - 1)), item]);
      showEntry(item);
      if (item.access.some(candidate => candidate.kind !== 'fetch')) lastExternal.current = item;
      onActivity?.({ id: activeLaunch.current?.id ?? 'program:' + name, title: activeLaunch.current?.title ?? name,
        kind: activeLaunch.current ? 'lab' : 'program', at: Date.now(),
        status: phaseLabels[after.status] ?? after.status });
    }
    changeReplay();
    setProbe(after);
    if (after.note) setNotice(after.note);
    else if (!runningState(after)) setNotice(phaseLabels[after.status] ?? after.status);
    else if (item) setNotice((pausedInFlight ? '已暂停 · 在途步骤已完成 ' : '已执行 ') + addressLine(item)
      + (item.line ? ' · 第 ' + item.line + ' 行' : '') + repeatLabel(item));
    return after;
  }

  async function followAccess(window: Probe, address: number | undefined) {
    if (!following.current || address === undefined) return window;
    memoryAddress.current = address;
    if (((address - window.memoryStart) & 0xfffff) < window.memory.length) return window;
    try { return await bridge.probe(address); }
    catch (reason) { setMemError(message(reason)); return window; }
  }

  async function chooseJointEvent(index: number) {
    if (!available() || replayRef.current) return;
    setEventIndex(index);
    const selected = entry?.access[index];
    if (!probe || !available() || !selected || (selected.kind !== 'read' && selected.kind !== 'write')) return;
    markBusy(true);
    try { setProbe(await followAccess(probe, selected.address)); }
    finally { markBusy(false); }
  }

  async function executeOne(stageCycles = false) {
    if (busyRef.current) return undefined;
    const pending = replayRef.current;
    if (pending) return completeInstruction(pending.entry, pending.after);
    markBusy(true);
    const commandRun = runId.current;
    try {
      const result = await bridge.step(memoryAddress.current);
      const item = result.entry;
      const firstAddress = item?.access.find(candidate => candidate.kind === 'read' || candidate.kind === 'write')?.address;
      const after = await followAccess(result.state, firstAddress);
      if (item && probe && stageCycles) {
        const examined = prepareReplay(item, probe, after, showFetch, circuit);
        if (examined.events[0]?.phase) {
          changeReplay(examined); setPicked(undefined);
          setNotice(runId.current === commandRun
            ? '已取得真实执行结果。当前正在回放总线阶段，状态面板显示本步执行前快照。'
            : '已暂停 · 在途步骤已完成，当前显示本步执行前快照。');
          return undefined;
        }
      }
      return completeInstruction(item, after, commandRun !== runId.current);
    } catch (reason) { setNotice(message(reason)); return undefined; }
    finally { markBusy(false); }
  }

  async function advanceCircuit(granularity: 'phase' | 'cycle') {
    if (busyRef.current || running) return;
    const pending = replayRef.current;
    if (!pending) {
      if (playing && timingOnly.current) { setPlaying(false); return; }
      if (runningState(probe)) {
        const line = probe?.nextLine;
        if (playing && !probe?.repeating && line && breakpointStop.current !== line && breakRef.current.has(line)) {
          breakpointStop.current = line;
          pause('断点 · 第 ' + line + ' 行');
          return;
        }
        breakpointStop.current = null;
        await executeOne(true);
      }
      return;
    }
    const next = nextCursor(pending, granularity);
    const item = pending.events[next];
    if (!item?.phase) {
      completeInstruction(pending.entry, pending.after);
      if (timingOnly.current) setPlaying(false);
      return;
    }
    markBusy(true);
    try {
      const memory = item.access && (item.kind === 'read' || item.kind === 'write') ? item.access.address : undefined;
      const commandRun = runId.current;
      const after = await followAccess(pending.after, memory);
      if (commandRun === runId.current) changeReplay({ ...pending, after, cursor: next });
    } finally { markBusy(false); }
  }

  useEffect(() => {
    if (!playing || busy) return;
    if (!canStep) { setPlaying(false); return; }
    const phaseDelay = replay?.events[replay.cursor]?.phase && effects !== 'off' ? 1850 / animationSpeed : 0;
    const timer = setTimeout(() => void advanceCircuit('phase'), Math.max(160, speed * 2, phaseDelay));
    return () => clearTimeout(timer);
  }, [playing, busy, replay, probe, speed, effects, animationSpeed]);

  useEffect(() => {
    if (!playingBus) return;
    const next = phases[phases.indexOf(phase) + 1];
    const timer = setTimeout(() => next ? setPhase(next) : setPlayingBus(false), 600);
    return () => clearTimeout(timer);
  }, [playingBus, phase]);

  function selectPhase(value: Phase) {
    if (busy || running || playing || replayRef.current) return;
    setPlayingBus(false);
    setPhase(value);
  }

  function toggleBusPlayback() {
    if (playing || playingBus) { pause(); return; }
    if (!available() || !event) return;
    if (replayRef.current) {
      timingOnly.current = true;
      setAnimation(true);
      setPlaying(true);
    } else {
      if (phase === 'T4') setPhase('T1');
      setPlayingBus(true);
    }
  }

  async function run(current: Probe) {
    const id = ++runId.current;
    setPicked(undefined); setRunning(true); setAnimation(true); setNotice('正在执行');
    try {
      let next: Probe | undefined = replayRef.current ? await executeOne() : current;
      let resume = breakpointStop.current;
      breakpointStop.current = null;
      let budget = 2000;
      while (id === runId.current && runningState(next) && budget-- > 0) {
        const line: number | null | undefined = next?.nextLine;
        if (line && !next?.repeating && line !== resume && breakRef.current.has(line)) {
          breakpointStop.current = line;
          setNotice('断点 · 第 ' + line + ' 行');
          break;
        }
        resume = null;
        next = await executeOne();
        if (next && runningState(next)) await sleep(speed);
      }
      if (budget <= 0 && id === runId.current) setNotice('已在 2000 次执行后暂停，可以继续运行。');
    } finally {
      if (id === runId.current) {
        setRunning(false);
        if (['board', 'bus'].includes(activeLaunch.current?.target ?? '') && lastExternal.current) {
          showEntry(lastExternal.current, true);
        }
      }
    }
  }

  function applyHardware(next: HardwareSelection, loadDemo = false) {
    if (!available()) return;
    setHardwareData(value => ({...value, active:next}));
    setJoint(true); setJointPackage(false); setHardwareLab(false); setMaxPane(undefined);
    if (loadDemo) {
      const program = ppiDemo(next.base);
      installSource(program, '8255-mode-zero.asm', defaultSetup);
      void compile(program, defaultSetup, memoryDefault, next);
    } else if (build?.state) {
      try { void compile(source,readSetup(),memoryAddress.current,next); }
      catch (reason) { invalidate(); setNotice(message(reason)); }
    } else invalidate();
  }

  function commandCompile() {
    try { void compile(source, readSetup()); }
    catch (reason) { setNotice(message(reason)); }
  }
  async function reset() {
    if (!available()) return;
    markBusy(true);
    try {
      const reset = await bridge.reset(memoryAddress.current);
      changeReplay(); setPlaying(false); setPlayingBus(false); lastExternal.current = undefined; setPhase('T3');
      setProbe(reset); setHistory([]); setPicked(undefined); setEventIndex(-1); breakpointStop.current = null;
      setNotice('寄存器、内存与外设已重置到本次装载的初始状态。');
    } catch (reason) { setNotice(message(reason)); }
    finally { markBusy(false); }
  }
  async function jump(query: string) {
    if (!available()) { setMemError('请暂停程序后定位地址'); return; }
    if (!probe) { setMemError('请先编译并装载程序'); return; }
    markBusy(true);
    try {
      const address = locationOf(query);
      setMemError('');
      memoryAddress.current = address;
      setFollow(false);
      const current = await bridge.probe(address);
      if (replayRef.current) changeReplay({ ...replayRef.current, after: current });
      else setProbe(current);
    } catch (reason) { setMemError(message(reason)); }
    finally { markBusy(false); }
  }

  async function useLesson(item: Lesson, action: 'edit' | 'run' | 'step') {
    if (!available()) return;
    const config = item.initialization ?? empty;
    const value = item.original + (item.original.endsWith('\n') ? '' : '\n');
    installSource(value, item.id + '.asm', config, item);
    if (action !== 'edit' && item.readiness === 'run') {
      const initial = await compile(value, config);
      if (initial && action === 'run') void run(initial);
      if (initial && action === 'step') await executeOne();
    }
  }
  useEffect(() => {
    if (!request || handled.current === request || busyRef.current || running) return;
    handled.current = request;
    setLegacy(false);
    const requested = request;
    setJoint(requested.target === 'joint'); setJointFull(false);
    async function launch() {
      const value = requested.example?.original ?? requested.source;
      if (value === undefined) {
        if (requested.target !== 'joint') setView(requested.target);
        onActivity?.({ id: requested.id, title: requested.title, kind: 'lab', at: Date.now(), status: '已打开' });
        return;
      }
      const setup = requested.example?.initialization ?? requested.setup ?? empty;
      installSource(value, (requested.example?.id ?? requested.id) + '.asm', setup, requested.example);
      activeLaunch.current = requested;
      if (requested.action === 'edit' || requested.example && requested.example.readiness !== 'run') return;
      if (requested.target !== 'joint') setView(requested.target);
      const initial = await compile(value, setup);
      if (!initial) return;
      if (requested.action === 'step') await executeOne();
      else if (requested.action === 'run') await run(initial);
    }
    void launch();
  }, [request, busy, running]);
  const locked = busy || running || playing || playingBus;
  const activeMemory = event && ['read', 'write'].includes(event.kind) ? event.address : undefined;
  const memoryEntry = replay ? (event && activeMemory !== undefined ? { ...replay.entry, access: [event] } : undefined) : entry;
  const prefetchCount = entry?.access.filter(access => access.kind === 'fetch').length ?? 0;
  const segment = event && ({ Stack: 'ss', Extra: 'es', Code: 'cs', Data: 'ds' } as const)[event.segment as 'Stack' | 'Extra' | 'Code' | 'Data'];
  const segmentBase = segment && entry ? entry.before[segment] << 4 : undefined;
  const logicalOffset = segmentBase !== undefined && activeMemory !== undefined ? (activeMemory - segmentBase) & 0xfffff : undefined;
  const currentExplainer = visibleFrame?.phase
    ? ({ T1: '地址上总线，ALE 为 8282 提供锁存控制。', T2: '切换总线方向并建立读写控制。',
         T3: '本教学拍传递数据。', T4: '释放本次读写命令，结束当前周期。' })[visibleFrame.phase]
    : entry ? instructionKind(entry) === 'alu' ? '运算数送入 ALU，结果与相关 FLAGS 来自 MartyPC。'
      : instructionKind(entry) === 'transfer' ? '数据经 CPU 内部通路传送。仅有预取时不会点亮操作数总线。'
      : '查看选中执行事件及前后状态。' : '';

  const status = running ? '运行中' : busy ? '处理中' : probe ? phaseLabels[probe.status] ?? probe.status : '等待编译';

  return <main className={'workspace' + (jointFull ? ' joint-fullscreen' : '')}>
    <header className="workspace-top"><div className="bench-brand"><div aria-hidden>86</div><strong>8086 Academy</strong></div>
      <nav aria-label="工作区"><button aria-pressed={!legacy && !joint} onClick={() => { setLegacy(false); setJoint(false); setJointFull(false); }}>汇编工作台</button>
        <button aria-pressed={joint && !legacy} onClick={() => { setLegacy(false); setJoint(true); }}>联合调试</button>
        <button aria-pressed={legacy} disabled={locked || !!replay} onClick={() => { setLegacy(true); setJointFull(false); }}>固定读实验</button></nav>
      <span className="platform">JWasm 2.21 · MASM　/　MartyPC Intel8086</span>
      {returnToLesson && <button className="bench-return" onClick={returnToLesson}>← 返回上次知识点</button>}</header>
    {legacy && <div className="legacy-window"><FixedReadLab /></div>}
    <div className="bench-shell" hidden={legacy}>
      <div className="bench-toolbar" aria-label="程序控制">
        <div className="file-buttons"><button disabled={locked} onClick={() => installSource('', 'program.asm', empty)}><Icon name="file" size={14}/>新建</button>
          <button disabled={locked} onClick={() => fileControl.current?.click()}><Icon name="folder" size={14}/>打开文件</button>
          <button disabled={locked} onClick={save}><Icon name="save" size={14}/>保存</button>
          <input type="file" accept=".asm,.s,.txt" ref={fileControl} onChange={openFile} hidden /></div>
        <div className="run-buttons">
          <button className="bench-primary" disabled={locked || !source.trim()} onClick={commandCompile}><Icon name="compile" size={14}/>编译并装载</button>
          <button disabled={locked || !canStep} onClick={() => { breakpointStop.current = null; void executeOne(); }}><Icon name="step" size={14}/>单步</button>
          <button disabled={locked || !canStep} onClick={() => probe && void run(probe)}><Icon name="run" size={14}/>运行</button>
          <button disabled={!running && !playing && !playingBus} onClick={() => pause()}><Icon name="pause" size={14}/>暂停</button>
          <button disabled={locked || !probe} onClick={reset}><Icon name="reset" size={14}/>重置</button>
        </div>
        <label className="speed-select">步速<select aria-label="连续运行速度" value={speed} disabled={running}
          onChange={e => setSpeed(Number(e.target.value))}><option value={135}>学习</option><option value={45}>快速</option><option value={375}>慢速</option></select></label>
        <button disabled={locked || !!replay} onClick={() => setHardwareLab(true)}>硬件实验室</button>
        <span className="workspace-status" data-state={busy || running ? "busy" : probe?.status} data-testid="bench-status">{status}</span>
      </div>
      {hardwareLab && <HardwareLab current={profile} saved={hardwareData.saved} circuit={circuit}
        source={source} built={!!build?.state} observed={observed} parallel={parallel} close={() => setHardwareLab(false)}
        apply={applyHardware} demo={value => applyHardware(value, true)}
        save={value => setHardwareData(data => ({...data,saved:[...data.saved.filter(item=>item.name!==value.name),value].slice(-16)}))} />}
      {joint && <div className="joint-tools">
        <label>布局 <select aria-label="布局预设" value={jointLayout.preset}
          onChange={event => { setMaxPane(undefined); setJointLayout(layout => ({...layout,preset:event.target.value as Preset})); }}>
          {Object.entries(presetNames).map(([id,name]) => <option key={id} value={id}>{name}</option>)}</select></label>
        <button onClick={() => { setMaxPane(undefined); setJointLayout(layout => ({...layout,editor:true,cpu:true,board:true,memory:true,
          sizes:{...layout.sizes,[layout.preset]:presets[layout.preset]}})); }}>恢复默认布局</button>
        <label>放大 <select aria-label="最大化面板" value={maxPane ?? ''} onChange={event => {
          const pane = (event.target.value || undefined) as typeof maxPane;
          if (pane && pane !== 'log') setJointLayout(layout => ({...layout,[pane]:true}));
          setMaxPane(pane);
        }}>
          <option value="">原布局</option><option value="editor">编辑器</option><option value="board">电路</option>
          <option value="cpu">寄存器</option><option value="memory">内存与堆栈</option><option value="log">执行日志</option></select></label>
        <button onClick={() => setJointLayout(value => ({ ...value, beginner: !value.beginner }))}>{jointLayout.beginner ? '初学者模式' : '工程调试模式'}</button>
        {(['editor', 'cpu', 'board', 'memory'] as const).map((key, i) =>
          <button key={key} aria-pressed={jointLayout[key]} onClick={() => setJointLayout(value => ({ ...value, [key]: !value[key] }))}>
            {['编辑器', '寄存器', '电路', '内存'][i]}</button>)}
        <button aria-pressed={jointFull} onClick={() => setJointFull(value => !value)}>{jointFull ? '退出全屏' : '全屏实验'}</button>
        <span>布局自动保存</span>
      </div>}
      <div className={'workspace-main ' + (joint ? 'joint-grid' + (jointLayout.beginner ? ' joint-beginner' : '') +
        (!jointLayout.board ? ' joint-no-board' : '') + (!jointLayout.editor && !jointLayout.cpu ? ' joint-no-left' : '') +
        (!jointLayout.editor ? ' joint-no-editor' : '') + (!jointLayout.cpu ? ' joint-no-cpu' : '') +
        (!jointLayout.memory ? ' joint-no-memory' : '') + (maxPane ? ' maximize-' + maxPane : '') : layout === 'wide' ? 'workspace-focus' : '')}
        style={joint ? {
          '--joint-width': sizes.width + '%', '--edit-fr': sizes.editor * (100 - sizes.bottom) / 100 + 'fr',
          '--cpu-fr': (100-sizes.editor) * (100 - sizes.bottom) / 100 + 'fr',
          '--bottom-fr': sizes.bottom + 'fr', '--log-width': sizes.log + '%', '--wave-height': sizes.wave + 'px',
        } as CSSProperties : undefined}>
        {joint && <>
          <Splitter name="拖动调节电路宽度" axis="x" value={sizes.width} min={30} max={62}
            className="joint-column-split" resize={value => resizeJoint('width',value)} />
          <Splitter name="调整编辑器与寄存器" axis="y" value={sizes.editor * (100-sizes.bottom)/100} min={24} max={64}
            className="joint-editor-split" resize={value => resizeJoint('editor',clamp(value * 100/(100-sizes.bottom),34,67))} />
          <Splitter name="调整上方工作区和内存" axis="y" value={100-sizes.bottom} min={54} max={78}
            className="joint-bottom-split" resize={value => resizeJoint('bottom',100-value)} />
        </>}
        <aside className="bench-sidebar">
          <h2>项目文件</h2><button className="file-current" title={name}>{name}</button>
          {projects.filter(p => p.name !== name).map(p => <button disabled={locked} key={p.name}
            onClick={() => installSource(p.source, p.name, empty)}>{p.name}</button>)}
          <h2>实验目录</h2>
          <button disabled={locked} onClick={() => installSource(defaultSource, 'memory-read-write.asm', defaultSetup)}>SRAM 读改写</button>
          <button disabled={locked} onClick={() => installSource(portSource, 'parallel-loopback.asm', { ...empty, parallelPort: true })}>LPT 端口读回</button>
          <button onClick={() => setView('course')}>老师课件例题</button>
          <details className="initial-settings"><summary>装载初始条件</summary>
            <label>寄存器<textarea aria-label="初始寄存器" rows={3} value={initialRegs} disabled={locked}
              onChange={e => { setInitialRegs(e.target.value); invalidate(); }} placeholder="DS=1000" /></label>
            <label>内存字节<textarea aria-label="初始内存" rows={4} value={seed} disabled={locked}
              onChange={e => { setSeed(e.target.value); invalidate(); }} placeholder="10030=5A" /></label>
            <label className="checkbox"><input type="checkbox" checked={parallel} disabled={locked}
              onChange={e => { setParallel(e.target.checked); invalidate(); }} /> MartyPC LPT · 0378h</label>
          </details>
          <button className="layout-button" onClick={() => setLayout(value => value === 'split' ? 'wide' : 'split')}>
            {layout === 'split' ? '专注布局' : '并排布局'}</button>
        </aside>
        <div className="workspace-center">
          <nav className="bench-tabs" aria-label="实验面板">
            {views.map(([key, label]) => <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}
            {layout === 'wide' && <button onClick={() => setLayout('split')}>显示状态面板</button>}
          </nav>
          <div className="workspace-view joint-editor" hidden={joint ? !jointLayout.editor : view !== 'editor'}>
            <section className="bench-panel editor-panel">
              <header className="panel-bar"><strong><Icon name="file" size={15}/>{name}</strong><span>点行号左边缘或按 F9 设置断点</span>
                {loadedLesson && <button disabled={locked} onClick={() => useLesson(loadedLesson, 'edit')}>恢复课件原文</button>}</header>
              <AssemblyEditor source={source} onChange={value => { setSource(value); invalidate(); }}
                breakpoint={toggleBreakpoint} breakpoints={breakpoints} activeLine={entry?.line}
                nextLine={displayProbe?.nextLine} diagnostics={diagnostics} locked={locked} />
              {loadedLesson && <div className="editor-origin">{loadedLesson.file} · 第 {loadedLesson.page} 页
                <button onClick={() => { setLesson(loadedLesson); setJoint(false); setJointFull(false); setView('course'); }}>课件上下文</button></div>}
              <div className="problems"><strong>汇编诊断</strong>
                {diagnostics.length ? diagnostics.map((d, index) => <div key={index} className={d.error ? 'error' : ''}>
                  {d.line && <b>第 {d.line} 行 </b>}{d.message}</div>) : <span>　{build ? '没有汇编诊断' : '等待编译'}</span>}</div>
            </section>
          </div>
          <div className="workspace-view" hidden={joint || view !== 'course'}><CourseLibrary selected={lesson}
            choose={setLesson} load={useLesson} notice={setNotice} /></div>
          <div className="workspace-view" hidden={joint || view !== 'cpu'}><CpuFlow entry={entry} port={!isHistorical && !replay ? displayProbe?.portValue : undefined} /></div>
          <div className="workspace-view" hidden={joint || view !== 'bus'}><EventChooser entry={entry} eventIndex={stage?.cycle ?? eventIndex} choose={chooseJointEvent} disabled={locked || !!replay} />
            <BusPanel event={event} frame={boardFrame} setPhase={selectPhase} entry={entry} circuit={circuit}
              playing={playing || playingBus} togglePlay={toggleBusPlayback} phaseLocked={busy || running || playing || !!replay}
              playLocked={busy || running} /></div>
          <div className="workspace-view joint-board" hidden={joint ? !jointLayout.board : view !== 'board' && view !== 'package'}>
            {joint && <div className="joint-controls">
              <button disabled={locked || !canStep} onClick={() => void advanceCircuit('phase')}>电路单步</button>
              <button disabled={locked || !canStep} onClick={() => void advanceCircuit('cycle')}>周期单步</button>
              <button disabled={busy || running || playingBus || !canStep} onClick={() => {
                if (playing) pause();
                else { timingOnly.current = false; setAnimation(true); setPlaying(true); }
              }}>{playing ? '暂停回放' : '播放电路'}</button>
              <label><input type="checkbox" checked={showFetch} disabled={!!replay || locked} onChange={evt => setShowFetch(evt.target.checked)} />预取</label>
              {showPackage && <button onClick={() => setJointPackage(false)}>返回电路</button>}
            </div>}
            {!showPackage && joint && <div className="joint-controls signal-controls" aria-label="信号传播控制">
              <label>传播速度 <select aria-label="传播速度" value={animationSpeed} onChange={event => setAnimationSpeed(Number(event.target.value))}>
                <option value={0.5}>慢速</option><option value={1}>正常</option><option value={2}>快速</option></select></label>
              <label>效果 <select aria-label="动画效果" value={effects} onChange={event => setEffects(event.target.value as Motion['effects'])}>
                <option value="full">完整</option><option value="low">精简</option><option value="off">减少动态效果</option></select></label>
              <button disabled={!entry} onClick={() => setAnimation(value => !value)}>{animation ? '暂停信号' : '继续信号'}</button>
              <button disabled={!entry || effects === 'off'} onClick={() => motionAction('frame')}>单帧</button>
              <button disabled={!entry || effects === 'off'} onClick={() => motionAction('replay')}>重播信号</button>
            </div>}
            {joint && !showPackage && <SignalLegend />}
            {joint && !showPackage && entry && !event && (instructionKind(entry) === 'alu' || /^\s*(?:MOV|XCHG|CBW|CWD|LEA)\b/i.test(entry.instruction)) && !entry.access.some(access => access.kind !== 'fetch') && <InternalPath entry={entry} motion={motion} />}
            {joint && !showPackage && displayProbe?.ppi && profile.kind === 'ppi' && <PpiMonitor state={displayProbe.ppi} base={profile.base} snapshotLabel={snapshotLabel} />}
            {!showPackage && !replay && <EventChooser entry={entry} eventIndex={eventIndex} choose={chooseJointEvent} disabled={locked} />}
            {joint && boardFrame && <details className="joint-wave"><summary>T1–T4 波形 · 教学模型</summary>
              <Waveform frame={boardFrame} setPhase={selectPhase} />
              <Splitter name="调整时序图高度" axis="y" value={Math.round((sizes.wave-70)/1.2)} min={0} max={100}
                resize={value => resizeJoint('wave',70+value*1.2)} /></details>}
            <BoardPanel key={profile.id + ':' + profile.kind} circuit={circuit} boardId={profile.kind === 'min' ? '' : profile.id} motion={joint && !showPackage ? motion : undefined} packageOnly={showPackage} event={event} frame={boardFrame} activeChips={joint ? liveChips : undefined}
              setPackage={show => joint ? setJointPackage(show) : setView(show ? 'package' : 'board')} />
          </div>
          <div className="workspace-view" hidden={joint || view !== 'log'}>
            <section className="bench-panel execution-log"><header className="panel-bar"><strong>执行日志</strong>
              <span>最近 {history.length} 条 · 选择记录查看指令和总线</span></header>
              <div className="log-scroll">
                {[...history].reverse().map(item => <button key={item.sequence} disabled={locked || !!replay} onClick={() => showEntry(item, true)}>
                  <code>#{item.sequence}</code><code>{addressLine(item)}</code><span>{item.line ? '第 ' + item.line + ' 行' : '未映射'}</span>
                  <strong>{item.instruction}{repeatLabel(item)}</strong><LogEvents item={item}/></button>)}
              </div></section></div>
        </div>
        <aside className="bench-right" aria-label="状态面板">
          <CpuPanel state={displayProbe} entry={replay ? undefined : entry}
            snapshotLabel={isHistorical ? '历史寄存器 · 第 ' + entry?.sequence + ' 步' : snapshotLabel} formatControl={joint}
            split={joint ? sizes.flags : undefined} resize={value => resizeJoint('flags',value)} />
          <div className={joint ? 'joint-bottom' : 'classic-memory'}>
          <MemoryPanel state={displayProbe} entry={memoryEntry} build={build} jump={jump} error={memError} current={activeMemory} staged={!!replay} snapshotLabel={snapshotLabel} />
          <label className="follow-memory"><input type="checkbox" checked={followMemory} onChange={e => setFollow(e.target.checked)} />
            跟随执行地址 {isHistorical && '· 内存为当前状态，记录见访问记录'}</label>
          {joint && <>
            <Splitter name="调整内存与执行日志宽度" axis="x" value={100-sizes.log} min={52} max={76} className="joint-log-split"
              resize={value => resizeJoint('log',100-value)} />
            <section aria-label="联合执行日志" className="bench-panel joint-log"><header className="panel-bar"><strong>执行日志</strong></header>
              <div className="log-scroll">{[...history].reverse().map(item =>
                <button key={item.sequence} disabled={locked || !!replay} onClick={() => showEntry(item,true)}>
                  <code>#{item.sequence} {addressLine(item)}</code><strong>{item.instruction}{repeatLabel(item)}</strong>
                  <LogEvents item={item}/>
                </button>)}</div></section>
          </>}
          </div>
        </aside>
      </div>
      <footer className="bench-timeline" aria-label="执行时间轴">
        <header><strong>执行时间轴</strong><span data-testid="history-count">{latestEntry?.sequence ?? 0} 步</span>
          {entry && <code data-testid="current-entry">{addressLine(entry)} · {entry.line ? '第 ' + entry.line + ' 行 · ' : ''}{entry.instruction}{repeatLabel(entry)}</code>}
          <span data-testid="sync-stage">{replay ? '教学回放 · 指令前快照（本步）' : isHistorical ? '历史记录 · 内存和堆栈为实时状态'
            : probe?.repeating ? 'MartyPC · REP 迭代边界' : 'MartyPC 指令边界'}</span>
          {isHistorical && <button disabled={locked} onClick={() => latestEntry && showEntry(latestEntry)}>返回最新</button>}</header>
        {joint && entry && <div className="joint-events" aria-label="指令事件">
          <strong>{event ? accessNames[event.kind] : instructionKind(entry) === 'alu' ? 'ALU 运算' : '指令执行'}</strong>
          {event && <code>{hexh(event.address, event.kind.startsWith('io') ? 4 : 5)} · {hexh(event.value, event.width * 2)}</code>}
          {visibleFrame?.cycle !== undefined && <span data-testid="sync-cycle">周期 {visibleFrame.cycle + 1} / {entry.access.length} · {framePhase} · 教学时序</span>}
          {entry.access.length > 0 && <span>{entry.access.filter(access => access.kind !== 'fetch').length} 操作数或 I/O · {prefetchCount} BIU 预取（独立活动）</span>}
          {visibleFrame && !jointLayout.beginner && <span title={visibleFrame.activeNets.join(', ')}>
            {participants.join(' / ')} · {visibleFrame.activeNets.length} 网络</span>}
          {visibleFrame?.observed && !jointLayout.beginner && <code title="MartyPC 原始周期记录">核心 · {visibleFrame.observed.busState} · #{visibleFrame.observed.tick}</code>}
          {!replay && visibleFrame && <div aria-label="选择教学时序">{(['T1', 'T2', 'T3', 'T4'] as const).map(value =>
            <button disabled={locked} key={value} aria-pressed={phase === value} onClick={() => setPhase(value)}>{value}</button>)}</div>}
          {event && event.kind !== 'fetch' && framePhase !== 'T1' && framePhase !== 'T4' &&
            <span>{boardFrame?.paths.join(' → ')}</span>}
          {jointLayout.beginner && <small>{currentExplainer}
            {logicalOffset !== undefined && logicalOffset <= 0xffff && segmentBase !== undefined
              ? ' ' + hexh(segmentBase, 5) + ' + ' + hexh(logicalOffset, 4) + ' → ' + hexh(activeMemory!, 5) : ''}</small>}
        </div>}
        <div className="timeline-items">
          {history.slice(-32).map(item => <button aria-pressed={entry?.sequence === item.sequence} key={item.sequence}
            disabled={locked || !!replay} onClick={() => showEntry(item, true)} title={addressLine(item) + ' · ' + item.instruction}>
            <b>#{item.sequence}</b> {item.instruction.trim().split(/\s+/)[0]}{repeatLabel(item)}</button>)}
          {history.length === 0 && !replay && <span>编译后用单步或运行填充时间轴。</span>}
        </div>
        <p className="bench-notice" data-state={diagnostics.some(d => d.error) ? "error" : probe?.status} role="status">{notice || '打开课件例题，或直接修改并编译当前程序。'}</p>
      </footer>
    </div>
  </main>;
}
