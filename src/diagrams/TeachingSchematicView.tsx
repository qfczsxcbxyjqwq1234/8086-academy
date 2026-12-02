import { useState } from 'react';

type Layer = 'address' | 'data' | 'control';
type Phase = 0 | 1 | 2 | 3;
const phases = [
  { name: 'T1', title: '输出并锁存地址', detail: 'AD0–AD7 承载 30h。ALE 脉冲使 8282 采集地址，低位地址随后保留在 Q 端。', levels: 'ALE 脉冲 · RD# 1 · DEN# 1' },
  { name: 'T2', title: '释放复用线并启动读', detail: 'AD 线转入数据用途。RD# 有效，DEN# 使能收发器。DT/R 为接收方向。', levels: 'RD# 0 · DEN# 0 · DT/R 0' },
  { name: 'T3', title: '存储器返回数据', detail: '低字节 RAM 驱动 5Ah，经 8286 的 B 端传至 A 端。在就绪条件满足时，CPU 采样数据。', levels: 'RD# 0 · DEN# 0 · READY 1' },
  { name: 'T4', title: '撤销控制并释放数据线', detail: '读选通信号和收发器使能撤销。存储器及收发器退出驱动，低位地址在下次锁存前仍保留。', levels: 'RD# 释放 · DEN# 释放' },
];
const layers: Record<Layer, string> = { address: '地址', data: '数据', control: '控制' };
const nets: ReadonlyArray<{ id: string; layer: Layer; d: string; phases: Phase[] }> = [
  { id: 'ad-address', layer: 'address', d: 'M238 232H283V155H370', phases: [0] },
  { id: 'latched-address', layer: 'address', d: 'M534 155H622V210H735', phases: [0, 1, 2, 3] },
  { id: 'ad-data', layer: 'data', d: 'M238 232H283V325H370', phases: [2] },
  { id: 'system-data', layer: 'data', d: 'M534 325H638V265H735', phases: [2] },
  { id: 'ale', layer: 'control', d: 'M238 184H320V218H370', phases: [0] },
  { id: 'rd', layer: 'control', d: 'M238 347H307V463H683V326H735', phases: [1, 2] },
  { id: 'direction', layer: 'control', d: 'M238 380H341V375H370', phases: [1, 2] },
  { id: 'enable', layer: 'control', d: 'M238 410H351V405H370', phases: [1, 2] },
];

function Device({ x, y, width, height, name, role }: {
  x: number; y: number; width: number; height: number; name: string; role: string;
}) {
  return (
    <g className="schematic-device">
      <rect x={x} y={y} width={width} height={height} rx="10" />
      <path d={`M${x + 12} ${y + 12}h${width - 24}`} />
      <text x={x + width / 2} y={y + 37} textAnchor="middle" className="device-name">{name}</text>
      <text x={x + width / 2} y={y + 57} textAnchor="middle" className="device-role">{role}</text>
    </g>
  );
}

