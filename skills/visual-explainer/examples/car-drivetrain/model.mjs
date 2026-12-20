// How a car's engine and gearbox work together — mechanism kit example.
// One vehicle model drives every number: engine kinematics, cylinder pressure, gear ratios,
// road load, traction and torque-converter behavior. Nothing quoted in the text is hand-typed.

export const meta = {
  kit: 'mechanism',
  id: 'ice-drivetrain',
  title: 'How a car engine and gearbox work together',
  summary: 'A four-stroke petrol engine turns fuel into crankshaft torque; the clutch, gearbox and final drive trade that torque for speed at the wheels. Step through each stroke, follow the torque to the road, and see what changes with the gear you pick. Click any part to inspect it.',
  audience: 'Curious drivers and engineers without a mechanical-engineering background',
  misconception: 'Gears make the engine more powerful. They don\'t: power passes through the gearbox almost unchanged (minus a few % friction). Gears only trade **torque** for **wheel speed**, so the engine can stay in the narrow rpm band where it makes its torque.',
  scenarios: [
    { id: 'cruise', label: 'How it works: cruising in 3rd', description: 'Watch one cylinder complete its four strokes, then follow the torque through clutch, gearbox and final drive to the tyre.' },
    { id: 'gears', label: 'What if: 1st gear vs 5th gear', tone: 'blue', description: 'Same engine, same 3,500 rpm, same full throttle. 1st gear gives 3.7× the push of 5th — enough to break traction.' },
    { id: 'shift', label: 'What if: shifting 2nd → 3rd', tone: 'violet', description: 'A full-throttle upshift at 6,000 rpm, slowed down: clutch out, synchronizer, dog engagement, clutch in.' },
    { id: 'lugging', label: 'What if: lugging vs redline', tone: 'red', description: 'Flooring it in 5th at 1,100 rpm versus revving 2nd to the limiter: why power, not torque, decides acceleration.' },
    { id: 'automatic', label: 'What if: manual clutch vs automatic', tone: 'teal', description: 'Pulling away with a slipping friction clutch versus a torque converter that multiplies torque — and wastes some of it as heat.' },
  ],
  assumptions: [
    'One cylinder of a 2.0 L inline-4 is drawn; the other three are identical and fire 180° apart (firing order 1-3-4-2).',
    'Cylinder pressure is an idealized Otto cycle (polytropic n = 1.3, Wiebe burn from 350° to 400°). Its combustion factor is solved so indicated torque equals brake torque plus a standard friction model; real pressure traces differ in detail.',
    'Full-throttle torque curve, gear ratios, final drive, tyre size, mass and drag are typical for a 2.0 L compact car, not a specific model.',
    'Driveline efficiency is a constant 92%. Traction limit uses static front-axle load (60% of weight, μ = 1.0) and ignores weight transfer.',
    'The torque converter uses a constant K-factor and a linear torque-ratio curve; the automatic scenario reuses the manual\'s gear ratios so only the coupling differs (real automatics use planetary gearsets).',
    'All motion is slowed about 167× (2,500 rpm shows as one stroke every 2 s). Shift timing is real-world (~0.5 s) but drawn slowly.',
  ],
  sources: [
    { title: 'Heywood, Internal Combustion Engine Fundamentals, 2nd ed. (ch. 2, 9, 13)', url: 'https://www.mheducation.com/highered/product/internal-combustion-engine-fundamentals-heywood/M9781260116106.html' },
    { title: 'Gillespie, Fundamentals of Vehicle Dynamics (SAE), ch. 2–3', url: 'https://www.sae.org/publications/books/content/r-114/' },
    { title: 'Naunheimer et al., Automotive Transmissions (Springer)', url: 'https://link.springer.com/book/10.1007/978-3-642-16214-5' },
  ],
};

// ───────────────────────── vehicle model
const R = Math.PI / 180, mod = (a, n) => ((a % n) + n) % n;
const ENG = { bore: 8.6, stroke: 8.6, rod: 14.5, cr: 10.5, cyl: 4, idle: 750, redline: 6500 };            // cm
const TQ = [[1000, 150], [1500, 168], [2000, 182], [2500, 193], [3000, 199], [3500, 200], [4000, 198], [4500, 192], [5000, 183], [5500, 170], [6000, 155], [6500, 138]];
const GEARS = [null, [11, 42], [20, 44], [25, 38], [27, 33], [40, 41], [38, 32]];                          // drive / driven teeth
const FD_Z = [17, 69];
const CAR = { m: 1400, cd: 0.30, area: 2.2, rho: 1.2, crr: 0.012, rw: 0.31, front: 0.6, mu: 1.0, eta: 0.92, g: 9.81 };
const TC = { K: 174, trStall: 2.0, coupling: 0.85 };                                                     // torque converter
const SLOW = 2500 * 6 / 90;                                                                              // display slow-motion factor
const CENTER = 75;                                                                                       // gearbox shaft spacing, px

const ratio = g => (g ? GEARS[g][1] / GEARS[g][0] : 0);
const FD = FD_Z[1] / FD_Z[0];
const tqAt = rpm => { if (rpm <= TQ[0][0]) return TQ[0][1] * Math.max(0, rpm / TQ[0][0]); for (let i = 1; i < TQ.length; i++) if (rpm <= TQ[i][0]) { const [a, ta] = TQ[i - 1], [b, tb] = TQ[i]; return ta + (tb - ta) * (rpm - a) / (b - a); } return TQ[TQ.length - 1][1]; };
const kw = (T, rpm) => T * rpm * 2 * Math.PI / 60 / 1000;
const wheelRpmAt = kmh => kmh / 3.6 / (2 * Math.PI * CAR.rw) * 60;
const kmhAt = wheelRpm => wheelRpm / 60 * 2 * Math.PI * CAR.rw * 3.6;
const roadLoad = kmh => { const v = kmh / 3.6; return 0.5 * CAR.rho * CAR.cd * CAR.area * v * v + CAR.crr * CAR.m * CAR.g; };
const GRIP = CAR.mu * CAR.m * CAR.g * CAR.front;
const fmep = rpm => 0.97 + 0.15 * (rpm / 1000) + 0.05 * (rpm / 1000) ** 2;                               // bar, SI-engine friction correlation
const VD = Math.PI / 4 * ENG.bore ** 2 * ENG.stroke, VC = VD / (ENG.cr - 1), AREA = Math.PI / 4 * ENG.bore ** 2;   // cc, cm²
const torqueFromMep = bar => bar * 1e5 * VD * ENG.cyl * 1e-6 / (4 * Math.PI);
const vol = th => { const r = ENG.stroke / 2, L = ENG.rod, a = th * R; return VC + AREA * (r * (1 - Math.cos(a)) + L - Math.sqrt(L * L - (r * Math.sin(a)) ** 2)); };
const burn = th => (th < 350 ? 0 : 1 - Math.exp(-5 * ((Math.min(th, 400) - 350) / 50) ** 3));
const core = (th, pin, k) => pin * ((VC + VD) / vol(th)) ** 1.3 * (1 + k * burn(th));
function pressure(th, pin, k) {
  th = mod(th, 720);
  if (th < 180) return pin;
  if (th < 500) return core(th, pin, k);
  if (th < 540) { const p5 = core(500, pin, k); return 1.05 + (p5 - 1.05) * (1 - (th - 500) / 40) ** 2; }
  return 1.08;
}
const indicatedWork = (pin, k) => { let w = 0; for (let t = 0; t < 720; t += 0.5) w += pressure(t + 0.25, pin, k) * (vol(t + 0.5) - vol(t)); return w; };   // bar·cc
const solve = (f, lo, hi) => { for (let i = 0; i < 60; i++) { const mid = (lo + hi) / 2; if (f(mid) > 0) hi = mid; else lo = mid; } return (lo + hi) / 2; };
// Combustion factor: full throttle at 3,500 rpm must give brake torque + friction.
const FULL = { rpm: 3500, pin: 0.95 };
FULL.indTq = tqAt(FULL.rpm) + torqueFromMep(fmep(FULL.rpm));
const K_BURN = solve(k => torqueFromMep(indicatedWork(FULL.pin, k) / VD) - FULL.indTq, 0, 20);

// ───────────────────────── helpers for text
const n0 = v => Math.round(v).toLocaleString('en-US');
const n1 = v => (Math.round(v * 10) / 10).toLocaleString('en-US');
const n2 = v => v.toFixed(2);
const ord = g => ['N', '1st', '2nd', '3rd', '4th', '5th', '6th'][g];

/** Derive the full drivetrain state from a few inputs. */
function cond(o) {
  const g = o.gear ?? 0, rt = ratio(g);
  let wheelRpm, inRpm, rpm = o.rpm;
  if (o.kmh != null) { wheelRpm = wheelRpmAt(o.kmh); inRpm = g ? wheelRpm * FD * rt : (o.inRpm ?? 0); }
  else { inRpm = o.inRpm ?? rpm; wheelRpm = g ? inRpm / rt / FD : 0; }
  if (o.inRpm != null) inRpm = o.inRpm;
  rpm = rpm ?? inRpm;
  const kmh = kmhAt(wheelRpm);
  const avail = tqAt(rpm), engTq = o.engTq ?? avail;
  const clutchTq = o.clutchTq ?? (o.engagement === 0 ? 0 : engTq);
  const tr = o.tr ?? 1;
  const gearInTq = clutchTq * tr, gearOutTq = g ? gearInTq * rt : 0, wheelTq = gearOutTq * FD * CAR.eta;
  const force = wheelTq / CAR.rw, road = roadLoad(kmh);
  const accel = (Math.min(force, GRIP) - road) / CAR.m;
  return { g, rt, rpm, inRpm, wheelRpm, kmh, avail, engTq, clutchTq, tr, gearInTq, gearOutTq, wheelTq, force, road, accel, power: kw(engTq, rpm), load: engTq / avail };
}

