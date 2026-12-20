import { type Ref, useImperativeHandle, useLayoutEffect, useRef } from "react";
export type RankStage = "seed" | "sprout" | "sapling" | "bloom" | "grove";
export interface RankCharacterHandle {
  play: () => void;
}
export interface RankCharacterProps {
  stage: RankStage;
  size: "sm" | "md" | "lg";
  motion: "auto" | "hover" | "still";
  label?: string;
  ref?: Ref<RankCharacterHandle>;
}
const tones = { seed: "mint", sprout: "mint", sapling: "sky", bloom: "coral", grove: "lilac" };
const paint = (part: string) => `var(--lr-char-${part})`;
function Face({ y }: { y: number }) {
  return (
    <g transform={`translate(50 ${y})`} fill="var(--lr-fg)" stroke="none">
      <circle cx="-8" r="2.3" />
      <circle cx="8" r="2.3" />
      <path d="M-4 3 Q0 9 4 3" fill="none" stroke="var(--lr-fg)" />
    </g>
  );
}
function Pot() {
  return (
    <g>
      <path d="M29 58H71L66 82Q50 89 34 82Z" fill={paint("pot")} />
      <rect x="25" y="52" width="50" height="10" rx="4" fill={paint("seed-light")} />
      <Face y={71} />
    </g>
  );
}
function Plant({ stage }: { stage: RankStage }) {
  if (stage === "seed")
    return (
      <g data-move="wiggle">
        <path d="M49 78C16 78 19 42 58 21Q63 18 65 25C76 50 82 78 49 78Z" fill={paint("seed")} />
        <path d="M34 49Q39 40 53 32" stroke={paint("seed-light")} strokeWidth="5" />
        <Face y={56} />
      </g>
    );
  if (stage === "grove")
    return (
      <>
        {[26, 74, 50].map((x) => (
          <g
            key={x}
            transform={`translate(${x} ${x === 50 ? 0 : 14}) scale(${x === 50 ? 1 : 0.77})`}
          >
            <rect x="-4" y="47" width="8" height="34" rx="3" fill={paint("bark")} />
            <path
              d="M0 12C-14 12 -32 55 -15 61Q0 69 15 61C32 55 14 12 0 12Z"
              fill={paint(x === 50 ? "leaf-light" : "leaf-dark")}
            />
          </g>
        ))}
        <Face y={45} />
        {[19, 82, 69].map((x, i) => (
          <circle
            key={x}
            data-move="firefly"
            cx={x}
            cy={[32, 64, 21][i]}
            r="3"
            stroke="none"
            fill={paint("glow")}
          />
        ))}
      </>
    );
  return (
    <>
      <g data-move={stage === "sprout" ? "sway" : undefined}>
        <path d="M50 56V29" strokeWidth="4" />
        {stage === "bloom" ? (
          <>
            <g data-move="petal-spin">
              {[0, 45, 90, 135, 180, 225, 270, 315].map((n) => (
                <ellipse
                  key={n}
                  cx="50"
                  cy="18"
                  rx="8"
                  ry="10"
                  transform={`rotate(${n} 50 32)`}
                  fill={paint(n % 90 ? "petal" : "petal-light")}
                />
              ))}
            </g>
            <circle cx="50" cy="32" r="12" fill={paint("glow")} />
          </>
        ) : (
          [
            "M50 43Q18 46 17 19Q46 16 50 43Z",
            "M50 39Q52 10 83 16Q80 42 50 39Z",
            ...(stage === "sapling" ? ["M50 35Q32 22 50 6Q68 22 50 35Z"] : []),
          ].map((d, i) => (
            <path
              key={d}
              data-move={stage === "sapling" ? "flutter" : undefined}
              d={d}
              fill={paint(["leaf", "leaf-light", "leaf-dark"][i] ?? "leaf")}
            />
          ))
        )}
      </g>
      <Pot />
    </>
  );
}
export function RankCharacter({ stage, size, motion, label, ref }: RankCharacterProps) {
  const svg = useRef<SVGSVGElement>(null);
  const frame = useRef<number>(0);
  useLayoutEffect(() => {
    const node = svg.current;
    if (motion === "auto" && node?.dataset.stage === stage) node.dataset.playing = "";
    function finish() {
      if (node) delete node.dataset.playing;
    }
    node?.addEventListener("animationend", finish);
    return () => {
      cancelAnimationFrame(frame.current);
      node?.removeEventListener("animationend", finish);
    };
  }, [stage, motion]);
  useImperativeHandle(
    ref,
    () => ({
      play() {
        const node = svg.current;
        if (!node || motion === "still") return;
        cancelAnimationFrame(frame.current);
        delete node.dataset.playing;
        node.getBoundingClientRect();
        frame.current = requestAnimationFrame(() => {
          node.dataset.playing = "";
        });
      },
    }),
    [motion],
  );
  const pixels = { sm: 32, md: 96, lg: 170 }[size];
  return (
    <svg
      key={stage + motion}
      ref={svg}
      data-pattern="rank-character"
      data-stage={stage}
      data-motion={motion}
      width={pixels}
      height={pixels}
      viewBox="0 0 100 100"
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      {label && <title>{label}</title>}
      <circle cx="50" cy="50" r="50" fill={`var(--lr-hl-${tones[stage]}-soft)`} />
      <ellipse
        cx="50"
        cy={stage === "seed" ? 78 : 83}
        rx="26"
        ry="5"
        fill={paint("soil")}
        opacity=".36"
      />
      <g
        fill="none"
        stroke="var(--lr-fg)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <Plant stage={stage} />
      </g>
    </svg>
  );
}
