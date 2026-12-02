import { boardIndex, memoryBoard } from './board.ts';
import type { Frame } from './experiment.ts';
import { kindNames, type Selection } from './interaction.ts';
import { endpointKey, indexCircuit, type Circuit, type Endpoint, type PinDefinition, type Source } from './model.ts';
import { directions } from './PackageView.tsx';

const activeLevel = { low: '低有效', high: '高有效', level: '逻辑电平 / 编码' };
const direction = { 'one-way': '单向', 'two-way': '双向', supply: '电源分配' };

function Reference({ source }: { source: Source }) {
  return <div className="source"><div>{source.title}</div>
    <a href={source.url} target="_blank" rel="noreferrer">{source.location} ↗</a></div>;
}

interface Props {
  circuit?: Circuit; chip: string; selection: Selection; select: (selection: Selection) => void;
  expanded: ReadonlySet<string>; toggleBus: (id: string) => void;
  trace: () => void; openPackage: () => void; frame?: Pick<Frame, 'phase' | 'signals'>; issues: readonly string[];
}

export function Inspector({ circuit = memoryBoard, chip, selection, select, expanded, toggleBus, trace, openPackage, frame, issues }: Props) {
  const index = circuit === memoryBoard ? boardIndex : indexCircuit(circuit);
  const picked = selection.type === 'pin' ? selection.endpoint : undefined;
  const instance = index.instances.get(picked?.ref ?? chip)!;
  const pin = picked && instance.part.pins.find(pin => pin.number === picked.pin);
  const net = selection.type === 'net' ? index.nets.get(selection.id) :
    picked ? index.byPin.get(endpointKey(picked)) : undefined;
  const bus = selection.type === 'bus' ? index.buses.get(selection.id) : undefined;
  const nc = picked && index.noConnects.get(endpointKey(picked));
  const state = net && frame?.signals[net.id];
  const pickedKey = picked && endpointKey(picked);
  function pinLink(endpoint: Endpoint, known?: PinDefinition) {
    const next = index.instances.get(endpoint.ref)!;
    const terminal = known ?? next.part.pins.find(pin => pin.number === endpoint.pin)!;
    return <button className="endpoint" key={endpointKey(endpoint)} data-endpoint={endpointKey(endpoint)}
      onClick={() => select({ type: 'pin', endpoint })}>
      <span><b>{endpoint.ref}.{endpoint.pin}</b> <strong>{terminal.name}</strong></span>
      <small>{known ? directions[terminal.direction] : next.part.model}</small>
    </button>;
  }
  return <aside className="inspector" aria-label="电路检查器">
    <div className="side-heading"><h2>检查器</h2><span className="small-mono">NETLIST</span></div>
    <div className="inspector-body">
      <div className="selectors">
        <label>器件<select aria-label="选择器件" value={chip} onChange={e => select({ type: 'chip', id: e.target.value })}>
          {circuit.instances.map(item => <option key={item.ref} value={item.ref}>{item.ref} · {item.part.model}</option>)}
        </select></label>
        <label>网络<select aria-label="查找网络" value={net?.id ?? ''} onChange={e => {
          if (e.target.value) select({ type: 'net', id: e.target.value });
        }}>
          <option value="">选择一条信号…</option>
          {circuit.nets.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select></label>
      </div>
      {pin && picked && <section className="inspect-section">
        <p className="kicker">引脚 {picked.ref}.{pin.number}</p>
        <h3>{pin.name}</h3><p>{instance.part.model} · {instance.part.package}</p>
        <div className="badges"><span>{directions[pin.direction]}</span><span>{activeLevel[pin.polarity]}</span></div>
        <p className="detail">{pin.description}</p>
        {nc && <p className="detail">有意留空 · {nc}</p>}
      </section>}
      {net && <section className="inspect-section">
        <p className="kicker">{kindNames[net.kind]}网络 · {net.width} 位</p>
        <h3 data-testid="selected-net">{net.name}</h3>
        <p>{direction[net.direction]} · {activeLevel[net.polarity]}</p>
        <div className="net-state"><span>{frame ? `${frame.phase} · 教学模型` : '实验状态'}</span>
          <b data-logic={state}>{state ?? (frame ? '本周期未建模' : '等待运行')}</b></div>
        <div className="action-row">
          <button onClick={trace}>追踪网络</button>
          {pin && <button onClick={openPackage}>查看封装</button>}
        </div>
        <div className="endpoint-list" aria-label="网络对端">
          {net.terminals.filter(target => endpointKey(target) !== pickedKey).map(target => pinLink(target))}
          {net.external && <div className="external">板外 · {net.external}</div>}
        </div>
        <Reference source={net.source} />
        {pin && <Reference source={instance.part.source} />}
      </section>}
      {pin && !net && <section className="inspect-section"><div className="net-state">
        <span>实验状态</span><b>无板级网络</b></div><Reference source={instance.part.source} /></section>}
      {bus && <section className="inspect-section">
        <p className="kicker">{kindNames[bus.kind]}总线 · {bus.width} 位</p><h3>{bus.name}</h3>
        <div className="action-row"><button onClick={() => toggleBus(bus.id)}>{expanded.has(bus.id) ? '收起位线' : '展开位线'}</button>
          <button onClick={trace}>追踪总线</button></div>
        <div className="bit-list">{[...bus.bits].reverse().map(id => <button key={id}
          onClick={() => select({ type: 'net', id })}>{index.nets.get(id)!.name}</button>)}</div>
      </section>}
      {selection.type === 'chip' && <section className="inspect-section">
        <p className="kicker">器件 {instance.ref} · {instance.part.package}</p><h3>{instance.part.model}</h3>
        <p className="detail">{instance.role}</p>
        <div className="action-row"><button onClick={openPackage}>查看封装</button></div>
        <Reference source={instance.part.source} />
        <div className="endpoint-list" aria-label="器件引脚">
          {instance.part.pins.map(pin => pinLink({ ref: instance.ref, pin: pin.number }, pin))}
        </div>
      </section>}
    </div>
    <div className={`erc ${issues.length ? 'invalid' : ''}`} data-testid="erc">
      <span /> {issues.length ? `${issues.length} 项接线异常` : '网表校验通过'}
      {issues.length ? <details><summary>详情</summary>{issues.map(issue => <div key={issue}>{issue}</div>)}</details> :
        <small>{circuit.instances.length} 器件 · {circuit.nets.length} 网络</small>}
    </div>
  </aside>;
}