/** Integrates shaft angles and turns a cond() into kit channels + panel. */
function makeSim() {
  const ang = { crank: 0, inShaft: 0, wheel: 0 }; let last = null; let drivePhase = 0;
  const ringPhase = 180 - 0.5 * 360 / FD_Z[1];
  return function frame(c, o = {}) {
    const prev = last ?? c;
    const rate = r => r * 6 / SLOW;                                           // display deg/s
    let dur = o.dur ?? 2200;
    if (o.strokes != null) { dur = o.strokes * 180 / rate((prev.rpm + c.rpm) / 2) * 1000; ang.crank += o.strokes * 180; }
    else ang.crank += rate((prev.rpm + c.rpm) / 2) * dur / 1000;
    ang.inShaft += rate((prev.inRpm + c.inRpm) / 2) * dur / 1000;
    ang.wheel += rate((prev.wheelRpm + c.wheelRpm) / 2) * dur / 1000;
    if (o.crankTo != null) ang.crank = o.crankTo;
    last = c;
    const g = o.showGear ?? c.g, [z1, z2] = GEARS[g || 3];
    const outShaft = -ang.wheel * FD, t2 = 360 / z2;
    const PHI = mod(90 - 90 * z1 / z2 - 0.5 * t2, t2);
    if (c.g) drivePhase = (PHI - outShaft) * z2 / z1 - ang.inShaft;           // keeps the engaged pair meshed
    const style = o.style ?? 'friction', slip = o.slip ?? (c.rpm > 0 && o.engagement != null && o.engagement < 1 ? Math.max(0, (c.rpm - c.inRpm) / c.rpm * 100) : 0);
    const flowTxt = { eng: `${n0(c.engTq)} Nm`, clutch: style === 'fluid' ? `×${n2(c.tr)} → ${n0(c.gearInTq)} Nm` : `${n0(c.clutchTq)} Nm`, gear: c.g ? `×${n2(c.rt)} → ${n0(c.gearOutTq)} Nm` : 'neutral: 0 Nm', final: `×${n2(FD)} ×${CAR.eta} → ${n0(c.wheelTq)} Nm` };
    const channels = {
      crank: +ang.crank.toFixed(3), inShaft: +ang.inShaft.toFixed(3), outShaft: +outShaft.toFixed(3), wheel: +ang.wheel.toFixed(3), drivePhase: +drivePhase.toFixed(3), ringPhase,
      rpm: +c.rpm.toFixed(1), speed: +c.kmh.toFixed(2), engTq: +c.engTq.toFixed(1), avail: +c.avail.toFixed(1), wheelTq: +c.wheelTq.toFixed(1), power: +c.power.toFixed(1), force: Math.round(c.force),
      inRpm: Math.round(c.inRpm), outRpm: Math.round(c.wheelRpm * FD), wheelRpm: Math.round(c.wheelRpm), gearOutTq: Math.round(c.gearOutTq), tr: +c.tr.toFixed(2),
      gear: c.g ? String(c.g) : 'N', gearIdx: c.g, z1, z2, gmod: +(2 * CENTER / (z1 + z2)).toFixed(3), gearActive: !!c.g,
      gearLabel: c.g ? `${ord(c.g)}: ${z2} ÷ ${z1} = ${n2(c.rt)} : 1` : 'Neutral — no pair locked', engagement: o.engagement ?? 1,
      couplingStyle: style, couplingName: style === 'fluid' ? 'Torque converter' : 'Clutch', slip: +slip.toFixed(1), lockup: !!o.lockup,
      clutchCap: style === 'fluid' ? (o.lockup ? 'locked: 0% slip' : `slip ${n0(slip)}% · torque ×${n2(c.tr)}`) : (o.engagement ?? 1) >= 1 ? 'clamped · 0 slip' : (o.engagement ?? 1) <= 0 ? 'released · open' : `slipping · ${n0(c.rpm - c.inRpm)} rpm`,
      load: o.loadKey ?? (c.load > 0.6 ? 'full' : 'part'), pvIdx: (o.loadKey ?? (c.load > 0.6 ? 'full' : 'part')) === 'full' ? 0 : 1,
      qEng: c.engTq, qClutch: c.gearInTq, qGear: c.gearOutTq, qWheel: c.wheelTq, qRoad: c.wheelTq,
      tEng: flowTxt.eng, tClutch: flowTxt.clutch, tGear: flowTxt.gear, tFinal: flowTxt.final,
      tRoad: `push ${n0(c.force)} N${c.force > GRIP ? ' > grip!' : ''}`, forceLabel: `push ${n0(c.force)} N · drag+rolling ${n0(c.road)} N`,
    };
    const rates = o.still ? {} : { crank: rate(c.rpm), inShaft: rate(c.inRpm), wheel: rate(c.wheelRpm), outShaft: -rate(c.wheelRpm) * FD };
    const net = Math.min(c.force, GRIP) - c.road;
    const panel = {
      facts: [
        { label: 'Engine', value: `${n0(c.rpm)} rpm` }, { label: 'Torque used', value: `${n0(c.engTq)} of ${n0(c.avail)} Nm` }, { label: 'Power', value: `${n1(c.power)} kW` },
        { label: 'Gear', value: c.g ? `${ord(c.g)} (${n2(c.rt)}:1)` : 'neutral' }, { label: 'Overall ratio', value: c.g ? `${n2(c.rt * FD)}:1` : '—' },
        { label: 'Speed', value: `${n1(c.kmh)} km/h` }, { label: 'Wheel torque', value: `${n0(c.wheelTq)} Nm` },
        { label: 'Net force', value: `${n0(net)} N`, tone: net < 0 ? 'amber' : undefined }, { label: 'Acceleration', value: `${n2(Math.max(-9, net / CAR.m))} m/s² (${n2(net / CAR.m / CAR.g)} g)` },
      ],
      tracks: [
        { label: 'Engine load', detail: 'torque used ÷ available at this rpm', tone: 'orange', progress: { value: Math.round(c.load * 100), total: 100 }, status: `${n0(c.load * 100)}%` },
        { label: 'Grip used', detail: `front tyres can push ≈ ${n0(GRIP)} N`, tone: c.force > GRIP ? 'red' : 'green', progress: { value: Math.round(Math.min(c.force, GRIP * 1.5)), total: Math.round(GRIP) }, status: c.force > GRIP ? 'wheelspin' : `${n0(c.force / GRIP * 100)}%`, statusTone: c.force > GRIP ? 'red' : undefined },
        { label: 'Engine rpm', detail: `idle ${ENG.idle} · redline ${n0(ENG.redline)}`, tone: c.rpm >= ENG.redline ? 'red' : 'blue', progress: { value: Math.round(c.rpm), total: ENG.redline } },
      ],
      alert: o.alert,
    };
    return { channels, rates, duration: Math.round(dur), panel };
  };
}

const gearTable = (rpm, cur) => ({
  title: `All six gears at ${n0(rpm)} rpm, full throttle`,
  columns: ['Gear', 'Teeth', 'Ratio', 'Speed', 'Wheel torque', 'Push'],
  rows: [1, 2, 3, 4, 5, 6].map(g => { const c = cond({ gear: g, rpm }); return [ord(g), `${GEARS[g][1]}/${GEARS[g][0]}`, `${n2(c.rt)}:1`, `${n0(c.kmh)} km/h`, `${n0(c.wheelTq)} Nm`, `${n0(c.force)} N`]; }),
  highlight: cur ? [cur - 1] : [],
  note: `Overall ratio = gear × final drive ${n2(FD)}. Push above ≈ ${n0(GRIP)} N spins the front tyres.`,
});