export function TeachingSchematicView() {
  const [phase, setPhase] = useState<Phase>(0);
  const [enabled, setEnabled] = useState<Record<Layer, boolean>>({ address: true, data: true, control: true });
  const info = phases[phase];

  return (
    <section className="diagram-panel" aria-label="8086 最小模式存储器读连接图">
      <div className="diagram-toolbar">
        <div className="segmented" aria-label="读周期阶段">
          {phases.map(({ name }, index) => (
            <button key={name} aria-pressed={phase === index} onClick={() => setPhase(index as Phase)}>{name}</button>
          ))}
        </div>
        <div className="layer-controls" aria-label="信号层">
          {(Object.keys(layers) as Layer[]).map(layer => (
            <button key={layer} className={`layer-toggle ${layer}`} aria-pressed={enabled[layer]}
              onClick={() => setEnabled({ ...enabled, [layer]: !enabled[layer] })}>
              <span aria-hidden="true" />{layers[layer]}
            </button>
          ))}
        </div>
      </div>
      <div className="schematic-stage drawing-scroll">
        <svg className="schematic-drawing" viewBox="0 0 940 507" role="img" aria-label="偶地址低字节读，AD0–AD7 连接 8282 锁存器及 8286 收发器">
          <defs>
            <pattern id="schematic-grid" width="18" height="18" patternUnits="userSpaceOnUse">
              <circle cx="1" cy="1" r="0.9" fill="#26354a" />
            </pattern>
            <marker id="data-arrow" markerWidth="6" markerHeight="6" refX="5.4" refY="3" orient="auto-start-reverse">
              <path d="M0 0L6 3L0 6z" fill="#61e4ac" />
            </marker>
          </defs>
          <rect width="940" height="507" fill="url(#schematic-grid)" />
          <text x="52" y="43" className="board-overline">最小模式 · 偶地址低字节 · 局部连接</text>
          <text x="52" y="68" className="board-address">1000:0030 → 10030h</text>
          <Device x={57} y={113} width={181} height={331} name="8086" role="中央处理器" />
          <Device x={370} y={82} width={164} height={161} name="8282" role="低 8 位地址锁存" />
          <Device x={370} y={259} width={164} height={177} name="8286" role="低 8 位双向收发" />
          <Device x={735} y={125} width={156} height={270} name="RAM" role="低字节存储器组" />
          {(Object.keys(layers) as Layer[]).map(layer => (
            <g key={layer} data-layer={layer} className={`net-layer ${layer}`} visibility={enabled[layer] ? 'visible' : 'hidden'}>
              {nets.filter(net => net.layer === layer).map(net => (
                <path key={net.id} data-net={net.id} d={net.d}
                  className={`net ${net.phases.includes(phase) ? 'net-active' : ''}`}
                  markerStart={layer === 'data' && phase === 2 ? 'url(#data-arrow)' : undefined} />
              ))}
              {layer === 'address' && <g className="net-label">
                <text x="315" y="145">AD[7:0]</text>
                <text x="550" y="144">A[7:0]</text>
                <text x="637" y="236">{phase === 0 ? '30h' : '30h · 已锁存'}</text>
                <text x="381" y="160">D</text><text x="524" y="160" textAnchor="end">Q</text>
                <path d="M658 210V192H708" className="net" strokeDasharray="4 3" />
                <circle cx="658" cy="210" r="3.3" />
                <text x="709" y="193" textAnchor="end" className="omitted-label">A0 → 选通</text>
                <text x="748" y="215" className="port-label">A[7:1] → 地址</text>
              </g>}
              {layer === 'data' && <g className="net-label">
                <text x="546" y="315">D[7:0]{phase === 2 ? ' · 5Ah' : ''}</text>
                <text x="379" y="330">A</text><text x="524" y="330" textAnchor="end">B</text>
              </g>}
              {layer === 'control' && <g className="net-label">
                <text x="227" y="189" textAnchor="end">ALE</text>
                <text x="227" y="351" textAnchor="end">RD#</text>
                <text x="227" y="385" textAnchor="end">DT/R</text>
                <text x="227" y="414" textAnchor="end">DEN#</text>
                <text x="382" y="222">STB</text>
                <text x="382" y="381">T</text>
                <text x="382" y="409">OE#</text>
                <text x="746" y="332">OE#</text>
                <text x="544" y="453">RD#</text>
              </g>}
            </g>
          ))}
          {(enabled.address || enabled.data) && <g className="port-label">
            <circle cx="283" cy="232" r="4" fill={phase === 2 && enabled.data ? '#61e4ac' : '#70b5ff'} />
            <text x="227" y="236" textAnchor="end">AD[7:0]</text>
          </g>}
          {enabled.data && <g className="port-label"><text x="746" y="270">D[7:0]</text></g>}
          <g className="omitted-label">
            <text x="385" y="201">OE# 固定有效</text>
            <text x="746" y="371">CE# · 译码部分省略</text>
          </g>
        </svg>
      </div>
      <div className="phase-explainer" aria-live="polite">
        <span className="phase-code">{info.name}</span>
        <div><h2>{info.title}</h2><p>{info.detail}</p></div>
        <span className="signal-levels">{info.levels}</span>
      </div>
      <p className="schematic-note">
        省略 A[19:8] 路由及其锁存、上半数据组、BHE#/A0 选通逻辑、M/IO 译码、时钟复位和 READY 接线。
        CE# 假定已正确译码。仅用 8282 展示 A[7:0] 的锁存，其中 A0 供字节组选择。教学相位按就绪读周期展示。
      </p>
    </section>
  );
}
