import { Button, cn, Icon, MasteryBadge } from "@learn-rig/ui";
import { Handle, type NodeProps, Position } from "@xyflow/react";
import { createContext, useContext } from "react";
import { useNavigate } from "react-router";
import { arenaPath } from "../arena/paths.js";
import { readerPath } from "../rig-home/topic-list.js";
import type { TopicNode } from "./layout.js";

const variants = {
  concept: "bg-surface",
  overview: "bg-info-subtle border-dashed",
  boss: "bg-warning-subtle border-double border-4",
};
export const MapRig = createContext("");

export function MapNode({ data: { topic } }: NodeProps<TopicNode>) {
  const rig = useContext(MapRig);
  const navigate = useNavigate();
  const label =
    topic.revealed === false
      ? `Not yet discovered topic in ${topic.trackTitle}`
      : `${topic.title}, ${topic.role}, ${topic.written.length ? `written levels ${topic.written.join(", ")}` : "no written levels"}`;
  return (
    <>
      <Handle type="target" position={Position.Top} className="invisible" isConnectable={false} />
      <Button
        variant="outline"
        className={cn(
          "nodrag nopan pointer-events-auto flex size-full flex-col items-start justify-center gap-1 overflow-hidden whitespace-normal text-left",
          topic.revealed ? `animate-fade-in ${variants[topic.role]}` : "opacity-60",
          "transition-opacity motion-base",
        )}
        aria-label={label}
        onClick={() =>
          void navigate(
            topic.role === "boss"
              ? arenaPath(rig, topic.id)
              : readerPath(rig, topic.id, topic.written[0]),
          )
        }
      >
        {topic.revealed === false ? (
          <>
            <Icon name="locked" />
            Not yet discovered
          </>
        ) : (
          <>
            <span className="line-clamp-2">{topic.title}</span>
            <span className="text-xs capitalize">{topic.role}</span>
            <MasteryBadge state={topic.mastery} />
            <span className="flex flex-wrap gap-1" aria-hidden="true">
              {topic.levels.map((level) => (
                <span
                  title={level}
                  key={level}
                  className={cn(
                    "size-2 rounded-full border border-border-strong",
                    topic.written.includes(level) && "bg-accent",
                  )}
                />
              ))}
            </span>
          </>
        )}
      </Button>
      <Handle
        type="source"
        position={Position.Bottom}
        className="invisible"
        isConnectable={false}
      />
    </>
  );
}