export default function build({ scenario }) {
  const frame = makeSim();
  const steps = [];
  const step = (id, c, o, text) => {
    const f = frame(c, o), ch = f.channels;
    // Examples use the same normalized channel values as the diagram; authored
    // learning is forwarded, including any step-specific summaries or changes.
    const learning = {
      ...(!steps.length ? { summary: `[[term:rpm|rpm]] counts turns per minute: ${n0(ch.rpm)} here. [[term:torque|Torque]] is turning effort, ${n1(ch.engTq)} Nm at the engine. A [[term:gear-ratio|gear ratio]] trades turning speed for torque on the way to the wheels.` } : {}),
      ...text.learning,
      terms: [
        { termId: 'rpm', purpose: 'Read the engine’s turning speed.', example: `Engine ${n0(ch.rpm)} rpm; gearbox input ${n0(ch.inRpm)} rpm.` },
        { termId: 'torque', purpose: 'Follow the turning effort from engine to wheels.', example: `Engine ${n1(ch.engTq)} Nm; wheels ${n1(ch.wheelTq)} Nm.` },
        { termId: 'power', purpose: 'Relate torque and turning speed to the rate of doing work.', example: `${n1(ch.power)} kW at ${n0(ch.rpm)} rpm.` },
        { termId: 'gear-ratio', purpose: 'Interpret the currently engaged pair.', example: ch.gearActive ? `${ch.z2} ÷ ${ch.z1} = ${n2(c.rt)}:1 in ${ord(c.g)} gear.` : 'Neutral: no gear pair is locked to the output shaft.' },
        { termId: 'force', purpose: 'Read the tyre’s push on the road.', example: `${n0(ch.force)} N at ${n1(ch.speed)} km/h.` },
        { termId: 'slip', purpose: ch.couplingStyle === 'fluid' ? 'Compare pump and turbine speed in the torque converter.' : 'Compare engine and gearbox speed across the friction clutch.', example: `${ch.couplingName}: ${n1(ch.slip)}% slip, torque ratio ×${n2(ch.tr)}.` },
        ...(text.learning?.terms || []),
      ],
    };
    const prior = steps.at(-1)?.channels;
    learning.changes = [...(learning.changes ?? []), ...(prior
      ? [prior.gear !== ch.gear ? `Selected gear changes from ${prior.gear} to ${ch.gear}; engine speed is ${n0(ch.rpm)} rpm and wheel torque ${n1(ch.wheelTq)} Nm.` : `Engine ${n0(prior.rpm)} → ${n0(ch.rpm)} rpm; road speed ${n1(prior.speed)} → ${n1(ch.speed)} km/h.`,
        `After the ${ch.couplingName}, gearbox input receives ${n1(ch.qClutch)} Nm with ${n1(ch.slip)}% coupling slip.`]
      : [`Initial model state: ${n1(ch.power)} kW, ${n1(ch.speed)} km/h and ${n1(ch.wheelTq)} Nm at the wheels.`])];
    learning.terms.push({ termId: 'road-speed', purpose: 'Distinguish vehicle motion from shaft turning speed.', example: `${n1(ch.speed)} km/h = ${n2(ch.speed / 3.6)} m/s.` });
    if ((o.focus ?? []).includes('clutch')) learning.terms.push({ termId: 'coupling', example: `${ch.couplingName}; ${n1(ch.slip)}% slip; torque ratio ×${n2(ch.tr)}.` });
    if ((o.focus ?? []).some(id => ['pinion', 'ring'].includes(id))) learning.terms.push({ termId: 'final-drive', example: `${FD_Z[1]} ÷ ${FD_Z[0]} = ${n2(FD)}:1.` });
    if ((o.focus ?? []).includes('cyl')) learning.terms.push({ termId: 'pressure', purpose: 'Read pressure in the cylinder; one bar equals 100,000 pascals.', example: `Model peak: ${n0(peak(FULL.pin))} bar at full throttle.` });
    if ((o.focus ?? []).includes('pv')) learning.terms.push({ termId: 'work', purpose: 'The enclosed pressure-volume loop represents work per cycle.', example: `${n0(wFull)} J full throttle; ${n0(wPart)} J cruise.` });
    steps.push({ operating: {...c}, id, phase: o.phase, title: text.title, explain: text.explain, why: text.why, learning, duration: f.duration, channels: ch, rates: f.rates, panel: f.panel, focus: o.focus ?? [], tables: o.tables });
  };

  // Part-throttle intake pressure is solved from the cruise load, so the small P-V loop is consistent too.
  const cruise = cond({ gear: 3, rpm: 2500, engTq: 0 });
  cruise.engTq = roadLoad(cruise.kmh) * CAR.rw / (cruise.rt * FD * CAR.eta);
  const cruiseC = cond({ gear: 3, rpm: 2500, engTq: cruise.engTq });
  const partInd = cruiseC.engTq + torqueFromMep(fmep(2500));
  const PIN_PART = solve(pin => torqueFromMep(indicatedWork(pin, K_BURN) / VD) - partInd, 0.05, 1);
  const pv = pin => { const pts = [], t = []; for (let th = 0; th <= 720; th += 5) { pts.push([+vol(th).toFixed(2), +pressure(th, pin, K_BURN).toFixed(2)]); t.push(th); } return { pts, t }; };
  const pvFull = pv(FULL.pin), pvPart = pv(PIN_PART);
  const pTable = pin => Array.from({ length: 72 }, (_, i) => +pressure(i * 10, pin, K_BURN).toFixed(2));
  const peak = pin => Math.max(...pTable(pin));
  const wFull = indicatedWork(FULL.pin, K_BURN) * 0.1, wPart = indicatedWork(PIN_PART, K_BURN) * 0.1;   // J per cylinder per cycle

  if (scenario === 'cruise') {
    const c = cruiseC;
    const ph = 'One cylinder, four strokes';
    step('overview', c, { phase: 'The setup', dur: 1200, crankTo: 0, still: true, focus: [] }, {
      title: `Cruising at ${n0(c.kmh)} km/h in 3rd gear, ${n0(c.rpm)} rpm`,
      explain: `A 2.0-litre four-cylinder engine turns at ${n0(c.rpm)} rpm. Holding ${n0(c.kmh)} km/h on a level road takes only **${n1(c.engTq)} Nm** of the ${n0(c.avail)} Nm the engine could make here — ${n0(c.load * 100)}% load. The throttle is nearly closed.`,
      why: 'Each crankshaft revolution here happens in 24 ms. The drawing is slowed about 167× so you can follow one cylinder through its cycle.',
    });
    step('intake', c, { phase: ph, strokes: 1, focus: ['cyl'] }, {
      title: 'Stroke 1 — Intake: the piston pulls in air and fuel',
      explain: `The intake valve (blue) opens and the piston falls from top dead centre, sweeping ${n0(VD)} cc. Because the throttle is almost shut, the cylinder fills at only **${n2(PIN_PART)} bar** — about a third of atmospheric pressure. Port injection has already mixed in fuel.`,
      why: 'A nearly closed throttle is how a petrol engine makes little torque: less air in, less fuel burned. Sucking against that vacuum also wastes work ("pumping loss").',
    });
    step('compression', c, { phase: ph, strokes: 1, focus: ['cyl', 'pv'] }, {
      title: 'Stroke 2 — Compression: squeeze the charge 10.5 : 1',
      explain: `Both valves are shut. The piston rises and squeezes the mixture from ${n0(VD + VC)} cc to ${n0(VC)} cc. Pressure climbs to about **${n1(pressure(345, PIN_PART, K_BURN))} bar** just before the spark, and the gas heats up.`,
      why: 'A higher compression ratio extracts more work from the same fuel, but too high and the mixture self-ignites ("knock") before the spark.',
    });
    step('power', c, { phase: ph, strokes: 1, focus: ['cyl', 'pv'] }, {
      title: 'Stroke 3 — Power: spark, burn, push',
      explain: `The spark plug fires at 15° before top dead centre. The flame takes about 50° of crank rotation to burn through the charge, and pressure peaks near **${n1(peak(PIN_PART))} bar** at ~20° after the top. That pressure shoves the piston down; the connecting rod turns the push into crankshaft torque.`,
      why: `This is the only stroke that makes work: about **${n0(wPart)} J** per cycle in this cylinder at this light load (${n0(wFull)} J at full throttle). The other three strokes cost work.`,
    });
    step('exhaust', c, { phase: ph, strokes: 1, focus: ['cyl'] }, {
      title: 'Stroke 4 — Exhaust: push the burnt gas out',
      explain: 'The exhaust valve opened near the bottom of the power stroke; most gas rushes out on its own ("blowdown"). The rising piston pushes out the rest at ~1.1 bar. Then the cycle repeats: 720° of crankshaft rotation per cycle.',
      why: 'Valve opening and closing are timed by the camshaft, which turns at half crank speed — one cam turn per 4-stroke cycle.',
    });
    step('firing', c, { phase: 'Crank and flywheel', strokes: 2, focus: ['cyl', 'crankshaft', 'tqplot'] }, {
      title: 'Four cylinders take turns: one power stroke every 180°',
      explain: `With firing order 1-3-4-2, some cylinder is always on its power stroke, so torque pulses overlap. The engine's ${n1(c.engTq)} Nm average reaches the crankshaft as a smoothed, slightly pulsing push, and a heavy flywheel evens it out further.`,
      why: `Engine torque depends on rpm. The blue curve shows the most this engine can make at each speed; the orange dot shows what it is making now (${n1(c.engTq)} Nm at ${n0(c.rpm)} rpm).`,
    });
    step('clutch', c, { phase: 'Torque path', focus: ['clutch', 'f-eng', 'f-clutch'] }, {
      title: 'Clutch: friction plates clamp engine to gearbox',
      explain: 'The flywheel, the clutch disc and the pressure plate are squeezed together by a diaphragm spring. With the pedal up the disc cannot slip, so the gearbox input shaft turns at exactly engine speed and carries the same torque.',
      why: 'The clutch is the only part that lets a running engine connect to a stationary car: it can slip on purpose while you pull away.',
    });
    step('gearbox', c, { phase: 'Torque path', focus: ['gear-drive', 'gear-driven', 'selector', 'f-gear'], tables: [gearTable(c.rpm, 3)] }, {
      learning: { summary: `The [[term:gear-ratio|gear ratio]] multiplies torque while reducing shaft speed. This pair sends ${n0(c.gearOutTq)} [[term:torque|Nm]] toward the final drive.` },
      title: `Gearbox in 3rd: ${GEARS[3][0]}-tooth gear drives a ${GEARS[3][1]}-tooth gear`,
      explain: `The small input gear has to turn ${n2(c.rt)} times for each turn of the output gear. Output shaft speed falls from ${n0(c.inRpm)} to ${n0(c.wheelRpm * FD)} rpm, while torque rises from ${n1(c.gearInTq)} to **${n1(c.gearOutTq)} Nm**. Power in = power out (minus friction).`,
      why: 'In a modern manual all six gear pairs are in mesh all the time; the gear lever only slides a collar that locks one driven gear to the output shaft. That is why you can shift without grinding.',
    });
    step('final', c, { phase: 'Torque path', focus: ['pinion', 'ring', 'f-final'] }, {
      title: `Final drive: ${FD_Z[0]}-tooth pinion turns a ${FD_Z[1]}-tooth ring gear`,
      explain: `A second, fixed reduction of ${n2(FD)} : 1 inside the differential. The wheels turn at ${n0(c.wheelRpm)} rpm and receive **${n0(c.wheelTq)} Nm** in total — ${n2(c.rt * FD * CAR.eta)}× what the crankshaft produced, after ${n0((1 - CAR.eta) * 100)}% friction loss.`,
      why: 'The differential also lets the left and right wheels turn at different speeds in a corner, while sharing the torque equally.',
    });
    step('wheel', c, { phase: 'At the road', focus: ['wheel', 'f-road', 'wtqplot'] }, {
      title: `At the tyre: ${n0(c.force)} N exactly balances drag and rolling resistance`,
      explain: `Wheel torque ÷ tyre radius (${CAR.rw} m) = **${n0(c.force)} N** of push. At ${n0(c.kmh)} km/h the car needs ${n0(roadLoad(c.kmh) - CAR.crr * CAR.m * CAR.g)} N against air drag plus ${n0(CAR.crr * CAR.m * CAR.g)} N against tyre rolling resistance, so speed stays constant.`,
      why: `Floor the pedal here and the engine could make ${n0(c.avail)} Nm, pushing ${n0(cond({ gear: 3, rpm: c.rpm }).force)} N: that difference is your acceleration reserve. The right-hand chart shows the reserve in every gear.`,
    });
  }

  if (scenario === 'gears') {
    const one = cond({ gear: 1, rpm: 3500 }), five = cond({ gear: 5, rpm: 3500 });
    step('setup', one, { phase: '1st gear', dur: 1200, crankTo: 0, still: true, loadKey: 'full' }, {
      title: 'Full throttle at 3,500 rpm — first in 1st gear',
      explain: `The engine makes its peak torque, **${n0(one.engTq)} Nm** (${n1(one.power)} kW), at 3,500 rpm. In 1st gear that engine speed means only **${n1(one.kmh)} km/h**.`,
      why: 'Keep an eye on the engine numbers: they stay identical in both gears. Only what happens after the gearbox changes.',
    });
    step('power-1', one, { phase: '1st gear', strokes: 2, focus: ['cyl', 'pv'], loadKey: 'full' }, {
      title: `Full-throttle combustion: ${n0(peak(FULL.pin))} bar peak`,
      explain: `With the throttle wide open the cylinder fills at ${FULL.pin} bar instead of ${n2(PIN_PART)}, so it burns about three times the fuel per cycle and peak pressure reaches **${n0(peak(FULL.pin))} bar**. Indicated work: ${n0(wFull)} J per cylinder per cycle.`,
      why: 'Compare the large P-V loop (full throttle) with the small one (cruise): the enclosed area is the work per cycle.',
    });
    step('gearbox-1', one, { phase: '1st gear', focus: ['gear-drive', 'gear-driven', 'f-gear'], tables: [gearTable(3500, 1)] }, {
      title: `1st gear: ${GEARS[1][0]} teeth drive ${GEARS[1][1]} — torque ×${n2(one.rt)}`,
      explain: `The gearbox multiplies ${n0(one.engTq)} Nm to ${n0(one.gearOutTq)} Nm, and the final drive takes it to **${n0(one.wheelTq)} Nm** at the wheels (overall ratio ${n2(one.rt * FD)} : 1).`,
      why: 'A big reduction means the wheels turn slowly but forcefully — exactly what you need to get 1,400 kg moving.',
    });
    step('road-1', one, { phase: '1st gear', focus: ['wheel', 'f-road', 'wtqplot'], alert: { tone: 'red', text: `Push ${n0(one.force)} N exceeds front-tyre grip of ≈ ${n0(GRIP)} N — the wheels spin (traction control would cut torque).` } }, {
      title: `${n0(one.force)} N of push — more than the tyres can hold`,
      explain: `${n0(one.wheelTq)} Nm ÷ ${CAR.rw} m = **${n0(one.force)} N**. The front tyres carry about ${n0(CAR.m * CAR.front)} kg and can transmit roughly ${n0(GRIP)} N, so acceleration is limited by grip to about **${n2((GRIP - one.road) / CAR.m)} m/s²** (${n2((GRIP - one.road) / CAR.m / CAR.g)} g).`,
      why: 'In 1st gear a modest engine already overpowers the tyres. That is why launch control and traction control exist.',
    });
    step('setup-5', five, { phase: '5th gear', dur: 900, focus: ['selector', 'gear-drive', 'gear-driven'], loadKey: 'full' }, {
      title: `Same engine, same 3,500 rpm — now in 5th at ${n0(five.kmh)} km/h`,
      explain: `In 5th the identical ${n0(five.engTq)} Nm at 3,500 rpm corresponds to **${n0(five.kmh)} km/h**, ${n1(five.kmh / one.kmh)}× faster than in 1st. The engine cannot tell the difference: same rpm, same torque, same ${n1(five.power)} kW.`,
      why: 'Gear choice decides how engine speed maps to road speed.',
    });
    step('gearbox-5', five, { phase: '5th gear', strokes: 2, focus: ['gear-drive', 'gear-driven', 'f-gear', 'f-final'], tables: [gearTable(3500, 5)], loadKey: 'full' }, {
      title: `5th gear: ${GEARS[5][0]} teeth drive ${GEARS[5][1]} — almost 1 : 1`,
      explain: `Torque is multiplied only ×${n2(five.rt)} in the gearbox, so the wheels get **${n0(five.wheelTq)} Nm** instead of ${n0(one.wheelTq)} Nm.`,
      why: 'Power is the same in both gears; 5th spends it on speed, 1st on force.',
    });
    step('compare', five, { phase: 'Compare', focus: ['wtqplot', 'wheel'] }, {
      title: `${n1(one.wheelTq / five.wheelTq)}× more push in 1st — at ${n1(five.kmh / one.kmh)}× less speed`,
      explain: `5th gear pushes **${n0(five.force)} N**; drag and rolling resistance at ${n0(five.kmh)} km/h already eat ${n0(five.road)} N, leaving ${n2(five.accel)} m/s². In 1st the push was grip-limited at ${n2(one.accel)} m/s². Same engine power, ${n1(one.accel / five.accel)}× the acceleration.`,
      why: 'The right-hand chart shows the full picture: each gear covers a band of speeds, low gears tall and short, high gears low and long. The top envelope is the best you can do at any speed.',
    });
  }

  if (scenario === 'shift') {
    const up = 6000, g2 = cond({ gear: 2, rpm: up });
    const coastDecel = r => roadLoad(g2.kmh) / CAR.m;
    const v1 = g2.kmh - coastDecel() * 0.15 * 3.6, v2 = v1 - coastDecel() * 0.2 * 3.6, v3 = v2 - coastDecel() * 0.15 * 3.6;
    const in3 = kmh => wheelRpmAt(kmh) * FD * ratio(3);
    const s1 = cond({ gear: 2, kmh: v1, rpm: up - 0.15 * 2600, engTq: 0, clutchTq: 0 });
    const s2 = cond({ gear: 0, kmh: v2, rpm: up - 0.25 * 2600, inRpm: (wheelRpmAt(v1) * FD * ratio(2)) * 0.99, engTq: 0, clutchTq: 0 });
    const s3 = cond({ gear: 0, kmh: v2, rpm: up - 0.35 * 2600, inRpm: in3(v2), engTq: 0, clutchTq: 0 });
    const s4 = cond({ gear: 3, kmh: v3, rpm: up - 0.4 * 2600, engTq: 0, clutchTq: 0 });
    const r3 = in3(v3), slipTq = 90;
    const s5 = cond({ gear: 3, kmh: v3, rpm: r3 + 120, engTq: 60, clutchTq: slipTq });
    const g3 = cond({ gear: 3, kmh: v3 });
    step('pull-2nd', g2, { phase: 'Accelerating in 2nd', strokes: 2, loadKey: 'full', focus: ['tach', 'wtqplot'] }, {
      title: `Full throttle in 2nd at ${n0(up)} rpm, ${n0(g2.kmh)} km/h`,
      explain: `The engine makes ${n0(g2.engTq)} Nm (${n1(g2.power)} kW); 2nd gear turns that into **${n0(g2.wheelTq)} Nm** at the wheels and ${n2(g2.accel)} m/s² of acceleration. The tachometer is approaching the ${n0(ENG.redline)} rpm redline.`,
      why: 'Time to change up. A shift takes about half a second; the next steps slow it right down.',
    });
    step('clutch-out', s1, { phase: 'The shift', dur: 2400, engagement: 0, loadKey: 'part', focus: ['clutch', 'f-clutch'] }, {
      learning: { changes: [`The friction clutch opens: transmitted clutch torque becomes ${n0(s1.clutchTq)} Nm while the car keeps rolling at ${n1(s1.kmh)} km/h.`] },
      title: 'Clutch pedal down: engine and gearbox separate',
      explain: `The release bearing pushes the diaphragm spring; the pressure plate backs off and the clutch disc spins free. Torque flow stops at the clutch, so the car coasts and loses about ${n1((g2.kmh - v1))} km/h in 0.15 s. The driver lifts off the throttle and the engine starts to fall towards ${n0(s1.rpm)} rpm.`,
      why: 'Without load, the dog teeth in the gearbox are no longer pressed together, so the selector can slide them apart.',
    });
    step('neutral', s2, { phase: 'The shift', dur: 2000, engagement: 0, loadKey: 'part', focus: ['selector', 'gear-drive', 'gear-driven'] }, {
      title: 'Lever through neutral: the 2nd-gear collar slides out',
      explain: `The selector fork pulls the sliding collar off 2nd gear. Now nothing locks the gears to the output shaft: the input shaft and clutch disc spin freely at about ${n0(s2.inRpm)} rpm.`,
      why: `To engage 3rd at ${n0(v2)} km/h, the input side must slow down to ${n0(in3(v2))} rpm first. Doing that is the synchronizer's job.`,
    });
    step('synchro', s3, { phase: 'The shift', dur: 2600, engagement: 0, loadKey: 'part', focus: ['gear-drive', 'gear-driven', 'selector'], showGear: 3 }, {
      title: `Synchronizer: a cone clutch slows the input from ${n0(s2.inRpm)} to ${n0(s3.inRpm)} rpm`,
      explain: `As the lever moves toward 3rd, a brass synchronizer ring rubs on a cone on the 3rd-gear wheel. Friction drags the free-spinning input shaft and clutch disc down by ${n0(s2.inRpm - s3.inRpm)} rpm until both sides of the dog clutch turn at the same speed.`,
      why: 'Only when speeds match can the blocker ring let the collar through. Rush the lever and you overpower the synchro — that is the grinding noise.',
    });
    step('dog-in', s4, { phase: 'The shift', dur: 1600, engagement: 0, loadKey: 'part', focus: ['selector', 'gear-drive', 'gear-driven'] }, {
      title: `Collar locks 3rd gear: ${GEARS[3][0]} drives ${GEARS[3][1]}`,
      explain: `The sliding collar's dog teeth engage 3rd gear, which is now locked to the output shaft. The input shaft is tied to the wheels again, at ${n0(s4.inRpm)} rpm — ${n0((1 - ratio(3) / ratio(2)) * 100)}% below the ${n0(up)} rpm you shifted at (ratio step ${n2(ratio(3))} ÷ ${n2(ratio(2))}).`,
      why: 'The engine is still disconnected and has been falling on its own; the clutch must reconcile the two speeds.',
    });
    step('clutch-in', s5, { phase: 'The shift', dur: 2400, engagement: 0.5, loadKey: 'part', focus: ['clutch', 'f-clutch'] }, {
      title: `Clutch comes up: engine ${n0(s5.rpm)} rpm vs input ${n0(s5.inRpm)} rpm`,
      explain: `Re-engaging, the clutch slips for a moment and transmits about ${slipTq} Nm while it drags engine and input shaft to the same speed. A good driver's throttle blip makes the speeds already close, so the shift is smooth.`,
      why: 'Clutch wear happens during exactly this slip: torque × speed difference turns into heat on the friction faces.',
    });
    step('pull-3rd', g3, { phase: 'Accelerating in 3rd', strokes: 2, loadKey: 'full', focus: ['tach', 'wtqplot', 'f-final'] }, {
      title: `Back on full throttle in 3rd: ${n0(g3.rpm)} rpm, ${n0(g3.wheelTq)} Nm at the wheels`,
      explain: `The engine is back near its torque peak (${n0(g3.engTq)} Nm), but 3rd multiplies less, so the wheels get **${n0(g3.wheelTq)} Nm** versus ${n0(g2.wheelTq)} Nm just before the shift (${n0((1 - g3.wheelTq / g2.wheelTq) * 100)}% less). Acceleration: ${n2(g3.accel)} m/s².`,
      why: `The car lost about ${n1(g2.kmh - v3)} km/h during the ~0.5 s with no drive. Dual-clutch gearboxes avoid that gap by pre-selecting the next gear on a second clutch.`,
    });
  }

  if (scenario === 'lugging') {
    const lug = cond({ gear: 5, rpm: 1100 });
    const low = cond({ gear: 2, kmh: lug.kmh });
    const red = cond({ gear: 2, rpm: ENG.redline });
    const cut = cond({ gear: 2, rpm: ENG.redline, engTq: 0 });
    let crossover = null;
    for (let r = 3000; r <= ENG.redline; r += 10) { const a = cond({ gear: 2, rpm: r }), b = cond({ gear: 3, kmh: a.kmh }); if (b.wheelTq > a.wheelTq) { crossover = r; break; } }
    const peakPow = TQ.reduce((best, [r, t]) => (kw(t, r) > best.p ? { r, p: kw(t, r) } : best), { r: 0, p: 0 });
    step('lugging', lug, { phase: 'Lugging', strokes: 1, loadKey: 'full', focus: ['tach', 'tqplot'], alert: { tone: 'amber', text: 'Full load at very low rpm: high knock risk, so the engine computer retards the spark and torque drops further.' } }, {
      title: `Floored in 5th at ${n0(lug.rpm)} rpm (${n0(lug.kmh)} km/h)`,
      explain: `At ${n0(lug.rpm)} rpm the engine can only make ${n0(lug.avail)} Nm, and it turns slowly, so power is just **${n1(lug.power)} kW**. Through 5th that becomes ${n0(lug.wheelTq)} Nm at the wheels: ${n2(lug.accel)} m/s².`,
      why: 'Power = torque × rpm. Torque barely changes across the rev range, but rpm changes 6-fold — so rpm is what you are really choosing with a gear.',
    });
    step('downshift', low, { phase: 'Downshift', strokes: 2, loadKey: 'full', focus: ['selector', 'tach', 'wtqplot'] }, {
      title: `Same ${n0(low.kmh)} km/h in 2nd: ${n0(low.rpm)} rpm, ${n1(low.power)} kW`,
      explain: `Dropping to 2nd spins the engine ${n2(low.rpm / lug.rpm)}× faster at the same road speed. It now makes ${n0(low.engTq)} Nm at ${n0(low.rpm)} rpm = **${n1(low.power)} kW**, and the wheels get ${n0(low.wheelTq)} Nm: ${n2(low.accel)} m/s², ${n1(low.accel / lug.accel)}× more.`,
      why: 'The engine\'s torque went up only a little; its power went up a lot. Acceleration follows power.',
    });
    step('redline', red, { phase: 'Redline', strokes: 2, loadKey: 'full', focus: ['tach', 'tqplot'] }, {
      title: `Holding 2nd to the ${n0(ENG.redline)} rpm redline`,
      explain: `At ${n0(red.rpm)} rpm torque has fallen to ${n0(red.engTq)} Nm, but power is still ${n1(red.power)} kW (the peak is ${n1(peakPow.p)} kW at ${n0(peakPow.r)} rpm). The car is doing ${n0(red.kmh)} km/h.`,
      why: 'Past peak power, torque falls faster than rpm rises: breathing through the valves and friction get worse at high speed.',
    });
    step('limiter', cut, { phase: 'Redline', dur: 1500, loadKey: 'part', focus: ['tach', 'cyl'], alert: { tone: 'red', text: 'Rev limiter: injectors cut fuel above the redline to protect valves and pistons.' } }, {
      title: 'Rev limiter cuts fuel',
      explain: `Any higher and the engine control unit stops injecting fuel. Torque drops to zero for a few revolutions, rpm dips, fuel returns — the familiar "bouncing" at ${n0(ENG.redline)} rpm.`,
      why: 'Valve springs, piston speed and connecting-rod loads set the limit, not combustion.',
    });
    step('shift-point', red, { phase: 'Best shift point', dur: 1200, loadKey: 'full', focus: ['wtqplot'], tables: [{ title: 'Wheel torque: 2nd vs 3rd at the same road speed', columns: ['Speed', '2nd: rpm → wheel Nm', '3rd: rpm → wheel Nm'], rows: [50, 60, 70, 80].map(k => { const a = cond({ gear: 2, kmh: k }), b = cond({ gear: 3, kmh: k }); return [`${k} km/h`, `${n0(a.rpm)} → ${n0(a.wheelTq)}`, `${n0(b.rpm)} → ${n0(b.wheelTq)}`]; }) }] }, {
      title: crossover ? `Best upshift point: ${n0(crossover)} rpm` : 'For this engine, the best upshift point is the redline',
      explain: crossover
        ? `Above ${n0(crossover)} rpm in 2nd, 3rd gear would deliver more wheel torque at the same speed, so that is the fastest moment to shift.`
        : `At every speed up to the 2nd-gear redline, 2nd still delivers more wheel torque than 3rd would at the same road speed (see table). So for maximum acceleration, use all ${n0(ENG.redline)} rpm before shifting.`,
      why: 'The optimum shift point is where the curves of adjacent gears cross on the right-hand chart — not where engine torque peaks.',
    });
  }

  if (scenario === 'automatic') {
    const idleTqIn = (ENG.idle / TC.K) ** 2;
    const mIdle = cond({ gear: 1, rpm: ENG.idle, inRpm: 0, kmh: 0, engTq: 0, clutchTq: 0 });
    const slipKmh = 6, slipRpm = 1800, slipTq = 120;
    const mSlip = cond({ gear: 1, rpm: slipRpm, kmh: slipKmh, engTq: slipTq, clutchTq: slipTq });
    const heat = kw(slipTq, slipRpm - mSlip.inRpm);
    const mLock = cond({ gear: 1, kmh: 12 });
    const mLockPart = cond({ gear: 1, kmh: 12, engTq: 80 });
    const tcAt = (sr, rpm) => { const tr = sr < TC.coupling ? TC.trStall - (TC.trStall - 1) * sr / TC.coupling : 1; const tin = (rpm / TC.K) ** 2; return { tr, tin, tout: tin * tr, eff: tr * sr }; };
    const creep = tcAt(0, ENG.idle);
    const aCreep = cond({ gear: 1, rpm: ENG.idle, inRpm: 0, kmh: 0, engTq: creep.tin, clutchTq: creep.tin, tr: creep.tr });
    const stallRpm = TC.K * Math.sqrt(tqAt(2400));
    const stall = tcAt(0, stallRpm);
    const aStall = cond({ gear: 1, rpm: stallRpm, inRpm: 0, kmh: 0, engTq: stall.tin, clutchTq: stall.tin, tr: stall.tr });
    const mid = tcAt(0.5, stallRpm);
    const aMid = cond({ gear: 1, rpm: stallRpm, inRpm: stallRpm * 0.5, engTq: mid.tin, clutchTq: mid.tin, tr: mid.tr });
    const cp = tcAt(TC.coupling, stallRpm);
    const aCp = cond({ gear: 1, rpm: stallRpm, inRpm: stallRpm * TC.coupling, engTq: cp.tin, clutchTq: cp.tin, tr: cp.tr });
    const cruise4 = cond({ gear: 4, kmh: 70, engTq: 0 }); cruise4.engTq = roadLoad(70) * CAR.rw / (ratio(4) * FD * CAR.eta);
    const aOpen = cond({ gear: 4, kmh: 70, rpm: wheelRpmAt(70) * FD * ratio(4) / 0.96, engTq: cruise4.engTq });
    const aLock = cond({ gear: 4, kmh: 70, engTq: cruise4.engTq });
    const lossKw = kw(aOpen.engTq, aOpen.rpm) - kw(aOpen.engTq, aOpen.inRpm);
    step('m-idle', mIdle, { phase: 'Manual: friction clutch', dur: 1000, engagement: 0, still: false, focus: ['clutch'] }, {
      title: 'Manual: stopped in 1st, clutch pedal down',
      explain: `The engine idles at ${ENG.idle} rpm; the gearbox input and the car are stationary. The open clutch is the only thing that allows this.`,
      why: 'Every launch has to bridge a speed difference: engine turning, wheels not.',
    });
    step('m-slip', mSlip, { phase: 'Manual: friction clutch', dur: 2600, engagement: 0.5, focus: ['clutch', 'f-clutch'], alert: { tone: 'amber', text: `Clutch slipping: ${n1(heat)} kW of engine power is turning into heat in the friction lining.` } }, {
      title: `Pulling away: engine ${n0(slipRpm)} rpm, gearbox ${n0(mSlip.inRpm)} rpm`,
      explain: `As the pedal rises the plates touch and transmit about ${slipTq} Nm while slipping. The car creeps up to ${slipKmh} km/h. Torque through a slipping clutch is not multiplied: ${slipTq} Nm in, ${slipTq} Nm out.`,
      why: `Slip power = torque × speed difference = **${n1(heat)} kW** of heat. Do it gently and briefly; holding a car on a hill with the clutch cooks it.`,
    });
    step('m-locked', mLockPart, { phase: 'Manual: friction clutch', dur: 1800, engagement: 1, focus: ['clutch'] }, {
      title: `Clutch fully up at ${n0(mLockPart.kmh)} km/h: zero slip, zero loss`,
      explain: `Once engine and gearbox speeds match (${n0(mLockPart.rpm)} rpm), the clamped clutch transmits torque with essentially no loss.`,
      why: 'A manual is efficient but needs a skilled left foot to bridge the launch.',
    });
    step('a-creep', aCreep, { phase: 'Automatic: torque converter', dur: 1600, style: 'fluid', slip: 100, focus: ['clutch'], tables: [{ title: 'Torque converter behavior (this model)', columns: ['Speed ratio (out/in)', 'Torque ratio', 'Efficiency'], rows: [0, 0.25, 0.5, 0.75, 0.85, 0.95].map(sr => { const t = tcAt(sr, 2000); return [n2(sr), `×${n2(t.tr)}`, `${n0(t.eff * 100)}%`]; }) }] }, {
      title: `Automatic, stopped in D: the converter already transmits ${n0(creep.tout)} Nm`,
      explain: `A torque converter has no friction plates: an engine-driven impeller (pump) flings transmission fluid at a turbine connected to the gearbox. At idle (${ENG.idle} rpm) it absorbs ${n1(creep.tin)} Nm and, with the turbine held still, delivers ×${n2(creep.tr)} = **${n1(creep.tout)} Nm**. That is ${n0(aCreep.force)} N at the tyres — the car creeps unless you hold the brake.`,
      why: 'Fluid coupling means an automatic can never stall the engine, and it always slips a little.',
    });
    step('a-stall', aStall, { phase: 'Automatic: torque converter', dur: 2200, style: 'fluid', slip: 100, loadKey: 'full', focus: ['clutch', 'f-clutch', 'tach'], alert: aStall.force > GRIP ? { tone: 'red', text: `Torque multiplication pushes ${n0(aStall.force)} N, beyond tyre grip (${n0(GRIP)} N): traction control steps in.` } : undefined }, {
      learning: { summary: `With the turbine held still, the torque converter multiplies [[term:torque|torque]] by ${n2(aStall.tr)}. [[term:slip|Slip]] is 100%; fluid motion carries the turning effort.`, changes: [`Engine torque ${n1(aStall.clutchTq)} Nm becomes ${n1(aStall.gearInTq)} Nm at the gearbox input.`] },
      title: `Full throttle from rest: engine flares to the ${n0(stallRpm)} rpm stall speed`,
      explain: `The engine revs until its torque equals what the converter absorbs at that speed: ${n0(stall.tin)} Nm at **${n0(stallRpm)} rpm**. With the turbine still stationary, the stator redirects the fluid and the torque is doubled to ${n0(stall.tout)} Nm into the gearbox.`,
      why: 'Torque multiplication is the converter\'s party trick: it acts like an extra, continuously variable low gear during launch.',
    });
    step('a-accel', aMid, { phase: 'Automatic: torque converter', dur: 2200, style: 'fluid', slip: 50, loadKey: 'full', focus: ['clutch', 'f-clutch'], alert: { tone: 'amber', text: `${n0((1 - mid.eff) * 100)}% of ${n1(aMid.power)} kW (${n1(aMid.power * (1 - mid.eff))} kW) heats the transmission fluid.` } }, {
      title: `Turbine at half engine speed: torque ×${n2(mid.tr)}, efficiency ${n0(mid.eff * 100)}%`,
      explain: `As the car gathers speed the turbine catches up (${n0(aMid.inRpm)} vs ${n0(aMid.rpm)} rpm). Multiplication falls to ×${n2(mid.tr)}. Efficiency = torque ratio × speed ratio = ${n2(mid.tr)} × 0.50 = **${n0(mid.eff * 100)}%**.`,
      why: 'Everything not delivered to the turbine becomes heat in the fluid — why automatics need an oil cooler.',
    });
    step('a-coupling', aCp, { phase: 'Automatic: torque converter', dur: 2000, style: 'fluid', slip: 15, loadKey: 'full', focus: ['clutch'] }, {
      title: `Coupling point: speed ratio ${TC.coupling}, torque ×1.00`,
      explain: `At ${n0(TC.coupling * 100)}% speed ratio the stator freewheels and the converter becomes a plain fluid coupling: no more multiplication, ${n0(cp.eff * 100)}% efficient. The car is doing ${n0(aCp.kmh)} km/h in 1st.`,
      why: 'From here on, slip is pure loss — which is why converters have a lock-up clutch.',
    });
    step('a-open', aOpen, { phase: 'Automatic: torque converter', dur: 1800, style: 'fluid', slip: 4, focus: ['clutch'] }, {
      title: `Cruising at 70 km/h in 4th, lock-up open: ${n0(aOpen.rpm - aOpen.inRpm)} rpm of slip`,
      explain: `Even at steady cruise the turbine runs about 4% slower than the engine (${n0(aOpen.rpm)} vs ${n0(aOpen.inRpm)} rpm). That slip wastes **${n2(lossKw)} kW** continuously.`,
      why: 'Small in absolute terms, but it is a sizeable share of the few kW needed to cruise.',
    });
    step('a-lock', aLock, { phase: 'Automatic: torque converter', dur: 1800, style: 'fluid', slip: 0, lockup: true, focus: ['clutch'] }, {
      learning: { changes: [`The lock-up clutch joins the two sides mechanically; slip falls to 0% at ${n1(aLock.kmh)} km/h.`] },
      title: 'Lock-up clutch engages: automatic behaves like a manual',
      explain: `A friction clutch inside the converter clamps impeller to turbine. Slip drops to zero and the engine settles to ${n0(aLock.rpm)} rpm. Modern automatics lock up from 2nd or 3rd gear onward.`,
      why: 'Manual: efficient, needs skill. Automatic: easy launches with torque multiplication, at the cost of slip losses — mostly removed by lock-up.',
    });
  }

  // ───────────────────────── chart data
  const pvSeries = [{ label: 'Full throttle', tone: 'orange', key: 'full', points: pvFull.pts, t: pvFull.t }, { label: 'Cruise', tone: 'blue', key: 'part', points: pvPart.pts, t: pvPart.t }];
  const tqSeries = [{ label: 'max torque', tone: 'blue', points: TQ.map(([r, t]) => [r, t]) }];
  const wheelSeries = [1, 2, 3, 4, 5, 6].map(g => ({ label: ord(g), tone: 'blue', key: g, points: TQ.map(([r]) => { const c = cond({ gear: g, rpm: r }); return [+c.kmh.toFixed(1), +c.wheelTq.toFixed(0)]; }) }));
  wheelSeries.push({ label: 'road load', tone: 'slate', dash: true, points: Array.from({ length: 21 }, (_, i) => [i * 10, +(roadLoad(i * 10) * CAR.rw).toFixed(0)]) });
  wheelSeries.push({ label: 'grip limit', tone: 'red', dash: true, points: [[0, +(GRIP * CAR.rw).toFixed(0)], [200, +(GRIP * CAR.rw).toFixed(0)]] });

  const live = (...l) => l.map(([label, ch, unit, decimals]) => ({ label, ch, unit, decimals }));
  const parts = [
    { id: 'box-engine', type: 'box', x: 10, y: 6, w: 250, h: 352, label: 'Engine · 1 of 4 cylinders' },
    { id: 'box-clutch', type: 'box', x: 268, y: 6, w: 128, h: 352, label: '@couplingName' },
    { id: 'box-gearbox', type: 'box', x: 404, y: 6, w: 258, h: 352, label: 'Gearbox · 6-speed manual' },
    { id: 'box-final', type: 'box', x: 670, y: 6, w: 226, h: 352, label: 'Final drive + differential' },
    { id: 'box-wheel', type: 'box', x: 904, y: 6, w: 268, h: 352, label: 'Wheel + road' },
    { id: 'crankshaft', type: 'shaft', x1: 130, y1: 275, x2: 316, y2: 275, width: 12, spin: '@crank',
      info: { title: 'Crankshaft and flywheel', explain: 'Converts the pistons\' up-and-down motion into rotation. The heavy flywheel at the gearbox end stores energy between power strokes, smoothing the four overlapping torque pulses.', specs: [['Cylinders', '4 inline, firing order 1-3-4-2'], ['Power strokes', 'one every 180° of crank rotation'], ['Idle / redline', `${ENG.idle} / ${n0(ENG.redline)} rpm`]] },
      live: live(['Speed', '@rpm', 'rpm'], ['Torque', '@engTq', 'Nm', 1], ['Power', '@power', 'kW', 1]) },
    { id: 'cyl', type: 'cylinder', x: 70, y: 64, crank: '@crank', pTable: { full: pTable(FULL.pin), part: pTable(PIN_PART) }, pKey: '@load',
      info: { title: 'Cylinder: piston, valves, spark plug', explain: 'The piston slides in the cylinder; the connecting rod links it to the crankshaft. Intake (blue) and exhaust (grey) valves are opened by the camshaft at half crank speed. The spark plug ignites the compressed air-fuel mixture.', specs: [['Bore × stroke', `${ENG.bore * 10} × ${ENG.stroke * 10} mm`], ['Displacement', `${n1(VD)} cc per cylinder, ${n0(VD * ENG.cyl)} cc total`], ['Compression ratio', `${ENG.cr} : 1 (${n1(VD + VC)} → ${n1(VC)} cc)`], ['Connecting rod', `${ENG.rod * 10} mm`], ['Valve timing', 'intake 10° BTDC → 50° ABDC · exhaust 50° BBDC → 10° ATDC'], ['Spark', '15° before TDC (compression)'], ['Peak pressure', `${n0(peak(FULL.pin))} bar full throttle · ${n0(peak(PIN_PART))} bar cruise`]] },
      live: live(['Crank angle (cycle)', '@crank', '°', 0], ['Engine speed', '@rpm', 'rpm']) },
    { id: 'clutch', type: 'coupling', x: 334, y: 275, style: '@couplingStyle', engagement: '@engagement', slip: '@slip', lockup: '@lockup', caption: '@clutchCap',
      info: { title: 'Clutch / torque converter', explain: 'Connects the engine to the gearbox. A manual uses a dry friction clutch: the flywheel (left), friction disc (blue, on the gearbox input shaft) and pressure plate are clamped by a diaphragm spring. An automatic uses a fluid torque converter: pump, turbine and stator, plus a lock-up clutch.', specs: [['Manual clutch', 'single dry plate, diaphragm spring'], ['Converter K-factor', `${TC.K} rpm/√Nm`], ['Stall torque ratio', `×${TC.trStall}`], ['Coupling point', `speed ratio ${TC.coupling}`]] },
      live: live(['Engine side', '@rpm', 'rpm'], ['Gearbox side', '@inRpm', 'rpm'], ['Slip', '@slip', '%', 1], ['Torque ratio', '@tr', '×', 2]) },
    { id: 'input-shaft', type: 'shaft', x1: 352, y1: 275, x2: 530, y2: 275, width: 8, spin: '@inShaft' },
    { id: 'output-shaft', type: 'shaft', x1: 530, y1: 200, x2: 716, y2: 200, width: 8, spin: '@outShaft' },
    { id: 'selector', type: 'selector', x: 424, y: 40, items: ['N', '1', '2', '3', '4', '5', '6'], active: '@gear', cell: 30,
      info: { title: 'Gear selector (sliding collars)', explain: 'The lever moves forks that slide collars along the output shaft. Each collar\'s dog teeth lock one driven gear to the shaft; the synchronizer cone matches speeds first. In neutral no gear is locked, so the input shaft spins without driving the wheels.', specs: [['Pattern', 'H-gate, 6 forward gears'], ['Synchronizers', 'brass cone rings on every forward gear']] },
      live: live(['Selected', '@gear', '']) },
    { id: 'gear-label', type: 'text', x: 533, y: 102, text: '@gearLabel', anchor: 'middle', size: 12.5, weight: 650 },
    { id: 'gear-driven', type: 'gear', x: 530, y: 200, teeth: '@z2', module: '@gmod', angle: '@outShaft', tone: 'orange', active: '@gearActive',
      info: { title: 'Driven gear (output shaft)', explain: 'The larger gear of the engaged pair. Torque on it is multiplied by its teeth count ÷ the driving gear\'s. In a constant-mesh gearbox every pair rotates all the time; only the locked one transmits torque.', specs: [1, 2, 3, 4, 5, 6].map(g => [ord(g), `${GEARS[g][1]} teeth → ratio ${n2(ratio(g))}`]) },
      live: live(['Speed', '@outRpm', 'rpm'], ['Torque', '@gearOutTq', 'Nm']) },
    { id: 'gear-drive', type: 'gear', x: 530, y: 275, teeth: '@z1', module: '@gmod', angle: '@inShaft', phase: '@drivePhase', tone: 'blue', active: '@gearActive',
      info: { title: 'Driving gear (input shaft)', explain: 'Turns with the clutch disc. Its tooth count against the driven gear\'s sets the ratio; all pairs share the same shaft spacing, so gears with fewer teeth use larger teeth.', specs: [1, 2, 3, 4, 5, 6].map(g => [ord(g), `${GEARS[g][0]} teeth`]) },
      live: live(['Speed', '@inRpm', 'rpm']) },
    { id: 'pinion', type: 'gear', x: 716, y: 200, teeth: FD_Z[0], module: 1.6, angle: '@outShaft', tone: 'orange',
      info: { title: 'Final-drive pinion', explain: `A ${FD_Z[0]}-tooth pinion on the gearbox output shaft drives the ring gear of the differential. In a front-drive car this pair is inside the gearbox case.`, specs: [['Teeth', String(FD_Z[0])], ['Final drive ratio', `${FD_Z[1]} ÷ ${FD_Z[0]} = ${n2(FD)} : 1`]] },
      live: live(['Speed', '@outRpm', 'rpm']) },
    { id: 'ring', type: 'gear', x: 716 + (FD_Z[0] + FD_Z[1]) * 1.6 / 2, y: 200, teeth: FD_Z[1], module: 1.6, angle: '@wheel', phase: '@ringPhase', tone: 'green',
      info: { title: 'Ring gear + differential', explain: 'The ring gear carries the differential: a small set of bevel gears that splits torque equally between the left and right wheels while letting them turn at different speeds in a corner.', specs: [['Teeth', String(FD_Z[1])], ['Driveline efficiency (total)', `${n0(CAR.eta * 100)}%`]] },
      live: live(['Speed (= wheels)', '@wheelRpm', 'rpm'], ['Torque to both wheels', '@wheelTq', 'Nm']) },
    { id: 'halfshaft', type: 'shaft', x1: 785, y1: 200, x2: 1040, y2: 200, width: 8, spin: '@wheel' },
    { id: 'wheel', type: 'wheel', x: 1040, y: 196, r: 74, angle: '@wheel', road: true, roadHalf: 120,
      info: { title: 'Driven wheel and tyre', explain: 'Wheel torque divided by the tyre\'s rolling radius gives the push on the road. The tyre can only transmit as much force as grip allows: roughly the load on the axle times the friction coefficient.', specs: [['Tyre', `205/55 R16, rolling radius ${CAR.rw} m`], ['Vehicle mass', `${n0(CAR.m)} kg`], ['Drag', `Cd ${CAR.cd} × ${CAR.area} m²`], ['Rolling resistance', `Crr ${CAR.crr} → ${n0(CAR.crr * CAR.m * CAR.g)} N`], ['Grip limit (front axle)', `≈ ${n0(GRIP)} N`]] },
      live: live(['Road speed', '@speed', 'km/h', 1], ['Wheel speed', '@wheelRpm', 'rpm'], ['Push on road', '@force', 'N']) },
    { id: 'force-text', type: 'text', x: 1040, y: 338, text: '@forceLabel', anchor: 'middle', size: 11.5 },
    { id: 'f-eng', type: 'flow', points: [[30, 394], [292, 394]], value: '@qEng', max: 3000, text: '@tEng', tone: 'orange' },
    { id: 'f-clutch', type: 'flow', points: [[300, 394], [398, 394]], value: '@qClutch', max: 3000, text: '@tClutch', tone: 'orange' },
    { id: 'f-gear', type: 'flow', points: [[406, 394], [662, 394]], value: '@qGear', max: 3000, text: '@tGear', tone: 'orange' },
    { id: 'f-final', type: 'flow', points: [[672, 394], [896, 394]], value: '@qWheel', max: 3000, text: '@tFinal', tone: 'orange' },
    { id: 'f-road', type: 'flow', points: [[906, 394], [1168, 394]], value: '@qRoad', max: 3000, text: '@tRoad', tone: 'orange' },
    { id: 'tach', type: 'gauge', x: 86, y: 512, r: 70, value: '@rpm', min: 0, max: 7000, tick: 1000, tickFmt: 'k', redline: ENG.redline, unit: 'rpm', label: 'Engine speed',
      info: { title: 'Tachometer', explain: 'Crankshaft speed. Red zone: above the redline the rev limiter cuts fuel.' }, live: live(['Engine speed', '@rpm', 'rpm']) },
    { id: 'speedo', type: 'gauge', x: 246, y: 512, r: 70, value: '@speed', min: 0, max: 200, tick: 40, unit: 'km/h', label: 'Road speed',
      info: { title: 'Speedometer', explain: 'Wheel speed × tyre circumference. In gear, it is tied to engine speed by the overall ratio.' }, live: live(['Speed', '@speed', 'km/h', 1]) },
    { id: 'pv', type: 'plot', x: 330, y: 422, w: 276, h: 212, title: 'Cylinder pressure vs volume (P-V)', xLabel: 'volume (cc)', yLabel: 'bar', xUnit: 'cc', yUnit: 'bar', xDomain: [0, 600], yDomain: [0, 70], xTicks: [0, 200, 400, 600], yTicks: [0, 20, 40, 60], series: pvSeries, highlight: '@load', markers: [{ series: '@pvIdx', t: '@crank', mod: 720, tone: 'orange' }],
      info: { title: 'P-V diagram', explain: `Each loop is one 720° cycle of one cylinder. The enclosed area is the indicated work: **${n0(wFull)} J** at full throttle, **${n0(wPart)} J** at cruise. The thin lower loop (intake below 1 bar, exhaust above) is the pumping loss, larger at part throttle.`, specs: [['Combustion factor (solved)', `${n2(K_BURN)}`], ['Cruise intake pressure (solved)', `${n2(PIN_PART)} bar`], ['Polytropic exponent', '1.3']] },
      live: live(['Crank angle', '@crank', '°']) },
    { id: 'tqplot', type: 'plot', x: 616, y: 422, w: 276, h: 212, title: 'Engine torque (Nm) vs rpm', xLabel: 'rpm', yLabel: 'Nm', xUnit: 'rpm', yUnit: 'Nm', xDomain: [1000, 6500], yDomain: [0, 220], xTicks: [1000, 2000, 3000, 4000, 5000, 6000], yTicks: [0, 50, 100, 150, 200], series: tqSeries, markers: [{ x: '@rpm', y: '@avail', tone: 'slate' }, { x: '@rpm', y: '@engTq', tone: 'orange' }],
      info: { title: 'Full-throttle torque curve', explain: 'Blue: the most torque the engine can make at each speed (full throttle). Grey dot: available now. Orange dot: actually used — at part throttle it sits far below the curve.', specs: TQ.filter((_, i) => i % 2 === 1).map(([r, t]) => [`${n0(r)} rpm`, `${t} Nm · ${n1(kw(t, r))} kW`]) },
      live: live(['Used', '@engTq', 'Nm', 1], ['Available', '@avail', 'Nm', 1], ['Power', '@power', 'kW', 1]) },
    { id: 'wtqplot', type: 'plot', x: 902, y: 422, w: 270, h: 212, title: 'Wheel torque by gear (full throttle)', xLabel: 'km/h', yLabel: 'Nm', xUnit: 'km/h', yUnit: 'Nm', xDomain: [0, 200], yDomain: [0, 3000], xTicks: [0, 50, 100, 150, 200], yTicks: [0, 1000, 2000, 3000], series: wheelSeries, highlight: '@gearIdx', markers: [{ x: '@speed', y: '@wheelTq', tone: 'orange' }],
      info: { title: 'Tractive torque per gear', explain: 'Each curve is the full-throttle wheel torque one gear can deliver across its speed range. Dashed grey: torque needed just to overcome drag and rolling resistance. Dashed red: the tyre grip limit. Orange dot: right now.', specs: [1, 2, 3, 4, 5, 6].map(g => [ord(g), `${n0(kmhAt(1000 / ratio(g) / FD))}–${n0(kmhAt(ENG.redline / ratio(g) / FD))} km/h`]) },
      live: live(['Wheel torque', '@wheelTq', 'Nm'], ['Speed', '@speed', 'km/h', 1]) },
  ];

  const s0 = steps[0].channels, last = steps[steps.length - 1].channels;
  const stats = {
    cruise: [{ label: 'Cruise load', value: `${n0(cruiseC.load * 100)}%`, note: `${n1(cruiseC.engTq)} of ${n0(cruiseC.avail)} Nm` }, { label: 'Peak pressure', value: `${n0(peak(PIN_PART))} bar`, note: `${n0(peak(FULL.pin))} bar at full throttle` }, { label: 'Torque at wheels', value: `${n0(cruiseC.wheelTq)} Nm`, note: `×${n2(cruiseC.rt * FD * CAR.eta)} overall` }, { label: 'Road speed', value: `${n0(cruiseC.kmh)} km/h`, note: `3rd gear, ${n0(cruiseC.rpm)} rpm` }],
    gears: (() => { const a = cond({ gear: 1, rpm: 3500 }), b = cond({ gear: 5, rpm: 3500 }); return [{ label: 'Engine (both gears)', value: `${n0(a.engTq)} Nm · ${n1(a.power)} kW` }, { label: 'Wheel torque 1st', value: `${n0(a.wheelTq)} Nm`, note: 'exceeds grip', tone: 'red' }, { label: 'Wheel torque 5th', value: `${n0(b.wheelTq)} Nm`, note: `${n1(a.wheelTq / b.wheelTq)}× less` }, { label: 'Speed at 3,500 rpm', value: `${n0(a.kmh)} vs ${n0(b.kmh)} km/h` }]; })(),
    shift: [{ label: 'Shift at', value: `${n0(s0.rpm)} rpm` }, { label: 'Lands at', value: `${n0(last.rpm)} rpm`, note: `ratio step ${n2(ratio(3) / ratio(2))}` }, { label: 'Wheel torque', value: `${n0(s0.wheelTq)} → ${n0(last.wheelTq)} Nm` }, { label: 'Speed lost', value: `${n1(s0.speed - last.speed)} km/h`, note: '~0.5 s without drive' }],
    lugging: (() => { const a = cond({ gear: 5, rpm: 1100 }), b = cond({ gear: 2, kmh: a.kmh }); return [{ label: 'Lugging in 5th', value: `${n1(a.power)} kW`, note: `${n2(a.accel)} m/s²`, tone: 'red' }, { label: 'Same speed in 2nd', value: `${n1(b.power)} kW`, note: `${n2(b.accel)} m/s²` }, { label: 'Best upshift (2nd→3rd)', value: `${n0(ENG.redline)} rpm` }]; })(),
    automatic: (() => {
      const stallRpm = TC.K * Math.sqrt(tqAt(2400));
      const slipHeat = kw(120, 1800 - wheelRpmAt(6) * FD * ratio(1));
      const cruiseTq = roadLoad(70) * CAR.rw / (ratio(4) * FD * CAR.eta), turbine = wheelRpmAt(70) * FD * ratio(4);
      const slipLoss = kw(cruiseTq, turbine / 0.96) - kw(cruiseTq, turbine);
      return [{ label: 'Converter stall', value: `${n0(stallRpm)} rpm`, note: `torque ×${TC.trStall}` }, { label: 'Clutch slip heat', value: `${n1(slipHeat)} kW`, note: 'manual pull-away' }, { label: 'Cruise slip loss', value: `${n2(slipLoss)} kW`, note: 'until lock-up engages' }];
    })(),
  }[scenario];

  // Participant prose reuses part information; technical specifications remain
  // solely on the original parts. Automatic compares both coupling types.
  const teaching = {
    participants: ['cyl', 'crankshaft', 'clutch', 'selector', 'gear-drive', 'gear-driven', 'pinion', 'ring', 'wheel'].map(id => {
      const p = parts.find(p => p.id === id);
      return { id, name: id === 'clutch' && scenario !== 'automatic' ? 'Friction clutch' : p.info.title,
        role: { cyl: 'Turns combustion pressure into piston motion', crankshaft: 'Carries turning effort to the coupling', clutch: scenario === 'automatic' ? 'Compare friction and fluid couplings' : 'Connects or disconnects engine and gearbox', selector: 'Locks the selected gear to its shaft', 'gear-drive': 'Input of the selected gear pair', 'gear-driven': 'Output of the selected gear pair', pinion: 'Carries gearbox output to the final drive', ring: 'Reduces speed and carries the differential', wheel: 'Turns wheel torque into road force' }[id],
        purpose: id === 'clutch' && scenario !== 'automatic' ? p.info.explain.split(' An automatic')[0] : p.info.explain,
        technicalName: id, binding: { kind: 'mechanism', partId: id } };
    }),
    terms: [
      { id: 'rpm', name: 'Revolutions per minute', definition: 'rpm measures turning speed: how many full turns a shaft makes in one minute.', category: 'Quantities and units', aliases: ['rpm'] },
      { id: 'torque', name: 'Torque', definition: 'Turning effort about a shaft. Its unit is the newton metre (Nm): force multiplied by perpendicular distance from the axis.', category: 'Quantities and units', aliases: ['Nm', 'newton metre'], related: ['power', 'gear-ratio'] },
      { id: 'power', name: 'Power', definition: 'The rate of doing work. For a rotating shaft, power equals torque times angular speed. One kilowatt (kW) is 1,000 watts.', category: 'Quantities and units', aliases: ['kW'], related: ['torque', 'rpm'] },
      { id: 'gear-ratio', name: 'Gear ratio', definition: 'For this gear pair, driven teeth divided by driving teeth. The output turns more slowly and carries more torque when this ratio exceeds one. Friction reduces the power delivered.', category: 'Transmission', related: ['torque', 'rpm'] },
      { id: 'force', name: 'Road force', definition: 'The tyre’s push on the road, measured in newtons (N). In this model, wheel torque divided by tyre radius gives the requested push; grip limits the usable push.', category: 'Quantities and units', aliases: ['N'], related: ['torque'] },
      { id: 'slip', name: 'Coupling slip', definition: 'The percentage difference between engine-side and gearbox-side turning speeds, relative to engine speed. A slipping friction clutch or fluid coupling converts some power into heat.', category: 'Transmission', aliases: ['%'], related: ['power', 'rpm'] },
      { id: 'road-speed', name: 'Road speed', definition: 'How quickly the car moves along the road, rather than how quickly a shaft turns. Divide kilometres per hour (km/h) by 3.6 to obtain metres per second (m/s).', category: 'Quantities and units', aliases: ['km/h', 'm/s'], related: ['rpm'] },
      { id: 'pressure', name: 'Cylinder pressure', definition: 'Force per unit area in the cylinder. One bar is 100,000 pascals. Pressure acting on piston area produces force; the plotted curve is an idealized model.', category: 'Quantities and units', aliases: ['bar'], related: ['force', 'work'] },
      { id: 'work', name: 'Work per cycle', definition: 'Energy transferred during a cycle. Pressure integrated over volume change gives work in joules (J); the enclosed pressure-volume loop shows net indicated work, before mechanical losses.', category: 'Quantities and units', aliases: ['J'], related: ['power', 'pressure'] },
      { id: 'final-drive', name: 'Final drive', definition: 'The reduction between gearbox output and differential. Its tooth ratio multiplies the selected gear ratio, reducing wheel speed and increasing wheel torque before losses.', category: 'Transmission', related: ['gear-ratio', 'torque'] },
      { id: 'coupling', name: 'Engine-to-gearbox coupling', definition: 'A friction clutch transmits torque through clamped plates. A torque converter uses fluid between pump and turbine and can multiply torque at low speed ratio; its lock-up clutch later provides a mechanical connection.', category: 'Transmission', related: ['slip', 'torque'] },
    ],
  };
  teaching.terms.forEach(term => { term.sourceRefs = term.id === 'pressure' || term.id === 'work' ? [0] : [1, 2]; });
  return {
    teaching,
    viewBox: [1180, 640],
    motionNote: `Motion slowed ~${Math.round(SLOW)}× · one stroke per step at 2,500 rpm`,
    parts, steps, stats,
    legend: [{ label: 'Air-fuel / intake', tone: 'blue' }, { label: 'Combustion / torque flow', tone: 'orange' }, { label: 'Exhaust', tone: 'slate' }, { label: 'Wheel side', tone: 'green' }],
  };
}

