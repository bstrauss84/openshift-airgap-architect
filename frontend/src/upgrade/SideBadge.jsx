/**
 * OpenShift Airgap Architect - where an action happens (v2.3.0 consolidation, owner item 6).
 *
 * "Connected side": the machine with internet access where Architect plans and mirrors.
 * "Disconnected side": the air-gapped network with the mirror registry and the cluster.
 * "Carry across": files that physically move between them. Text carries the meaning; colour repeats it.
 *
 * Developed with AI assistance from Claude (Anthropic).
 */
import React from "react";

export const SIDE_TEXT = {
  connected: ["Connected side", "Done on the machine with internet access, where Architect runs."],
  carry: ["Carry across", "Files you move across the air gap (disk, approved transfer)."],
  disconnected: ["Disconnected side", "Done inside the air-gapped network, where the mirror registry and the cluster are."],
  either: ["Either side", "Can be done on the connected or the disconnected side."]
};

export default function SideBadge({ side, className = "" }) {
  const [label, title] = SIDE_TEXT[side] || SIDE_TEXT.either;
  return <span className={`upgrade-side ${className}`.trim()} data-side={side} title={title}>{label}</span>;
}