/** Public build-time model; no model code is embedded in the browser. */
export {ENG,TQ,GEARS,FD_Z,CAR,TC,SLOW,FD,GRIP,ratio,tqAt,kw,cond,vol,pressure,solve,indicatedWork,fmep,torqueFromMep,VD,VC,K_BURN};
const freeze=v=>{if(v&&typeof v==='object'){Object.values(v).forEach(freeze);Object.freeze(v);}return v;};
export const guided=scenario=>freeze(build({scenario}));
export function exploreCondition(gear,throttle){
 if(!Number.isInteger(gear)||gear<1||gear>6||![25,50,100].includes(throttle))throw Error('Invalid gear/throttle operating point');
 const c=cond({gear,rpm:3500,engTq:tqAt(3500)*throttle/100});
 const f=makeSim()(c,{still:true,crankTo:390});
 const pin=solve(p=>torqueFromMep(indicatedWork(p,K_BURN)/VD)-(c.engTq+torqueFromMep(fmep(3500))),0.05,1);
 const points=Array.from({length:145},(_,i)=>[+vol(i*5).toFixed(2),+pressure(i*5,pin,K_BURN).toFixed(2)]);
 return freeze({...f,id:`gear-${gear}-throttle-${throttle}`,condition:c,points,pin});
}
